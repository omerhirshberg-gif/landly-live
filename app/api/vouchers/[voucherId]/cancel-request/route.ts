import { NextResponse } from 'next/server'
import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import { corsHeaders } from '@/lib/auth/cors'
import { applicationOrigin, isValidLang } from '@/lib/auth/requestContext'
import { checkUidRateLimit } from '@/lib/auth/uidRateLimit'
import { getAdminAuth, getAdminDb } from '@/lib/firebase/admin'
import { RequestAuthError, requireVerifiedCustomerUid } from '@/lib/firebase/verifyRequestUser'
import { sendCancellationAcknowledgement, sendCancellationRequestToTeam } from '@/lib/email/sendCancellationRequest'
import { CANCEL_REASON_MAX } from '@/lib/vouchers/cancelRequestClient'
import { cancellationWindow } from '@/lib/vouchers/cancellation'
import { parseVoucherStatus } from '@/lib/vouchers/status'
import { parseFulfillmentType } from '@/lib/inventory/types'
import { normalizeDisplayOrderNumber } from '@/lib/payments/orderNumber'
import { isVoucherId } from '@/lib/wallet/passVoucher'

// GET: whether the member already asked to cancel this voucher. POST { confirm, extended, reason, lang }: asks. The
// voucher is not changed: the team checks it is unused and refunds by hand. One request per voucher, kept in
// cancellationRequests/{voucherId} (server-only, firestore.rules). A foreign or missing voucher reads as 404.
type Params = { params: Promise<{ voucherId: string }> }
const METHODS = 'GET, POST, OPTIONS'

export function OPTIONS(request: Request) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(request, METHODS) })
}

async function open(request: Request, { params }: Params) {
  const headers = corsHeaders(request, METHODS)
  const reply = (body: Record<string, unknown>, status = 200) => NextResponse.json(body, { status, headers })
  let uid: string
  try {
    uid = await requireVerifiedCustomerUid(request)
  } catch (error) {
    if (error instanceof RequestAuthError) return { reply, fail: reply({ error: error.message }, error.status) }
    return { reply, fail: reply({ error: 'Authorization service unavailable.' }, 503) }
  }
  if (await checkUidRateLimit('wallet', uid)) return { reply, fail: reply({ error: 'Too many requests.' }, 429) }
  const { voucherId } = await params
  if (!isVoucherId(voucherId)) return { reply, fail: reply({ error: 'Voucher not found.' }, 404) }
  const db = getAdminDb()
  const voucher = (await db.collection('vouchers').doc(voucherId).get()).data()
  if (!voucher || voucher.userId !== uid) return { reply, fail: reply({ error: 'Voucher not found.' }, 404) }
  return { reply, uid, voucherId, voucher, db, orderRef: db.collection('orders').doc(voucherId), requestRef: db.collection('cancellationRequests').doc(voucherId) }
}

export async function GET(request: Request, context: Params) {
  const found = await open(request, context)
  if (found.fail) return found.fail
  return found.reply({ requested: (await found.requestRef.get()).data()?.status === 'pending' })
}

export async function POST(request: Request, context: Params) {
  const body = await request.json().catch(() => null)
  const found = await open(request, context)
  if (found.fail) return found.fail
  const { reply, uid, voucherId, voucher, orderRef, requestRef } = found

  if (body?.confirm !== true) return reply({ error: 'Confirm the cancellation.' }, 400)
  const reason = typeof body.reason === 'string' ? body.reason.trim() : ''
  if (reason.length > CANCEL_REASON_MAX) return reply({ error: 'The reason is too long.' }, 400)

  const date = (value: unknown) => (value instanceof Timestamp ? value.toDate() : null)
  // The order holds the disclosure time; the voucher's copy covers an order that is gone.
  const order = (await orderRef.get()).data()
  const window = cancellationWindow({
    status: parseVoucherStatus(voucher.status),
    takenAt: date(voucher.takenAt),
    disclosureSentAt: date(order?.disclosureEmailSentAt) ?? date(voucher.disclosureSentAt),
    expiresAt: date(voucher.expiresAt),
    amountAgorot: typeof voucher.amountAgorot === 'number' ? voucher.amountAgorot : null,
    redeemedAgorot: typeof voucher.redeemedAgorot === 'number' ? voucher.redeemedAgorot : null,
  }, Date.now())
  const extended = window === 'extended'
  if (!window || (extended && body.extended !== true)) return reply({ error: 'This voucher can\'t be cancelled online.' }, 409)

  const email = (await getAdminAuth().getUser(uid)).email
  if (!email) return reply({ error: 'The account has no email.' }, 409)

  const requestedAt = new Date()
  const walletRef = found.db.collection('vouchers').doc(voucherId)
  // The request and the lock on the voucher (no code shown, no "mark as used") are written together, once.
  let outcome: 'created' | 'duplicate' | 'closed'
  try {
    outcome = await found.db.runTransaction(async (tx) => {
      const [existing, wallet] = await Promise.all([tx.get(requestRef), tx.get(walletRef)])
      const state = existing.data()?.status
      if (state === 'pending') return 'duplicate'
      // Redeemed or refunded since the check above.
      if (parseVoucherStatus(wallet.data()?.status) !== 'active') return 'closed'
      // A rejected request may be sent again.
      tx.set(requestRef, { userId: uid, voucherId, memberEmail: email, extended, reason, status: 'pending', requestedAt: Timestamp.fromDate(requestedAt) })
      tx.update(walletRef, { cancellationPending: true, updatedAt: FieldValue.serverTimestamp() })
      return 'created'
    })
  } catch (error) {
    console.error('cancel request: record failed', error)
    return reply({ error: 'Service unavailable.' }, 503)
  }
  if (outcome === 'duplicate') return reply({ ok: true, duplicate: true })
  if (outcome === 'closed') return reply({ error: 'This voucher can\'t be cancelled online.' }, 409)

  const details = {
    uid,
    voucherId,
    orderNumber: normalizeDisplayOrderNumber(voucher.displayOrderNumber),
    memberEmail: email,
    businessName: String(voucher.businessName ?? ''),
    offerTitle: String(voucher.offerTitle ?? ''),
    amountAgorot: voucher.amountAgorot as number,
    purchasedAt: date(voucher.takenAt)!,
    extended,
    type: parseFulfillmentType(voucher.fulfillmentType),
    reason,
    lang: isValidLang(body.lang) ? body.lang : 'en',
    requestedAt,
  }
  try {
    await sendCancellationRequestToTeam(details)
  } catch (error) {
    console.error('cancel request: send failed', error instanceof Error ? error.message : 'unknown error')
    // The team never got it, so the member can try again.
    await found.db.runTransaction(async (tx) => {
      tx.delete(requestRef)
      tx.update(walletRef, { cancellationPending: FieldValue.delete() })
    }).catch(() => undefined)
    return reply({ error: 'Could not send the request.' }, 502)
  }
  // The request is in; a failed acknowledgement doesn't undo it.
  await sendCancellationAcknowledgement(details, applicationOrigin()).catch((error) =>
    console.error('cancel request: acknowledgement failed', error instanceof Error ? error.message : 'unknown error'))
  return reply({ ok: true })
}
