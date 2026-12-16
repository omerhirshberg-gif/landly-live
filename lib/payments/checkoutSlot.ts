import 'server-only'
import { randomBytes } from 'node:crypto'
import { type DocumentData, type Firestore, Timestamp } from 'firebase-admin/firestore'
import { findVariant, orderIdFor, orderIdMatches, parseVariants, purchaseOrderId } from '../offers/variants'
import { isRaayonitGeneralCard } from '../offers/raayonitGate'
import { DEV_SANDBOX_TERMINAL } from './devSandbox'
import { isDocumentId, PaymentError } from './paymentValidation'

// Which order a checkout of the multi-chain Raayonit voucher works on. That voucher can be bought any number of times, so its order
// id is not derived from (member, offer, value) alone: `checkoutSlots/{uid}_{offerId}_{poolId}` points at the member's current order
// for that value, and a new order (with a random purchase id) is opened once the previous one is over. Admin SDK only.
export const CHECKOUT_SLOTS = 'checkoutSlots'

/** A pending order touched this recently is the checkout in progress: a double tap, a reload or a second tab gets it back. */
export const SLOT_WINDOW_MS = 30 * 60_000

export type SlotAnswer =
  /** Work on this order. `purchaseId` is null for an order with the older, deterministic id. */
  | { kind: 'open'; orderId: string; purchaseId: string | null }
  /** The order the caller meant has been paid: show its confirmation, open nothing. */
  | { kind: 'settled'; orderId: string }

export interface SlotRequest {
  uid: string
  offerId: string
  variantPoolId: string | null
  terminal: string
  /** The order this checkout already opened. A request that names one never opens another. */
  pinnedOrderId: string | null
  /** Asks the payment provider about a pending order and settles it if it was charged. Throws when it cannot tell. */
  settle: (orderId: string) => Promise<'paid' | 'declined' | 'failed' | 'pending'>
}

const newPurchaseId = () => randomBytes(8).toString('hex')
const purchaseIdOf = (order: DocumentData | undefined): string | null => (typeof order?.purchaseId === 'string' ? order.purchaseId : null)
const millisOf = (value: unknown): number => (value instanceof Timestamp ? value.toMillis() : 0)

/** The stock a checkout of this offer sells from, or null when the offer can't be bought repeatedly (or the value is unknown). */
export function repeatablePoolId(offer: DocumentData | undefined, variantPoolId: string | null): string | null {
  if (!offer || !isRaayonitGeneralCard(offer)) return null
  const variants = parseVariants(offer.variants)
  const poolId = variants.length > 0 ? findVariant(variants, variantPoolId)?.poolId : offer.poolId
  return isDocumentId(poolId) ? poolId : null
}

/** The order to check out, or null when the offer keeps the one-order-per-member path. */
export async function resolveCheckoutSlot(db: Firestore, request: SlotRequest): Promise<SlotAnswer | null> {
  const { uid, offerId, terminal, pinnedOrderId } = request
  const offer = (await db.collection('offers').doc(offerId).get()).data()
  const poolId = repeatablePoolId(offer, request.variantPoolId)
  if (!poolId) return null

  const slotRef = db.collection(CHECKOUT_SLOTS).doc(orderIdFor(uid, offerId, poolId))
  const orders = db.collection('orders')

  if (pinnedOrderId) {
    const order = (await orders.doc(pinnedOrderId).get()).data()
    // Someone else's order, or one for another offer or value, reads as missing.
    if (!order || order.userId !== uid || order.offerId !== offerId || order.poolId !== poolId || !orderIdMatches(pinnedOrderId, order)) {
      throw new PaymentError('Order not found.', 404)
    }
    if (order.status === 'paid' || order.status === 'refunded') return { kind: 'settled', orderId: pinnedOrderId }
    if (order.status !== 'pending' && order.terminal !== DEV_SANDBOX_TERMINAL) {
      throw new PaymentError('Existing order cannot be restarted; reconciliation is required.')
    }
    await db.runTransaction(async (tx) => {
      const slot = await tx.get(slotRef)
      if (slot.data()?.orderId === pinnedOrderId) tx.update(slotRef, { lastActivityAt: Timestamp.now() })
    })
    return { kind: 'open', orderId: pinnedOrderId, purchaseId: purchaseIdOf(order) }
  }

  for (let attempt = 0; attempt < 5; attempt++) {
    const seen = (await slotRef.get()).data()
    const seenId = isDocumentId(seen?.orderId) ? seen.orderId : null
    // Before the first slot exists, the member's order for this value may still be one with the older id.
    const currentId = seenId ?? orderIdFor(uid, offerId, request.variantPoolId)
    const current = (await orders.doc(currentId).get()).data()
    const activity = seenId ? millisOf(seen?.lastActivityAt) : millisOf(current?.createdAt)
    const fresh = Date.now() - activity < SLOT_WINDOW_MS

    let reuse = false
    if (current?.status === 'pending' && current.terminal === terminal) {
      reuse = fresh
      // Idle past the window, but the member got as far as Pay: only the provider knows whether a card was charged.
      if (!reuse && current.termsAcceptedAt instanceof Timestamp && terminal !== DEV_SANDBOX_TERMINAL) {
        try {
          if (await request.settle(currentId) === 'paid') return { kind: 'settled', orderId: currentId }
        } catch {
          reuse = true
        }
      }
    } else if (!current && seenId) {
      // Another request has just claimed the slot and is still writing its order.
      reuse = fresh
    }

    // A replaced order is left exactly as it is: still pending, so a late approval for it still settles and issues its voucher.
    const purchaseId = reuse ? purchaseIdOf(current) ?? (seenId && !current ? seenId.slice(seenId.lastIndexOf('_') + 1) : null) : newPurchaseId()
    const orderId = reuse ? currentId : purchaseOrderId(uid, offerId, poolId, purchaseId!)
    const won = await db.runTransaction(async (tx) => {
      const slot = await tx.get(slotRef)
      if ((slot.data()?.orderId ?? null) !== (seen?.orderId ?? null)) return false
      tx.set(slotRef, { userId: uid, orderId, lastActivityAt: Timestamp.now() })
      return true
    })
    if (won) return { kind: 'open', orderId, purchaseId }
  }
  throw new PaymentError('Checkout is busy. Try again.', 503)
}
