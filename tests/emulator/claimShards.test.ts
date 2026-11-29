import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { Firestore, Timestamp } from 'firebase-admin/firestore'
import { claimOfferForOrder } from '@/lib/payments/claimOfferForOrder'
import { initiateOrder } from '@/lib/payments/initiateOrder'
import { CLAIM_SHARDS, claimedCountsOf, readShardedClaims } from '@/lib/offers/claimShards'
import { business, event, offer, pending } from '../helpers/paymentFixtures'

// Hard stop, not skip: these tests must NEVER silently connect to production.
if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8787') {
  throw new Error('Run npm run test:emulator; only the isolated loopback emulator is permitted.')
}
const db = new Firestore({ projectId: 'demo-landly-payments' })
const collections = ['orders', 'offers', 'businesses', 'vouchers', 'paymentTransactions', 'metadata', 'orderCounter']

async function wipe() {
  const docs = [
    ...(await Promise.all(collections.map((name) => db.collection(name).get()))),
    await db.collectionGroup('internal').get(),
    await db.collectionGroup('claimShards').get(),
  ].flatMap((snap) => snap.docs)
  for (let i = 0; i < docs.length; i += 400) {
    const batch = db.batch()
    for (const doc of docs.slice(i, i + 400)) batch.delete(doc.ref)
    await batch.commit()
  }
}

const settle = (i: number) => claimOfferForOrder(db, { ...event, orderId: `u${i}_offer`, tranzilaTxnId: `tx${i}` })
const seedOrders = (n: number) => Promise.all(Array.from({ length: n }, (_, i) => db.doc(`orders/u${i}_offer`).set({ ...pending, userId: `u${i}`, createdAt: Timestamp.fromMillis(1000) })))

beforeEach(async () => {
  await wipe()
  await db.doc('businesses/business').set(business)
})
afterAll(async () => { await db.terminate() })

describe('claim counting under concurrent settlements (real Firestore transactions)', () => {
  it('an unlimited offer counts its claims in shards and never writes the offer document', async () => {
    await db.doc('offers/offer').set({ ...offer, totalQuantity: null })
    const N = 24
    await seedOrders(N)
    const results = await Promise.allSettled(Array.from({ length: N }, (_, i) => settle(i)))
    expect(results.filter((r) => r.status === 'rejected')).toEqual([])
    // Every sale is paid, has its own voucher and a distinct order number.
    expect((await db.collection('vouchers').get()).size).toBe(N)
    const numbers = (await db.collection('orders').get()).docs.map((d) => d.get('orderNumber'))
    expect(new Set(numbers).size).toBe(N)
    // The offer's own counter is untouched (no hot document); the shards add up to every sale.
    expect((await db.doc('offers/offer').get()).get('claimedCount')).toBe(0)
    const shards = await db.collection('offers/offer/claimShards').get()
    expect(shards.size).toBeGreaterThan(1)
    expect(shards.size).toBeLessThanOrEqual(CLAIM_SHARDS)
    expect(shards.docs.reduce((sum, d) => sum + d.get('count'), 0)).toBe(N)
    expect((await readShardedClaims(db, ['offer'])).get('offer')).toBe(N)
    expect((await claimedCountsOf(db, [{ id: 'offer', totalQuantity: null, claimedCount: 0 }])).get('offer')).toBe(N)
  })

  it('a limited offer keeps the strict single-document count: exactly its stock sells, nothing oversold', async () => {
    await db.doc('offers/offer').set({ ...offer, totalQuantity: 5 })
    const N = 14
    await seedOrders(N)
    const results = await Promise.allSettled(Array.from({ length: N }, (_, i) => settle(i)))
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(5)
    expect((await db.doc('offers/offer').get()).get('claimedCount')).toBe(5)
    expect((await db.collection('vouchers').get()).size).toBe(5)
    expect((await db.collection('offers/offer/claimShards').get()).size).toBe(0)
  })

  it('replaying the same settlement does not count a claim twice', async () => {
    await db.doc('offers/offer').set({ ...offer, totalQuantity: null })
    await seedOrders(1)
    await Promise.all([settle(0), settle(0), settle(0)])
    await settle(0)
    expect((await readShardedClaims(db, ['offer'])).get('offer')).toBe(1)
  })
})

describe('initiateOrder no longer locks the offer document', () => {
  it('creates the order from a pre-read copy while settlements keep writing the same offer', async () => {
    await db.doc('offers/offer').set({ ...offer, totalQuantity: 3, claimedCount: 0 })
    await seedOrders(2)
    // A settlement and a checkout of the same offer run together: neither waits for the other's lock.
    const [, started] = await Promise.all([settle(0), initiateOrder(db, 'fresh', 'offer', 'landly_test')])
    expect(started.orderId).toBe('fresh_offer')
    expect((await db.doc('orders/fresh_offer').get()).get('status')).toBe('pending')
    expect((await db.doc('offers/offer').get()).get('claimedCount')).toBe(1)
  })
})
