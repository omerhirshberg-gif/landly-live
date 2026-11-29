import { createHash } from 'node:crypto'
import type { Firestore } from 'firebase-admin/firestore'

// An offer with no quantity limit (totalQuantity null) has nothing to check its claim count against, so it never needs the
// count inside the settlement transaction. Writing it to the one offer document would make every sale of a popular offer queue
// on that document (Firestore sustains about one write a second per document), so the count is spread over CLAIM_SHARDS
// documents at offers/{id}/claimShards/{0..9}. Each sale adds one to a single shard (picked from the order id, so a retry lands
// on the same one) and a reader adds the shards to the offer's own claimedCount. An offer WITH a limit keeps the strict
// single-document count: its stock check must read and write one number atomically.
export const CLAIM_SHARDS = 10
export const CLAIM_SHARD_COLLECTION = 'claimShards'

/** The shard (0..9) that counts this order's claim; stable for an offer and order. */
export function claimShardFor(offerId: string, orderId: string): number {
  return createHash('sha256').update(`${offerId}:${orderId}`).digest().readUInt32BE(0) % CLAIM_SHARDS
}

export const claimShardRef = (db: Firestore, offerId: string, shard: number) =>
  db.collection('offers').doc(offerId).collection(CLAIM_SHARD_COLLECTION).doc(String(shard))

const numberOf = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0)

/** Claims counted in the shards of each offer (offers that never sold unlimited have none). One batched read per call. */
export async function readShardedClaims(db: Firestore, offerIds: readonly string[]): Promise<Map<string, number>> {
  const totals = new Map<string, number>()
  const ids = [...new Set(offerIds)]
  if (ids.length === 0) return totals
  const refs = ids.flatMap((id) => Array.from({ length: CLAIM_SHARDS }, (_, shard) => claimShardRef(db, id, shard)))
  const snaps = await db.getAll(...refs)
  snaps.forEach((snap, i) => {
    if (!snap.exists) return
    const id = ids[Math.floor(i / CLAIM_SHARDS)]!
    totals.set(id, (totals.get(id) ?? 0) + numberOf(snap.data()?.count))
  })
  return totals
}

/**
 * The claims of each offer: its own claimedCount plus its shards. Only an unlimited offer can have shards, so only those
 * pay for the extra read.
 */
export async function claimedCountsOf(db: Firestore, offers: readonly { id: string; totalQuantity: unknown; claimedCount: unknown }[]): Promise<Map<string, number>> {
  const sharded = await readShardedClaims(db, offers.filter((o) => o.totalQuantity === null || o.totalQuantity === undefined).map((o) => o.id))
  return new Map(offers.map((o) => [o.id, (Number(o.claimedCount) || 0) + (sharded.get(o.id) ?? 0)]))
}
