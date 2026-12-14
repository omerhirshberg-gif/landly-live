import { TERMS_VERSION } from '@/lib/legal/termsVersion'
import { describe, expect, it } from 'vitest'
import { Timestamp } from 'firebase-admin/firestore'
import { claimOfferForOrder } from '@/lib/payments/claimOfferForOrder'
import { initiateOrder } from '@/lib/payments/initiateOrder'
import { TransactionStore, deferred } from '../helpers/transactionStore'
import { business, event, offer, pending, terminal } from '../helpers/paymentFixtures'
import { orderShardFor, shardedOrderNumber } from '@/lib/payments/orderNumber'

// user_offer's shard, and the number a shard issues first / next above a legacy counter.
const SHARD = orderShardFor('user_offer')
const first = (legacy = 1000) => shardedOrderNumber(legacy, 0, SHARD)
// Another member's order for the same offer, on the same shard as user_offer or on a different one.
function orderOn(sameShard: boolean) {
  for (let n = 0; ; n++) {
    const user = `other${n}`, id = `${user}_offer`, shard = orderShardFor(id)
    if ((shard === SHARD) === sameShard) return { user, id, shard }
  }
}

function store(withOrder = true) {
  const db = new TransactionStore()
  db.seed('offers/offer', offer)
  db.seed('businesses/business', business)
  if (withOrder) db.seed('orders/user_offer', pending)
  return db
}
function fulfilled(db: TransactionStore) {
  expect(db.read('orders/user_offer')).toMatchObject({
    status: 'paid', tranzilaTxnId: '123', voucherId: 'user_offer', orderNumber: first(), displayOrderNumber: `#${first()}`,
  })
  expect(db.read('vouchers/user_offer')).toMatchObject({ orderNumber: first(), displayOrderNumber: `#${first()}`, savingsAgorot: 0 })
  expect(db.read(`orderCounter/${SHARD}`)).toEqual({ count: 1 })
  expect(db.read('metadata/counters')).toBeUndefined()
  expect(db.count('vouchers')).toBe(1)
  expect(db.count('paymentTransactions')).toBe(1)
  expect(db.read('offers/offer')?.claimedCount).toBe(1)
  // The business doc is not written in checkout: the active count is counted on read.
  expect(db.read('businesses/business')?.voucherStats.active).toBe(0)
}
function pauseNextCommit(db: TransactionStore) {
  const entered = deferred(), release = deferred()
  db.beforeCommit = async () => { entered.resolve(); await release.promise }
  return { entered, release }
}

describe('atomic payment settlement', () => {
  it('commits all six documents together', async () => {
    const db = store()
    await claimOfferForOrder(db.db, event)
    fulfilled(db)
  })
  it('rolls everything back on an injected pre-commit failure, then permits retry', async () => {
    const db = store(), before = db.snapshot()
    db.beforeCommit = async () => { throw new Error('commit unavailable') }
    await expect(claimOfferForOrder(db.db, event)).rejects.toThrow('commit unavailable')
    expect(db.snapshot()).toEqual(before)
    await claimOfferForOrder(db.db, event)
    fulfilled(db)
  })
  it('survives a lost HTTP response after commit without double fulfillment', async () => {
    const db = store()
    await expect((async () => { await claimOfferForOrder(db.db, event); throw new Error('response lost') })()).rejects.toThrow('response lost')
    const before = db.snapshot()
    expect(await claimOfferForOrder(db.db, event)).toEqual({ alreadyProcessed: true })
    expect(db.snapshot()).toEqual(before)
    fulfilled(db)
  })
  it('retries a conflicting concurrent callback and fulfills exactly once', async () => {
    const db = store(), gate = pauseNextCommit(db)
    const first = claimOfferForOrder(db.db, event)
    await gate.entered.promise
    await claimOfferForOrder(db.db, event)
    gate.release.resolve()
    expect(await first).toEqual({ alreadyProcessed: true })
    expect(db.attempts).toBe(3)
    fulfilled(db)
  })
  it('numbers orders from the existing counter, on order and voucher alike, one shard each', async () => {
    const db = store()
    const other = orderOn(false)
    db.seed(`orders/${other.id}`, { ...pending, userId: other.user })
    await claimOfferForOrder(db.db, event)
    await claimOfferForOrder(db.db, { ...event, orderId: other.id, tranzilaTxnId: '456' })
    const number = shardedOrderNumber(1000, 0, other.shard)
    expect(db.read(`orders/${other.id}`)).toMatchObject({ orderNumber: number, displayOrderNumber: `#${number}` })
    expect(db.read(`vouchers/${other.id}`)).toMatchObject({ orderNumber: number, displayOrderNumber: `#${number}` })
    expect(db.read(`orderCounter/${other.shard}`)).toEqual({ count: 1 })
    expect(db.read(`orderCounter/${SHARD}`)).toEqual({ count: 1 })
    expect(number).not.toBe(first())
  })
  it('walks one shard in steps of ten so two orders on it never share a number', async () => {
    const db = store()
    const same = orderOn(true)
    db.seed(`orders/${same.id}`, { ...pending, userId: same.user })
    await claimOfferForOrder(db.db, event)
    await claimOfferForOrder(db.db, { ...event, orderId: same.id, tranzilaTxnId: '456' })
    expect(db.read(`orders/${same.id}`)?.orderNumber).toBe(first() + 10)
    expect(db.read(`orderCounter/${SHARD}`)).toEqual({ count: 2 })
  })
  it('never issues a duplicate or a number at or below the legacy counter across many orders', async () => {
    const db = store()
    db.seed('metadata/counters', { orderSequence: 1041 })
    db.seed('offers/offer', { ...offer, totalQuantity: null })
    const ids: string[] = []
    for (let n = 0; n < 40; n++) {
      const id = `bulk${n}_offer`
      ids.push(id)
      db.seed(`orders/${id}`, { ...pending, userId: `bulk${n}` })
      await claimOfferForOrder(db.db, { ...event, orderId: id, tranzilaTxnId: `t${n}` })
    }
    const numbers = ids.map((id) => db.read(`orders/${id}`)?.orderNumber as number)
    expect(new Set(numbers).size).toBe(40)
    expect(Math.min(...numbers)).toBeGreaterThan(1041)
    // Roughly sequential: 40 orders over 10 shards stay close together.
    expect(Math.max(...numbers) - 1041).toBeLessThan(40 * 10)
    expect(db.read('metadata/counters')).toEqual({ orderSequence: 1041 })
  })
  it('picks the same shard for the same order every time', () => {
    expect(orderShardFor('user_offer')).toBe(orderShardFor('user_offer'))
    const shards = new Set(Array.from({ length: 200 }, (_, n) => orderShardFor(`u${n}_offer`)))
    expect(shards.size).toBe(10)
  })
  it('gives every voucher its own random redeem token, never derived from its id', async () => {
    const db = store()
    db.seed('orders/other_offer', { ...pending, userId: 'other' })
    await claimOfferForOrder(db.db, event)
    await claimOfferForOrder(db.db, { ...event, orderId: 'other_offer', tranzilaTxnId: '456' })
    const first = db.read('vouchers/user_offer')?.redeemToken
    const second = db.read('vouchers/other_offer')?.redeemToken
    for (const token of [first, second]) expect(token).toMatch(/^[0-9a-f]{32}$/)
    expect(first).not.toBe(second)
  })
  it('gives concurrent settlements of different orders distinct numbers', async () => {
    const db = store(), gate = pauseNextCommit(db)
    const other = orderOn(false)
    db.seed(`orders/${other.id}`, { ...pending, userId: other.user })
    const firstClaim = claimOfferForOrder(db.db, event)
    await gate.entered.promise
    await claimOfferForOrder(db.db, { ...event, orderId: other.id, tranzilaTxnId: '456' })
    gate.release.resolve()
    await firstClaim
    const a = db.read(`orders/${other.id}`)?.orderNumber, b = db.read('orders/user_offer')?.orderNumber
    expect(a).not.toBe(b)
    expect(db.read('offers/offer')?.claimedCount).toBe(2)
  })
  it('gives a burst of concurrent settlements exactly one voucher each and never oversells', async () => {
    const db = store()
    db.seed('offers/offer', { ...offer, totalQuantity: 3 })
    const ids = Array.from({ length: 6 }, (_, n) => `burst${n}_offer`)
    ids.forEach((id, n) => db.seed(`orders/${id}`, { ...pending, userId: `burst${n}` }))
    const results = await Promise.allSettled(ids.map((id, n) => claimOfferForOrder(db.db, { ...event, orderId: id, tranzilaTxnId: `b${n}` })))
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(3)
    expect(db.count('vouchers')).toBe(3)
    expect(db.read('offers/offer')?.claimedCount).toBe(3)
    const numbers = ids.flatMap((id) => db.read(`vouchers/${id}`)?.orderNumber ?? [])
    expect(new Set(numbers).size).toBe(3)
  })
  it('continues from a seeded counter and never spends a number on a declined payment', async () => {
    const db = store()
    db.seed('metadata/counters', { orderSequence: 1041 })
    const other = orderOn(false)
    db.seed(`orders/${other.id}`, { ...pending, userId: other.user })
    await claimOfferForOrder(db.db, { ...event, orderId: other.id, tranzilaTxnId: '456', approved: false, responseCode: '005' })
    expect(db.read(`orders/${other.id}`)?.orderNumber).toBeUndefined()
    expect(db.read(`orderCounter/${other.shard}`)).toBeUndefined()
    expect(db.read('metadata/counters')).toEqual({ orderSequence: 1041 })
    await claimOfferForOrder(db.db, event)
    expect(db.read('orders/user_offer')).toMatchObject({ orderNumber: first(1041), displayOrderNumber: `#${first(1041)}` })
  })
  it('leaves everything unchanged when the counter is corrupt', async () => {
    const db = store()
    db.seed('metadata/counters', { orderSequence: 'oops' })
    const before = db.snapshot()
    await expect(claimOfferForOrder(db.db, event)).rejects.toThrow('Order counter is inconsistent')
    expect(db.snapshot()).toEqual(before)
  })
  it('rejects reuse of a transaction on another order', async () => {
    const db = store()
    db.seed('orders/other_offer', { ...pending, userId: 'other' })
    await claimOfferForOrder(db.db, event)
    const before = db.snapshot()
    await expect(claimOfferForOrder(db.db, { ...event, orderId: 'other_offer' })).rejects.toThrow('Conflicting transaction replay')
    expect(db.snapshot()).toEqual(before)
  })
  it.each([
    { responseCode: '005', approved: false },
    { tranzilaTxnId: '456' },
    { amountAgorot: 500 },
    { terminal: 'other' },
  ])('does not overwrite a paid order with %j', async (change) => {
    const db = store()
    await claimOfferForOrder(db.db, event)
    const before = db.snapshot()
    await expect(claimOfferForOrder(db.db, { ...event, ...change })).rejects.toThrow()
    expect(db.snapshot()).toEqual(before)
  })
  it('keeps a declined attempt on a live terminal as a receipt and leaves the order pending; a replay is idempotent and a later approval settles it', async () => {
    const db = store(), failure = { ...event, tranzilaTxnId: '999', approved: false, responseCode: '005' }
    expect(await claimOfferForOrder(db.db, failure)).toEqual({ alreadyProcessed: false, retryable: true })
    expect(db.read('orders/user_offer')).toMatchObject({ status: 'pending', responseCode: '005' })
    expect(db.count('vouchers')).toBe(0)
    expect(db.count('paymentTransactions')).toBe(1)
    expect(await claimOfferForOrder(db.db, failure)).toEqual({ alreadyProcessed: true, retryable: true })
    await claimOfferForOrder(db.db, event)
    expect(db.read('orders/user_offer')?.status).toBe('paid')
    expect(db.count('vouchers')).toBe(1)
    // A decline that arrives after the approval is kept as a receipt and changes nothing else.
    const before = db.read('orders/user_offer')
    await claimOfferForOrder(db.db, { ...failure, tranzilaTxnId: '1000' })
    expect(db.read('orders/user_offer')).toEqual(before)
    expect(db.count('vouchers')).toBe(1)
  })
  it('records an identified failure atomically on the dev sandbox terminal; replay is idempotent and later success conflicts', async () => {
    const db = store()
    db.seed('orders/user_offer', { ...pending, terminal: 'landly_sandbox' })
    const failure = { ...event, terminal: 'landly_sandbox', approved: false, responseCode: '005' }
    await claimOfferForOrder(db.db, failure)
    expect(db.read('orders/user_offer')?.status).toBe('failed')
    expect(db.count('vouchers')).toBe(0)
    expect(db.count('paymentTransactions')).toBe(1)
    const before = db.snapshot()
    expect(await claimOfferForOrder(db.db, failure)).toEqual({ alreadyProcessed: true })
    await expect(claimOfferForOrder(db.db, { ...event, terminal: 'landly_sandbox' })).rejects.toThrow()
    expect(db.snapshot()).toEqual(before)
  })
  it.each(['stock', 'expired', 'business', 'legacy', 'voucher'])('leaves %s conflicts unchanged for reconciliation', async (condition) => {
    const db = store()
    if (condition === 'stock') db.seed('offers/offer', { ...offer, totalQuantity: 1, claimedCount: 1 })
    if (condition === 'expired') db.seed('offers/offer', { ...offer, expiryDate: pending.createdAt })
    if (condition === 'business') db.seed('orders/user_offer', { ...pending, businessId: 'missing' })
    if (condition === 'legacy') db.seed('orders/user_offer', { ...pending, status: 'paid' })
    if (condition === 'voucher') db.seed('vouchers/user_offer', { userId: 'user' })
    const before = db.snapshot()
    await expect(claimOfferForOrder(db.db, event)).rejects.toThrow()
    expect(db.snapshot()).toEqual(before)
  })
})

describe('safe initiation', () => {
  it('creates once and reuses the frozen price even when the offer price changes', async () => {
    const db = store(false)
    const first = await initiateOrder(db.db, 'user', 'offer', terminal)
    const order = db.read('orders/user_offer')
    db.seed('offers/offer', { ...offer, offerPrice: 99 })
    expect(await initiateOrder(db.db, 'user', 'offer', terminal)).toEqual(first)
    expect(db.read('orders/user_offer')).toEqual(order)
  })
  it.each(['failed', 'paid', 'unknown'])('never reopens %s', async (status) => {
    const db = store()
    db.seed('orders/user_offer', { ...pending, status })
    const before = db.snapshot()
    await expect(initiateOrder(db.db, 'user', 'offer', terminal)).rejects.toThrow()
    expect(db.snapshot()).toEqual(before)
  })
  it('two simultaneous initiations create only one order', async () => {
    const db = store(false), gate = pauseNextCommit(db)
    const first = initiateOrder(db.db, 'user', 'offer', terminal)
    await gate.entered.promise
    const second = await initiateOrder(db.db, 'user', 'offer', terminal)
    gate.release.resolve()
    expect(await first).toEqual(second)
    expect(db.count('orders')).toBe(1)
    expect(db.attempts).toBe(3)
  })
  it('initiation loses a race to settlement and cannot reset paid state', async () => {
    const db = store(), gate = pauseNextCommit(db)
    const opening = initiateOrder(db.db, 'user', 'offer', terminal)
    await gate.entered.promise
    await claimOfferForOrder(db.db, event)
    gate.release.resolve()
    await expect(opening).rejects.toThrow()
    fulfilled(db)
  })
  it('settlement remains valid when initiation returns first', async () => {
    const db = store(), gate = pauseNextCommit(db)
    const settling = claimOfferForOrder(db.db, event)
    await gate.entered.promise
    const before = db.read('orders/user_offer')
    await initiateOrder(db.db, 'user', 'offer', terminal)
    expect(db.read('orders/user_offer')).toEqual(before)
    gate.release.resolve()
    await settling
    fulfilled(db)
  })
})

const DAY = 24 * 60 * 60 * 1000

describe('frozen purchase terms', () => {
  it('snapshots price, original price, validity and redemption terms on the new order', async () => {
    const db = store(false)
    db.seed('offers/offer', { ...offer, originalPrice: 20, validityDays: 30, redemptionTerms: ' Sun–Thu only ' })
    expect(await initiateOrder(db.db, 'user', 'offer', terminal)).toMatchObject({
      amount: 10.25, originalPrice: 20, validityDays: 30, redemptionTerms: 'Sun–Thu only', termsAccepted: false,
    })
    expect(db.read('orders/user_offer')).toMatchObject({ originalPrice: 20, validityDays: 30, redemptionTerms: 'Sun–Thu only', termsAcceptedAt: null })
  })

  it('defaults validity to 180 days and shows no original price that is not higher', async () => {
    const db = store(false)
    db.seed('offers/offer', { ...offer, originalPrice: 10.25 })
    expect(await initiateOrder(db.db, 'user', 'offer', terminal)).toMatchObject({ originalPrice: null, validityDays: 180, redemptionTerms: '' })
  })

  it('stamps terms acceptance once, changing nothing else', async () => {
    const db = store(false)
    await initiateOrder(db.db, 'user', 'offer', terminal)
    const created = db.read('orders/user_offer')!
    expect(await initiateOrder(db.db, 'user', 'offer', terminal, { acceptTerms: true })).toMatchObject({ termsAccepted: true })
    const accepted = db.read('orders/user_offer')!
    expect(accepted.termsAcceptedAt).toBeInstanceOf(Timestamp)
    expect(accepted.termsVersion).toBe(TERMS_VERSION)
    expect({ ...accepted, termsAcceptedAt: null, termsVersion: null }).toEqual(created)
    await initiateOrder(db.db, 'user', 'offer', terminal, { acceptTerms: true })
    expect(db.read('orders/user_offer')).toEqual(accepted)
    expect(await initiateOrder(db.db, 'user', 'offer', terminal)).toMatchObject({ termsAccepted: true })
  })

  it('issues the voucher with the order\'s validity and terms, not the offer\'s later edits', async () => {
    const db = store(false)
    db.seed('offers/offer', { ...offer, validityDays: 30, redemptionTerms: 'Original terms' })
    await initiateOrder(db.db, 'user', 'offer', terminal)
    db.seed('offers/offer', { ...offer, validityDays: 365, redemptionTerms: 'Edited terms' })
    await claimOfferForOrder(db.db, event)
    const voucher = db.read('vouchers/user_offer')!
    expect(voucher.redemptionTerms).toBe('Original terms')
    expect(voucher.expiresAt.toMillis() - voucher.takenAt.toMillis()).toBe(30 * DAY)
  })

  it('freezes the redemption method and instructions onto the order and then the voucher', async () => {
    const db = store(false)
    db.seed('offers/offer', { ...offer, redemptionMethod: 'phone_booking', redemptionInstructions: ' Call 03-555-1234 ' })
    await initiateOrder(db.db, 'user', 'offer', terminal)
    expect(db.read('orders/user_offer')).toMatchObject({ redemptionMethod: 'phone_booking', redemptionInstructions: 'Call 03-555-1234' })
    db.seed('offers/offer', { ...offer, redemptionMethod: 'online', redemptionInstructions: 'Edited' })
    await claimOfferForOrder(db.db, event)
    expect(db.read('vouchers/user_offer')).toMatchObject({ redemptionMethod: 'phone_booking', redemptionInstructions: 'Call 03-555-1234' })
  })

  it('defaults an offer without a method to in-store', async () => {
    const db = store(false)
    await initiateOrder(db.db, 'user', 'offer', terminal)
    expect(db.read('orders/user_offer')).toMatchObject({ redemptionMethod: 'in_store', redemptionInstructions: '' })
  })

  it('gives a legacy order (no frozen method) the offer\'s method', async () => {
    const db = store()
    db.seed('offers/offer', { ...offer, redemptionMethod: 'online', redemptionInstructions: 'Use the code at checkout' })
    await claimOfferForOrder(db.db, event)
    expect(db.read('vouchers/user_offer')).toMatchObject({ redemptionMethod: 'online', redemptionInstructions: 'Use the code at checkout' })
  })

  it('gives a legacy order (no frozen terms) the offer\'s, and 180 days by default', async () => {
    const db = store()
    await claimOfferForOrder(db.db, event)
    const voucher = db.read('vouchers/user_offer')!
    expect(voucher.redemptionTerms).toBe('')
    expect(voucher.expiresAt.toMillis() - voucher.takenAt.toMillis()).toBe(180 * DAY)
    fulfilled(db)
  })
})
