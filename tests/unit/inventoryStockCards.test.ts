import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { InventoryPool } from '@/lib/admin/inventoryRows'
import { buildStockCards, groupsFor, planUpload, totalOf, type LedgerProductRow, type UploadTarget } from '@/lib/admin/stockCards'
import { en } from '@/lib/admin/translations/en'
import { he } from '@/lib/admin/translations/he'

const pool = (poolId: string, value: number, o: Partial<InventoryPool> = {}): InventoryPool => ({ poolId, offerId: null, title: '', faceValueAgorot: value * 100, priceAgorot: value * 89, status: 'active', totalPurchased: 25, allocatedCount: 11, remainingCount: 14, warningThreshold: 10, ...o })
const product = (id: string, value: number, counts: Record<string, number>, o: Partial<LedgerProductRow> = {}): LedgerProductRow => ({ id, supplierId: 'raayonit', title: '', faceValueAgorot: value * 100, salePriceAgorot: value * 89, issueMode: 'stock', active: true, lowStockThreshold: 10, counts, ...o })

describe('one stock card per voucher value', () => {
  it('shows the ledger, not the frozen pool counters, once a value sells from it (the 14 / 11 against 13 / 12 case)', () => {
    const cards = buildStockCards([pool('a', 100)], [product('a', 100, { IN_STOCK: 13, DELIVERED: 12, RESERVED: 1, REDEEMED: 2, PARTIALLY_REDEEMED: 3, CANCELLED: 4 })], [{ poolId: 'a' }, { poolId: 'x', variantPoolIds: ['a'] }])
    expect(cards).toHaveLength(1)
    expect(cards[0]).toMatchObject({ id: 'a', store: 'ledger', available: 13, delivered: 12, ledger: { reserved: 1, redeemed: 2, partial: 3, cancelled: 4 }, linkedOffers: 2, health: 'ok' })
  })
  it('keeps the pool for a value with no ledger product, or one still being moved (inactive)', () => {
    const cards = buildStockCards([pool('a', 100), pool('b', 150)], [product('b', 150, { IN_STOCK: 9 }, { active: false })], [])
    expect(cards.map((c) => [c.id, c.store, c.available, c.delivered])).toEqual([['a', 'pool', 14, 11], ['b', 'pool', 14, 11]])
  })
  it('sorts by value and leaves out products that are not Raayonit stock', () => {
    const cards = buildStockCards([pool('c', 200), pool('a', 100)], [product('b', 150, {}), product('m', 50, {}, { supplierId: 'multipass' }), product('d', 60, {}, { issueMode: 'dynamic' })], [])
    expect(cards.map((c) => c.faceValueAgorot / 100)).toEqual([100, 150, 200])
  })
  it('warns at the threshold of the store in use', () => {
    const health = (n: number) => buildStockCards([pool('a', 100, { warningThreshold: 0 })], [product('a', 100, { IN_STOCK: n }, { lowStockThreshold: 5 })], [])[0]!.health
    expect([health(0), health(5), health(6)]).toEqual(['out', 'low', 'ok'])
  })
})

describe('where uploaded codes go', () => {
  const target = (id: string, value: number, store: UploadTarget['store'], archived = false): UploadTarget => ({ id, title: '', faceValueAgorot: value * 100, store, archived })
  const targets = [target('a', 100, 'ledger'), target('b', 150, 'ledger'), target('c', 200, 'pool'), target('d', 250, 'pool', true)]
  const rows = [100, 150, 200, 100, 250, 300].map((amount, i) => ({ code: `c${i}`, amount }))

  it('splits a mixed file by the store that sells each amount', () => {
    const groups = planUpload(rows, targets)
    expect(groupsFor(groups, 'ledger').map((g) => [g.amount, g.entries.length])).toEqual([[100, 2], [150, 1]])
    expect(groupsFor(groups, 'pool').map((g) => [g.amount, g.target?.id])).toEqual([[200, 'c']])
    expect(totalOf(groupsFor(groups, 'ledger'))).toBe(350)
  })
  it('never drops a row silently: every row is in a group, and a group left out says why', () => {
    const groups = planUpload(rows, targets)
    expect(groups.flatMap((g) => g.entries)).toHaveLength(rows.length)
    expect(groups.filter((g) => !g.target).map((g) => [g.amount, g.skip])).toEqual([[250, 'archived'], [300, 'no_stock']])
    for (const g of groups) expect(g.target === null).toBe(g.skip !== null)
  })
  it('opened from one card, takes only that value', () => {
    const groups = planUpload(rows, targets, targets[0])
    expect(groups.filter((g) => g.target).map((g) => g.amount)).toEqual([100])
    expect(groups.filter((g) => g.skip === 'other_value')).toHaveLength(4)
  })
  it('the dialog uses that plan for both routes', () => {
    const src = readFileSync('components/admin/inventory/RaayonitStockModal.tsx', 'utf8')
    expect(src).toMatch(/stageImport\(\{[^\n]*rows: ledgerOpen\.flatMap/)
    expect(src).toMatch(/for \(const g of poolsOpen\)[\s\S]{0,80}\/api\/admin\/pools\/\$\{g\.target!\.id\}\/codes/)
  })
})

describe('the page', () => {
  it('has one review list and no leftovers of the old panels', () => {
    for (const f of ['LedgerPanel', 'RaayonitCardsPanel']) expect(existsSync(`components/admin/inventory/${f}.tsx`)).toBe(false)
  })
  it('blocks Approve while Raayonit is hidden for exactly the kinds the server refuses', () => {
    const kinds = (file: string, name: string) => new RegExp(`${name}: readonly string\\[\\] = (\\[[^\\]]*\\])`).exec(readFileSync(file, 'utf8'))?.[1]
    const server = kinds('lib/inventory/ledger/businessChangeApproval.ts', 'ACKNOWLEDGE_KINDS')
    expect(server).toBeTruthy()
    expect(kinds('components/admin/inventory/PendingReviewTab.tsx', 'APPROVABLE_WHILE_HIDDEN')).toBe(server)
  })
  it('describes the syncs without jargon', () => {
    for (const [k, v] of Object.entries(he)) if (k.startsWith('rs.')) expect(v, k).not.toMatch(/הצד השני|שיקוף/)
    for (const [k, v] of Object.entries(en)) if (k.startsWith('rs.')) expect(v, k).not.toMatch(/\b(peer|mirror|reconcile|catalog with)\b/i)
  })
})
