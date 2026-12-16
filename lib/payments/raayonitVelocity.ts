import 'server-only'
import { type Firestore, Timestamp, type Transaction } from 'firebase-admin/firestore'
import { CHECKOUT_SLOTS, SLOT_WINDOW_MS } from './checkoutSlot'
import { PaymentError } from './paymentValidation'

// A Raayonit code is close to cash, so a stolen card is worth limiting: at most this many paid Raayonit vouchers per member in any
// 24 hours. Checked before money can move (opening an order, and every Pay or Handshake refresh), never at settlement, where a
// refusal would mean a charged card and no voucher.
export const RAAYONIT_DAILY_LIMIT = 5

const DAY_MS = 86_400_000
/** Attempts are kept a little past the day: an order can be paid some minutes after its last Pay tap, and counts from when it was paid. */
const KEEP_MS = DAY_MS + 60 * 60_000
const MAX_ATTEMPTS_KEPT = 40

export class DailyLimitError extends PaymentError {
  constructor() {
    super(`Daily limit reached: up to ${RAAYONIT_DAILY_LIMIT} Raayonit vouchers can be bought in 24 hours.`, 429)
  }
}

type Attempt = { orderId: string; at: number }

/**
 * Reads, inside `tx`, the member's recent Pay attempts and the orders behind them, and throws DailyLimitError when the paid ones plus
 * the ones still being paid already fill the limit. Returns the write that records this order's own attempt: call it after the
 * transaction's last read, and only when the member is about to pay. All attempts share one document, so two Pay taps serialise.
 */
export async function checkRaayonitVelocity(db: Firestore, tx: Transaction, uid: string, orderId: string): Promise<() => void> {
  const ref = db.collection(CHECKOUT_SLOTS).doc(uid)
  const stored: unknown = (await tx.get(ref)).data()?.attempts
  const now = Date.now()
  const others = (Array.isArray(stored) ? stored as Attempt[] : [])
    .filter((a) => typeof a?.orderId === 'string' && typeof a.at === 'number' && a.orderId !== orderId && now - a.at < KEEP_MS)
  const orders = await Promise.all(others.map((a) => tx.get(db.collection('orders').doc(a.orderId))))
  let used = 0
  orders.forEach((snap, i) => {
    const order = snap.data()
    if (order?.status === 'paid' || order?.status === 'refunded') {
      if (order.paidAt instanceof Timestamp && now - order.paidAt.toMillis() < DAY_MS) used++
    } else if (order?.status === 'pending' && now - others[i].at < SLOT_WINDOW_MS) {
      used++
    }
  })
  if (used >= RAAYONIT_DAILY_LIMIT) throw new DailyLimitError()
  return () => tx.set(ref, { userId: uid, attempts: [...others.slice(-(MAX_ATTEMPTS_KEPT - 1)), { orderId, at: now }] })
}
