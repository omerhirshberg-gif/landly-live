import 'server-only'
import type { Firestore } from 'firebase-admin/firestore'
import { sendPushToUser } from './dispatch.server'
import { voucherPushPath } from './messages'
import { isPushEnabled } from './pushFlag.server'

// v1's two transactional events. Both are called next to the email that already goes out for the same moment, and
// neither ever throws.

export async function notifyVoucherReady(db: Firestore, orderId: string): Promise<void> {
  if (!isPushEnabled()) return
  try {
    const order = (await db.collection('orders').doc(orderId).get()).data()
    if (!order || order.status !== 'paid' || typeof order.userId !== 'string' || typeof order.voucherId !== 'string') return
    await sendPushToUser(db, order.userId, { key: `voucher_ready_${order.voucherId}`, event: 'voucher_ready', path: voucherPushPath(order.voucherId) })
  } catch (error) {
    console.error('Voucher-ready push failed', { orderId, reason: error instanceof Error ? error.message : 'unknown error' })
  }
}

export async function notifyVoucherExpiring(db: Firestore, uid: string, voucherId: string, window: 'd7' | 'd30'): Promise<void> {
  await sendPushToUser(db, uid, { key: `voucher_expiring_${window}_${voucherId}`, event: window === 'd7' ? 'voucher_expiring_7' : 'voucher_expiring_30', path: voucherPushPath(voucherId) })
}
