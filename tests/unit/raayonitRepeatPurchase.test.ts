import { randomBytes } from 'node:crypto'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Timestamp } from 'firebase-admin/firestore'
import { addPoolCodes, createSharedPool, linkOfferToPool } from '@/lib/inventory/poolAdmin'
import { claimOfferForOrder } from '@/lib/payments/claimOfferForOrder'
import { initiateOrder } from '@/lib/payments/initiateOrder'
import { CHECKOUT_SLOTS, resolveCheckoutSlot, SLOT_WINDOW_MS, type SlotAnswer } from '@/lib/payments/checkoutSlot'
import { DailyLimitError, RAAYONIT_DAILY_LIMIT } from '@/lib/payments/raayonitVelocity'
import { orderIdMatches, purchaseOrderId } from '@/lib/offers/variants'
import { TransactionStore } from '../helpers/transactionStore'
import { offer, terminal } from '../helpers/paymentFixtures'

// The multi-chain Raayonit voucher can be bought any number of times: lib/payments/checkoutSlot.ts picks the order a checkout works
// on, and lib/payments/raayonitVelocity.ts caps paid vouchers per member per day.

beforeAll(() => {
  process.env.POOL_CODES_KEY = randomBytes(32).toString('base64')
  process.env.BUSINESS_FINANCIALS_KEY = randomBytes(32).toString('base64')
})
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-16T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

const later = (ms: number) => vi.setSystemTime(Date.now() + ms)
const PRICE = 17400

async function world(offerFields: Record<string, unknown> = {}) {
  const store = new TransactionStore()
  store.seed('offers/offer', { ...offer, offerPrice: 174, totalQuantity: null })
  const poolId = await createSharedPool(store.db as never, { title: 'Tav 200', faceValueAgorot: 20000, priceAgorot: PRICE, warningThreshold: 1, unitCostAgorot: 0 })
  await linkOfferToPool(store.db as never, 'offer', poolId)
  await addPoolCodes(store.db as never, poolId, Array.from({ length: 30 }, (_, i) => `CODE-${i}`))
  store.seed('offers/offer', { ...store.read('offers/offer'), perkScope: 'multi_chain', ...offerFields })
  const settle = vi.fn(async (): Promise<'paid' | 'declined' | 'failed' | 'pending'> => 'pending')
  const resolve = (pinnedOrderId: string | null = null, uid = 'user') =>
    resolveCheckoutSlot(store.db, { uid, offerId: 'offer', variantPoolId: null, terminal, pinnedOrderId, settle })
  const open = async (pinned: string | null = null, acceptTerms = false) => {
    const slot = await resolve(pinned)
    if (slot?.kind !== 'open') throw new Error(`expected an open slot, got ${JSON.stringify(slot)}`)
    return initiateOrder(store.db, 'user', 'offer', terminal, { acceptTerms, slot })
  }
  let txn = 0
  const pay = (orderId: string) => claimOfferForOrder(store.db, { orderId, terminal, tranzilaTxnId: `t${++txn}`, approved: true, responseCode: '000', amountAgorot: PRICE, currency: 'ILS' })
  const buy = async () => {
    const { orderId } = await open()
    await open(orderId, true)
    await pay(orderId)
    return orderId
  }
  return { store, poolId, settle, resolve, open, pay, buy }
}

describe('order ids', () => {
  const order = { userId: 'u', offerId: 'o', poolId: 'p', purchaseId: '0123456789abcdef' }
  it('match only their own member, offer, stock and purchase id', () => {
    const id = purchaseOrderId('u', 'o', 'p', order.purchaseId)
    expect(orderIdMatches(id, order)).toBe(true)
    expect(orderIdMatches(id, { ...order, userId: 'x' })).toBe(false)
    expect(orderIdMatches(id, { ...order, poolId: 'x' })).toBe(false)
    expect(orderIdMatches(id, { ...order, purchaseId: 'fedcba9876543210' })).toBe(false)
    expect(orderIdMatches('u_o_p_../..', { ...order, purchaseId: '../..' })).toBe(false)
    // an order that names a purchase id never passes under the older ids
    expect(orderIdMatches('u_o', order)).toBe(false)
    expect(orderIdMatches('u_o_p', { ...order, variant: true })).toBe(false)
  })
})

describe('the checkout slot', () => {
  it('buys the same value again and again, each time with its own order, voucher and code', async () => {
    const w = await world()
    const ids = [await w.buy(), await w.buy(), await w.buy()]
    expect(new Set(ids).size).toBe(3)
    const vouchers = ids.map((id) => w.store.read(`vouchers/${id}`))
    expect(vouchers.every((v) => v?.userId === 'user' && v.status === 'active')).toBe(true)
    expect(new Set(vouchers.map((v) => v?.externalCode)).size).toBe(3)
    expect(new Set(vouchers.map((v) => v?.displayOrderNumber)).size).toBe(3)
  })
  it('gives a double tap, a reload and a second tab the same pending order', async () => {
    const w = await world()
    const first = await w.open()
    later(SLOT_WINDOW_MS - 1000)
    expect((await w.open()).orderId).toBe(first.orderId)
    expect((await w.open(first.orderId, true)).orderId).toBe(first.orderId)
    expect(w.store.count('orders')).toBe(1)
  })
  it('gives two simultaneous first visits one slot', async () => {
    const w = await world()
    const answers = await Promise.all([w.resolve(), w.resolve()]) as Extract<SlotAnswer, { kind: 'open' }>[]
    expect(answers[0].orderId).toBe(answers[1].orderId)
  })
  it('never opens an order for a request that names a paid one', async () => {
    const w = await world()
    const id = await w.buy()
    expect(await w.resolve(id)).toEqual({ kind: 'settled', orderId: id })
    expect(w.store.count('orders')).toBe(1)
  })
  it('treats a refunded order like a paid one when named, and opens a new one for a new visit', async () => {
    const w = await world()
    const id = await w.buy()
    w.store.seed(`orders/${id}`, { ...w.store.read(`orders/${id}`), status: 'refunded' })
    expect(await w.resolve(id)).toEqual({ kind: 'settled', orderId: id })
    expect((await w.open()).orderId).not.toBe(id)
  })
  it('opens a new order after a failed one', async () => {
    const w = await world()
    const first = await w.open()
    w.store.seed(`orders/${first.orderId}`, { ...w.store.read(`orders/${first.orderId}`), status: 'failed' })
    expect((await w.open()).orderId).not.toBe(first.orderId)
  })
  it('refuses to work on someone else’s order', async () => {
    const w = await world()
    const first = await w.open()
    await expect(w.resolve(first.orderId, 'stranger')).rejects.toMatchObject({ status: 404 })
    await expect(w.resolve('no-such-order')).rejects.toMatchObject({ status: 404 })
  })
  it('replaces an abandoned order that never reached Pay without asking the provider', async () => {
    const w = await world()
    const first = await w.open()
    later(SLOT_WINDOW_MS + 1000)
    expect((await w.open()).orderId).not.toBe(first.orderId)
    expect(w.settle).not.toHaveBeenCalled()
  })
  it('asks the provider before replacing one that did reach Pay', async () => {
    const w = await world()
    const first = await w.open()
    await w.open(first.orderId, true)
    later(SLOT_WINDOW_MS + 1000)
    expect((await w.open()).orderId).not.toBe(first.orderId)
    expect(w.settle).toHaveBeenCalledWith(first.orderId)
  })
  it('answers with the old order when the provider says it was charged', async () => {
    const w = await world()
    const first = await w.open()
    await w.open(first.orderId, true)
    later(SLOT_WINDOW_MS + 1000)
    w.settle.mockResolvedValueOnce('paid')
    expect(await w.resolve()).toEqual({ kind: 'settled', orderId: first.orderId })
    expect(w.store.count('orders')).toBe(1)
  })
  it('keeps the old order when the provider cannot be reached', async () => {
    const w = await world()
    const first = await w.open()
    await w.open(first.orderId, true)
    later(SLOT_WINDOW_MS + 1000)
    w.settle.mockRejectedValueOnce(new Error('offline'))
    expect((await w.open()).orderId).toBe(first.orderId)
  })
  it('leaves a replaced order pending, so a late approval still issues its voucher', async () => {
    const w = await world()
    const first = await w.open()
    await w.open(first.orderId, true)
    later(SLOT_WINDOW_MS + 1000)
    const second = await w.open()
    expect(w.store.read(`orders/${first.orderId}`)?.status).toBe('pending')
    await w.pay(first.orderId)
    expect(w.store.read(`vouchers/${first.orderId}`)).toMatchObject({ userId: 'user' })
    expect(w.store.read(`orders/${second.orderId}`)?.status).toBe('pending')
  })
  it('picks up a pending order that still has the older id', async () => {
    const w = await world()
    const legacy = await initiateOrder(w.store.db, 'user', 'offer', terminal)
    expect(legacy.orderId).toBe('user_offer')
    expect(await w.resolve()).toEqual({ kind: 'open', orderId: 'user_offer', purchaseId: null })
  })
  it('opens a new order next to a voucher bought under the older id', async () => {
    const w = await world()
    const legacy = await initiateOrder(w.store.db, 'user', 'offer', terminal, { acceptTerms: true })
    await w.pay(legacy.orderId)
    const next = await w.open()
    expect(next.orderId).not.toBe('user_offer')
  })
})

describe('what stays one per member', () => {
  it.each([
    ['a regular merchant perk', { fulfillmentType: 'direct_merchant', perkScope: 'single_store' }],
    ['a manual multi-chain pass', { fulfillmentType: 'direct_merchant', perkScope: 'multi_chain' }],
    ['a per-brand Raayonit card', { fulfillmentType: 'raayonit_pool', perkScope: 'single_chain' }],
  ])('%s gets no slot', async (_name, fields) => {
    const w = await world(fields)
    expect(await w.resolve()).toBeNull()
    expect(w.store.count(CHECKOUT_SLOTS)).toBe(0)
  })
  it('a client that does not ask for repeats is still refused a second voucher', async () => {
    const w = await world()
    const first = await initiateOrder(w.store.db, 'user', 'offer', terminal, { acceptTerms: true })
    await w.pay(first.orderId)
    await expect(initiateOrder(w.store.db, 'user', 'offer', terminal)).rejects.toThrow(/already claimed/)
  })
})

describe('the daily limit', () => {
  it(`allows ${RAAYONIT_DAILY_LIMIT} paid vouchers and refuses the next before an order exists`, async () => {
    const w = await world()
    for (let i = 0; i < RAAYONIT_DAILY_LIMIT; i++) await w.buy()
    await expect(w.open()).rejects.toBeInstanceOf(DailyLimitError)
    expect(w.store.count('orders')).toBe(RAAYONIT_DAILY_LIMIT)
  })
  it('opens again 24 hours after the purchases', async () => {
    const w = await world()
    for (let i = 0; i < RAAYONIT_DAILY_LIMIT; i++) await w.buy()
    later(86_400_000 + 1000)
    await expect(w.open()).resolves.toMatchObject({ amount: 174 })
  })
  it('counts an order that is still being paid', async () => {
    const w = await world()
    for (let i = 0; i < RAAYONIT_DAILY_LIMIT - 1; i++) await w.buy()
    const inFlight = await w.open()
    await w.open(inFlight.orderId, true)
    // another value's checkout, or an older app, asks for its own order
    await expect(initiateOrder(w.store.db, 'user', 'offer', terminal, { acceptTerms: true })).rejects.toBeInstanceOf(DailyLimitError)
    // the order being paid can still refresh its Handshake
    await expect(w.open(inFlight.orderId, true)).resolves.toMatchObject({ orderId: inFlight.orderId })
  })
  it('stops counting a Pay attempt that was abandoned', async () => {
    const w = await world()
    for (let i = 0; i < RAAYONIT_DAILY_LIMIT - 1; i++) await w.buy()
    const abandoned = await w.open()
    await w.open(abandoned.orderId, true)
    later(SLOT_WINDOW_MS + 1000)
    await expect(w.open()).resolves.toMatchObject({ amount: 174 })
  })
  it('blocks Pay on an order opened before the limit filled up', async () => {
    const w = await world()
    const early = await initiateOrder(w.store.db, 'user', 'offer', terminal, { slot: { orderId: purchaseOrderId('user', 'offer', w.poolId, 'aaaaaaaaaaaaaaaa'), purchaseId: 'aaaaaaaaaaaaaaaa' } })
    w.store.seed(`${CHECKOUT_SLOTS}/user`, { userId: 'user', attempts: Array.from({ length: RAAYONIT_DAILY_LIMIT }, (_, i) => ({ orderId: `paid${i}`, at: Date.now() })) })
    for (let i = 0; i < RAAYONIT_DAILY_LIMIT; i++) w.store.seed(`orders/paid${i}`, { userId: 'user', status: 'paid', paidAt: Timestamp.now() })
    await expect(initiateOrder(w.store.db, 'user', 'offer', terminal, { acceptTerms: true, slot: { orderId: early.orderId, purchaseId: 'aaaaaaaaaaaaaaaa' } })).rejects.toBeInstanceOf(DailyLimitError)
    expect(w.store.read(`orders/${early.orderId}`)?.termsAcceptedAt).toBeNull()
  })
})
