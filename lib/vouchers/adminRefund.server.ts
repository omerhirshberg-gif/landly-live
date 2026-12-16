import 'server-only'
import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore'
import { decryptVoucherCode } from '@/lib/inventory/ledger/codes'
import { toHttpError } from '@/lib/inventory/ledger/operations'
import { commitPlan, eventRefFor, planTransition, type VoucherState } from '@/lib/inventory/ledger/transitions'
import { VOUCHERS_COLLECTION } from '@/lib/inventory/ledger/types'
import { getSupplierAdapter } from '@/lib/inventory/suppliers'
import { parseFulfillmentType, POOL_COLLECTION, type FulfillmentType } from '@/lib/inventory/types'
import { PaymentError } from '@/lib/payments/paymentValidation'
import { normalizeDisplayOrderNumber } from '@/lib/payments/orderNumber'
import { cancellationPeriod, cancellationStartMs, type CancellationWindow } from './cancellation'
import { parseVoucherStatus } from './status'

// The team's side of a cancellation, for both voucher types. The money itself goes back by hand in Tranzila; this records it.

export const CANCELLATION_REQUESTS = 'cancellationRequests'
export const REFUND_REFERENCE_MAX = 100
export const REFUND_NOTE_MAX = 1000

export interface RefundInput {
  /** The member's wallet voucher id (also the order id). */
  voucherId: string
  /** The Tranzila refund's reference. */
  reference: string
  note: string
  actor: string
  now?: Timestamp
}

const refuse = (message: string) => new PaymentError(message, 409)

/** The disclosure time: the order's, else the voucher's copy of it. */
function disclosureOf(order: FirebaseFirestore.DocumentData | undefined, voucher: FirebaseFirestore.DocumentData): Timestamp | null {
  const value = order?.disclosureEmailSentAt ?? voucher.disclosureSentAt
  return value instanceof Timestamp ? value : null
}

/** The period a request made at `requestedAt` falls in (lib/vouchers/cancellation.ts). */
function periodOf(takenAt: Timestamp, disclosedAt: Timestamp | null, requestedAt: Timestamp): CancellationWindow {
  return cancellationPeriod(cancellationStartMs(takenAt.toMillis(), disclosedAt?.toMillis()), requestedAt.toMillis())
}

// The supplier's own balance, asked before the transaction (never inside one). A voucher with no ledger copy has none.
async function verifiedBalance(db: Firestore, inventoryVoucherId: unknown): Promise<number | undefined> {
  if (typeof inventoryVoucherId !== 'string' || !inventoryVoucherId) return undefined
  const v = (await db.collection(VOUCHERS_COLLECTION).doc(inventoryVoucherId).get()).data()
  if (!v) return undefined
  try {
    const result = await getSupplierAdapter(v.supplierId).checkBalance({
      supplierRef: v.supplierRef ?? undefined,
      code: v.supplierId === 'multipass' ? decryptVoucherCode(v.codeEncrypted, inventoryVoucherId) : undefined,
      ledgerBalanceAgorot: v.balanceAgorot,
    })
    return result.balanceAgorot ?? undefined
  } catch {
    throw new PaymentError('The supplier balance could not be checked, so nothing was changed.', 503)
  }
}

/**
 * Records a refund in ONE transaction: the voucher and its order become 'refunded', the member's request closes, the
 * ledger code is cancelled (or an older pool code held as 'refund_hold', off sale) and the Tranzila reference is kept.
 * Refuses a voucher already redeemed, used in part, paid out to a merchant or past the 4-month window.
 */
export async function refundVoucher(db: Firestore, { voucherId, reference, note, actor, now = Timestamp.now() }: RefundInput): Promise<void> {
  const walletRef = db.collection('vouchers').doc(voucherId)
  const orderRef = db.collection('orders').doc(voucherId)
  const requestRef = db.collection(CANCELLATION_REQUESTS).doc(voucherId)
  const verified = await verifiedBalance(db, (await walletRef.get()).data()?.inventoryVoucherId)
  try {
    await db.runTransaction(async (tx) => {
      // Every read before the first write.
      const wallet = (await tx.get(walletRef)).data()
      if (!wallet) throw new PaymentError('Voucher not found.', 404)
      const status = parseVoucherStatus(wallet.status)
      if (status !== 'active') throw refuse(`This voucher is already ${status}.`)
      if (wallet.redeemedAgorot) throw refuse('This voucher was used in part, so it can\'t be refunded.')
      if (wallet.payoutBatchId) throw refuse('This voucher was already paid out to the merchant.')
      const request = (await tx.get(requestRef)).data()
      const pending = request?.status === 'pending'
      const requestedAt: Timestamp = pending && request.requestedAt instanceof Timestamp ? request.requestedAt : now
      const takenAt = wallet.takenAt instanceof Timestamp ? wallet.takenAt : null
      const order = (await tx.get(orderRef)).data()
      const disclosedAt = disclosureOf(order, wallet)
      const window = takenAt ? periodOf(takenAt, disclosedAt, requestedAt) : null
      if (!window) throw refuse('The 4-month cancellation period has passed.')

      const inventoryId = typeof wallet.inventoryVoucherId === 'string' ? wallet.inventoryVoucherId : ''
      const ledgerRef = inventoryId ? db.collection(VOUCHERS_COLLECTION).doc(inventoryId) : null
      const ledger = ledgerRef ? ((await tx.get(ledgerRef)).data() as VoucherState | undefined) : undefined
      const items = !ledger && typeof wallet.poolId === 'string' && wallet.poolId
        ? (await tx.get(db.collection(POOL_COLLECTION).doc(wallet.poolId).collection('items').where('orderId', '==', voucherId))).docs
        : []
      let plan: ReturnType<typeof planTransition> | null = null
      if (ledger) {
        if (ledger.status === 'REDEEMED' || ledger.status === 'PARTIALLY_REDEEMED') throw refuse('This code was already redeemed.')
        if (ledger.status === 'SOLD' || ledger.status === 'DELIVERED') {
          plan = planTransition(ledger, 'CANCELLED', { now, source: 'manual', actor, reason: note || reference, verifiedBalanceAgorot: verified, cancellationRequestedAt: requestedAt, disclosureSentAt: disclosedAt, extendedRight: true })
        }
      }

      if (plan && ledgerRef && ledger) commitPlan(db, tx, ledgerRef, ledger.supplierId, plan, now, eventRefFor(db, ledger.supplierId, null))
      for (const item of items) tx.update(item.ref, { status: 'refund_hold', refundedAt: now })
      tx.update(walletRef, { status: 'refunded', refundedAt: now, cancellationPending: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp() })
      if (order?.status === 'paid') tx.update(orderRef, { status: 'refunded', refundedAt: now })
      tx.set(requestRef, {
        userId: wallet.userId, voucherId, requestedAt, status: 'refunded', window,
        refundReference: reference, adminNote: note, resolvedAt: now, resolvedBy: actor,
      }, { merge: true })
    })
  } catch (error) {
    throw toHttpError(error) ?? error
  }
}

/** Closes a pending request without a refund: the voucher is usable again. The team answers the member by email. */
export async function rejectCancellation(db: Firestore, { voucherId, note, actor, now = Timestamp.now() }: Omit<RefundInput, 'reference'>): Promise<void> {
  const walletRef = db.collection('vouchers').doc(voucherId)
  const requestRef = db.collection(CANCELLATION_REQUESTS).doc(voucherId)
  await db.runTransaction(async (tx) => {
    const [request, wallet] = await Promise.all([tx.get(requestRef), tx.get(walletRef)])
    if (request.data()?.status !== 'pending') throw refuse('There is no pending request for this voucher.')
    tx.update(requestRef, { status: 'rejected', adminNote: note, resolvedAt: now, resolvedBy: actor })
    if (wallet.exists) tx.update(walletRef, { cancellationPending: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp() })
  })
}

export interface PendingCancellation {
  voucherId: string
  type: FulfillmentType
  window: CancellationWindow
  orderNumber: string | null
  memberEmail: string
  businessName: string
  offerTitle: string
  amountAgorot: number | null
  purchasedAt: string | null
  requestedAt: string | null
  reason: string
}

const iso = (value: unknown) => (value instanceof Timestamp ? value.toDate().toISOString() : null)

export async function listPendingCancellations(db: Firestore, limit = 200): Promise<PendingCancellation[]> {
  const requests = (await db.collection(CANCELLATION_REQUESTS).where('status', '==', 'pending').limit(limit).get()).docs
  const rows = await Promise.all(requests.map(async (doc) => {
    const request = doc.data()
    const voucher = (await db.collection('vouchers').doc(doc.id).get()).data() ?? {}
    const order = (await db.collection('orders').doc(doc.id).get()).data()
    const takenAt = voucher.takenAt instanceof Timestamp ? voucher.takenAt : null
    const requestedAt = request.requestedAt instanceof Timestamp ? request.requestedAt : null
    return {
      voucherId: doc.id,
      type: parseFulfillmentType(voucher.fulfillmentType),
      window: takenAt && requestedAt ? periodOf(takenAt, disclosureOf(order, voucher), requestedAt) : null,
      orderNumber: normalizeDisplayOrderNumber(voucher.displayOrderNumber),
      memberEmail: String(request.memberEmail ?? ''),
      businessName: String(voucher.businessName ?? ''),
      offerTitle: String(voucher.offerTitle ?? ''),
      amountAgorot: typeof voucher.amountAgorot === 'number' ? voucher.amountAgorot : null,
      purchasedAt: iso(takenAt),
      requestedAt: iso(requestedAt),
      reason: String(request.reason ?? ''),
    }
  }))
  return rows.sort((a, b) => (a.requestedAt ?? '').localeCompare(b.requestedAt ?? ''))
}
