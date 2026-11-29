import { describe, expect, it } from 'vitest'
import { CLAIM_SHARDS, claimShardFor, claimedCountsOf, readShardedClaims } from '@/lib/offers/claimShards'

describe('claimShardFor', () => {
  it('is stable for an offer and order, so a retry lands on the same shard', () => {
    expect(claimShardFor('offer', 'u1_offer')).toBe(claimShardFor('offer', 'u1_offer'))
  })
  it('always lands in 0..9 and spreads orders over every shard', () => {
    const seen = new Set<number>()
    for (let i = 0; i < 500; i++) {
      const shard = claimShardFor('offer', `user${i}_offer`)
      expect(Number.isInteger(shard) && shard >= 0 && shard < CLAIM_SHARDS).toBe(true)
      seen.add(shard)
    }
    expect(seen.size).toBe(CLAIM_SHARDS)
  })
})

function fakeDb(counts: Record<string, number>) {
  const gets: number[] = []
  const db = {
    collection: (c: string) => ({ doc: (offer: string) => ({ collection: (sub: string) => ({ doc: (shard: string) => ({ path: `${c}/${offer}/${sub}/${shard}`, offer, shard }) }) }) }),
    getAll: async (...refs: { path: string; offer: string; shard: string }[]) => {
      gets.push(refs.length)
      return refs.map((r) => {
        const count = counts[`${r.offer}/${r.shard}`]
        return { exists: count !== undefined, data: () => ({ count }) }
      })
    },
  }
  return { db: db as never, gets }
}

describe('reading sharded claims', () => {
  it('adds each offer\'s shards, in one batched read', async () => {
    const { db, gets } = fakeDb({ 'a/0': 3, 'a/4': 2, 'b/9': 7 })
    const totals = await readShardedClaims(db, ['a', 'b', 'c', 'a'])
    expect([totals.get('a'), totals.get('b'), totals.get('c')]).toEqual([5, 7, undefined])
    expect(gets).toEqual([3 * CLAIM_SHARDS])
  })
  it('reads nothing for no offers', async () => {
    const { db, gets } = fakeDb({})
    expect((await readShardedClaims(db, [])).size).toBe(0)
    expect(gets).toEqual([])
  })
  it('only an unlimited offer pays for the shard read; a limited one keeps its own count', async () => {
    const { db, gets } = fakeDb({ 'free/1': 10, 'capped/1': 99 })
    const totals = await claimedCountsOf(db, [
      { id: 'free', totalQuantity: null, claimedCount: 4 },
      { id: 'capped', totalQuantity: 50, claimedCount: 20 },
    ])
    expect(totals.get('free')).toBe(14)
    expect(totals.get('capped')).toBe(20)
    expect(gets).toEqual([CLAIM_SHARDS])
  })
  it('ignores malformed shard values', async () => {
    const { db } = fakeDb({ 'a/0': -3, 'a/1': Number.NaN, 'a/2': 2 })
    expect((await readShardedClaims(db, ['a'])).get('a')).toBe(2)
  })
})
