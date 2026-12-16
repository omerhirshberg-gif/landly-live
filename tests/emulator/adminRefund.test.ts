// The atomic refund, the reject and the pending lock, against a real (emulated) Firestore.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Firestore, Timestamp } from 'firebase-admin/firestore'
import { markWalletVoucherUsed } from '@/lib/inventory/ledger/operations'
import { listPendingCancellations, refundVoucher, rejectCancellation } from '@/lib/vouchers/adminRefund.server'

vi.mock('@/lib/firebase/config', () => ({ db: {}, auth: {} }))

// Hard stop, not skip: these tests must NEVER silently connect to production.
if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8787') {
  throw new Error('Run npm run test:emulator; only the isolated loopback emulator is permitted.')
}
const db = new Firestore({ projectId: 'demo-landly-payments' })
const DAY = 86_400_000
const now = Timestamp.now()
const at = (days: number) => Timestamp.fromMillis(now.toMillis() + days * DAY)
const get = async (path: string) => (await db.doc(path).get()).data()
const approve = (voucherId = 'w1') => refundVoucher(db, { voucherId, reference: 'TZ-1', note: '', actor: 'admin' })

async function reset() {
  for (const name of ['vouchers', 'orders', 'cancellationRequests', 'inventoryVouchers', 'voucherEvents']) {
    for (const d of (await db.collection(name).get()).docs) await d.ref.delete()
  }
  await db.recursiveDelete(db.collection('couponPools'))
}
async function seed(wallet: Record<string, unknown> = {}, { pending = true, boughtDaysAgo = 2 } = {}) {
  await db.doc('vouchers/w1').set({ userId: 'u1', status: 'active', fulfillmentType: 'direct_merchant', amountAgorot: 9000, takenAt: at(-boughtDaysAgo), expiresAt: at(100), ...(pending && { cancellationPending: true }), ...wallet })
  await db.doc('orders/w1').set({ userId: 'u1', status: 'paid' })
  if (pending) await db.doc('cancellationRequests/w1').set({ userId: 'u1', voucherId: 'w1', status: 'pending', memberEmail: 'm@example.com', reason: 'changed my mind', requestedAt: now })
}
const ledger = (status = 'DELIVERED') => db.doc('inventoryVouchers/v').set({ supplierId: 'raayonit', productId: 'p', status, faceValueAgorot: 10000, balanceAgorot: 10000, orderItemId: 'w1', soldAt: at(-2), expiresAt: at(100), reservedUntil: null, reservedForOrderId: null })

beforeEach(reset)
afterAll(async () => { await reset(); await db.terminate() })

describe('approving a refund', () => {
  it('closes voucher, order and request together for a single-business voucher', async () => {
    await seed()
    await approve()
    expect(await get('vouchers/w1')).toMatchObject({ status: 'refunded' })
    expect((await get('vouchers/w1'))?.cancellationPending).toBeUndefined()
    expect(await get('orders/w1')).toMatchObject({ status: 'refunded' })
    expect(await get('cancellationRequests/w1')).toMatchObject({ status: 'refunded', refundReference: 'TZ-1', window: 'standard', resolvedBy: 'admin' })
  })

  it('cancels the ledger code, once', async () => {
    await ledger()
    await seed({ fulfillmentType: 'raayonit_pool', redemptionKind: 'code_only', inventoryVoucherId: 'v' })
    const results = await Promise.allSettled([approve(), approve()])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(await get('inventoryVouchers/v')).toMatchObject({ status: 'CANCELLED' })
    expect((await db.collection('voucherEvents').get()).size).toBe(1)
  })

  it('holds an older pool code off sale', async () => {
    await db.doc('couponPools/p1/items/000001').set({ status: 'allocated', orderId: 'w1' })
    await seed({ fulfillmentType: 'raayonit_pool', redemptionKind: 'code_only', poolId: 'p1' })
    await approve()
    expect(await get('couponPools/p1/items/000001')).toMatchObject({ status: 'refund_hold' })
  })

  it('honours the 4-month right past the 14 days', async () => {
    await ledger()
    await db.doc('inventoryVouchers/v').update({ soldAt: at(-60) })
    await seed({ inventoryVoucherId: 'v' }, { boughtDaysAgo: 60 })
    await approve()
    expect(await get('cancellationRequests/w1')).toMatchObject({ window: 'extended' })
    expect(await get('inventoryVouchers/v')).toMatchObject({ status: 'CANCELLED' })
  })

  it('counts the 14 days from a later written disclosure', async () => {
    await ledger()
    await db.doc('inventoryVouchers/v').update({ soldAt: at(-16) })
    await seed({ inventoryVoucherId: 'v' }, { boughtDaysAgo: 16 })
    await db.doc('orders/w1').update({ disclosureEmailSentAt: at(-13) })
    expect((await listPendingCancellations(db))[0]).toMatchObject({ window: 'standard' })
    await approve()
    expect(await get('cancellationRequests/w1')).toMatchObject({ window: 'standard' })
    expect(await get('inventoryVouchers/v')).toMatchObject({ status: 'CANCELLED' })
  })

  it.each([
    ['redeemed', { status: 'redeemed' }, {}],
    ['paid out to the merchant', { payoutBatchId: 'b1' }, {}],
    ['used in part', { redeemedAgorot: 100 }, {}],
    ['past the 4 months', {}, { boughtDaysAgo: 200 }],
  ])('refuses a voucher that is %s and changes nothing', async (_name, wallet, options) => {
    await seed(wallet, options)
    await expect(approve()).rejects.toMatchObject({ status: 409 })
    expect(await get('orders/w1')).toMatchObject({ status: 'paid' })
    expect(await get('cancellationRequests/w1')).toMatchObject({ status: 'pending' })
  })

  it('refuses a code the ledger already redeemed', async () => {
    await ledger('REDEEMED')
    await seed({ inventoryVoucherId: 'v' })
    await expect(approve()).rejects.toMatchObject({ status: 409 })
    expect(await get('vouchers/w1')).toMatchObject({ status: 'active' })
  })
})

describe('while a request is pending', () => {
  it('blocks "mark as used", and rejecting unlocks it', async () => {
    await seed({ redemptionKind: 'code_only', fulfillmentType: 'raayonit_pool' })
    expect(await markWalletVoucherUsed(db, 'u1', 'w1')).toBe('notEligible')
    expect(await listPendingCancellations(db)).toMatchObject([{ voucherId: 'w1', type: 'raayonit_pool', window: 'standard', memberEmail: 'm@example.com' }])
    await rejectCancellation(db, { voucherId: 'w1', note: 'code already used', actor: 'admin' })
    expect(await get('cancellationRequests/w1')).toMatchObject({ status: 'rejected' })
    expect(await listPendingCancellations(db)).toEqual([])
    expect(await markWalletVoucherUsed(db, 'u1', 'w1')).toBe('ok')
  })
})
