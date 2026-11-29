import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import { eventsGroupedByVoucher } from '@/lib/inventory/ledger/alerts'

// A fake events collection: where('voucherId', 'in', ids).get() returns every event of those vouchers.
function fakeDb(events: { voucherId: string; type: string; amountAgorot: number }[]) {
  const queries: string[][] = []
  let inFlight = 0
  let maxInFlight = 0
  const db = {
    collection: () => ({
      where: (_f: string, _op: string, ids: string[]) => ({
        get: async () => {
          queries.push(ids)
          inFlight++
          maxInFlight = Math.max(maxInFlight, inFlight)
          await new Promise((r) => setTimeout(r, 1))
          inFlight--
          return { docs: events.filter((e) => ids.includes(e.voucherId)).map((e) => ({ data: () => e })) }
        },
      }),
    }),
  }
  return { db: db as never, queries, maxInFlight: () => maxInFlight }
}

describe('eventsGroupedByVoucher (the daily balance check)', () => {
  it('reads 500 vouchers in 17 queries of at most 30 ids, not 500 queries', async () => {
    const ids = Array.from({ length: 500 }, (_, i) => `v${i}`)
    const { db, queries } = fakeDb([])
    await eventsGroupedByVoucher(db, ids)
    expect(queries).toHaveLength(17)
    expect(Math.max(...queries.map((q) => q.length))).toBeLessThanOrEqual(30)
    expect(queries.flat().sort()).toEqual([...ids].sort())
  })
  it('groups each voucher\'s events under it', async () => {
    const { db } = fakeDb([
      { voucherId: 'a', type: 'REDEMPTION', amountAgorot: 100 },
      { voucherId: 'b', type: 'ADJUSTMENT', amountAgorot: 5 },
      { voucherId: 'a', type: 'REDEMPTION', amountAgorot: 50 },
    ])
    const grouped = await eventsGroupedByVoucher(db, ['a', 'b', 'c'])
    expect(grouped.get('a')).toEqual([{ type: 'REDEMPTION', amountAgorot: 100 }, { type: 'REDEMPTION', amountAgorot: 50 }])
    expect(grouped.get('b')).toHaveLength(1)
    expect(grouped.has('c')).toBe(false)
  })
  it('runs only a few queries at a time and does nothing for no vouchers', async () => {
    const many = fakeDb([])
    await eventsGroupedByVoucher(many.db, Array.from({ length: 300 }, (_, i) => `v${i}`))
    expect(many.maxInFlight()).toBeLessThanOrEqual(4)
    const none = fakeDb([])
    expect((await eventsGroupedByVoucher(none.db, [])).size).toBe(0)
    expect(none.queries).toEqual([])
  })
})
