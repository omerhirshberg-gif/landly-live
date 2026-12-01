import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { Timestamp } from 'firebase-admin/firestore'
import snapshot from '@/lib/inventory/raayonitCatalog.snapshot.json'
import type { RaayonitBrand } from '@/lib/inventory/raayonitCatalog'
import { branchLockId, changeHash } from '@/lib/inventory/raayonitChangeHash'
import { branchDrift, driftChange, splitDrift } from '@/lib/inventory/raayonitBranchDrift'
import { applySafeDrift, branchCounters, removeBranches } from '@/lib/inventory/raayonitSafeApply'
import { chainGroups, chainLinkMap, linkOf } from '@/lib/inventory/raayonitChainLinks'
import { cardBadgeOf, workflowOf } from '@/lib/inventory/raayonitCardTabs'
import { changedRowOf, filterOfState, isDecisionState, reviewStateOf } from '@/lib/inventory/raayonitChangedList'
import { recordBusinessChanges, type RecordedChange } from '@/lib/inventory/ledger/businessChanges'
import { driftRecords } from '@/lib/inventory/raayonitDriftApply'
import { translate } from '@/lib/admin/translations'
import type { ExistingCard, LiveDirectory } from '@/lib/inventory/raayonitLiveDiff'
import type { ListingRow } from '@/lib/inventory/raayonitListing'

const row = (sid: string, title: string, address: string, phone = '', kosher = false): ListingRow => ({ rowId: `r${sid}${address.length}`, sid, sectionId: '15', regionId: '1', title, address, phone, website: '', kosher })
const live = (rows: ListingRow[]): LiveDirectory => ({ rows, sections: [{ id: '15', title: 'בתי קפה ומסעדות', description: '' }], entries: [], suspended: [], suspendedRows: [] })
const card = (o: Partial<ExistingCard> & { branches: NonNullable<ExistingCard['branches']> }): ExistingCard => ({ id: 'offer-1', sourceKey: 'raayonit:l-100', brandName: 'קפה נעמי', published: true, pending: false, ...o })
const a = row('100', 'קפה נעמי', 'הרצל 1, תל אביב', '03-1111111')
const b = row('100', 'קפה נעמי', 'דיזנגוף 5, תל אביב', '03-2222222')

function fakeDb() {
  const docs = new Map<string, Record<string, unknown>>()
  const db = { collection: () => ({ orderBy: () => ({ limit: () => ({ get: async () => ({ docs: [...docs.values()].map((data) => ({ data: () => data })) }) }) }), doc: (id: string) => ({ create: async (data: Record<string, unknown>) => { if (docs.has(id)) throw new Error('exists'); docs.set(id, data) } }) }) }
  return { db: db as never, docs }
}

describe('content hash', () => {
  const c = (branch: string, after: string) => ({ changeType: 'phone' as const, branch, before: '1', after })
  it('ignores order, case and spacing, and changes with the content', () => {
    expect(changeHash([c('הרצל 1', '2'), c('דיזנגוף 5', '3')])).toBe(changeHash([c('דיזנגוף  5', '3'), c('הרצל 1', '2')]))
    expect(changeHash([c('הרצל 1', '2')])).not.toBe(changeHash([c('הרצל 1', '4')]))
  })
  it('a reviewed hash is never recorded again, while a genuinely new diff with the same summary is', async () => {
    const { db, docs } = fakeDb()
    const rec = (hash: string): RecordedChange => ({ kind: 'branches_removed', key: 'raayonit:l-100', nameHe: 'קפה נעמי', after: 'branches -1', contentHash: hash })
    expect((await recordBusinessChanges(db, '2026-11-28', [rec('h1')])).created).toBe(1)
    for (const d of docs.values()) d.status = 'dismissed'
    expect((await recordBusinessChanges(db, '2026-11-29', [rec('h1')])).created).toBe(0)
    expect((await recordBusinessChanges(db, '2026-11-30', [rec('h2')])).created).toBe(1)
  })
  it('a hash an admin reviewed on the card is skipped by the nightly plan', () => {
    const cards = [card({ branches: [{ address: a.address, phone: a.phone }, { address: 'ישן 9, חיפה', phone: '' }] })]
    const entry = branchDrift(live([a]), cards).brands[0]!
    const hash = changeHash(driftChange(splitDrift(entry).removal!).changes)
    expect(driftRecords([entry], new Map([['offer-1', new Set<string>()]])).records.map((r) => r.kind)).toEqual(['branches_removed'])
    expect(driftRecords([entry], new Map([['offer-1', new Set([hash])]])).records).toEqual([])
  })
})

describe('manual branch locks', () => {
  it('a removed branch is not added back, a kept branch is not reported missing', () => {
    const removedKey = branchDrift(live([a, b]), [card({ branches: [{ address: a.address, phone: a.phone }] })]).brands[0]!.added[0]!.address
    expect(removedKey).toBe(b.address)
    const lockId = branchLockId('דיזנגוף 5 תל אביב')
    expect(branchDrift(live([a, b]), [card({ branches: [{ address: a.address, phone: a.phone }], branchLocks: { [lockId]: 'removed' } })]).brands).toEqual([])
    const keepId = branchLockId('ישן 9 חיפה')
    expect(branchDrift(live([a]), [card({ branches: [{ address: a.address, phone: a.phone }, { address: 'ישן 9, חיפה', phone: '' }], branchLocks: { [keepId]: 'keep' } })]).brands).toEqual([])
  })
})

describe('safe auto-apply and approved removal', () => {
  const stored = [{ name: 'קפה נעמי', city: 'תל אביב', address: a.address, phone: '03-9999999', kosher: false }, { name: 'ישן', city: 'חיפה', address: 'ישן 9, חיפה', phone: '' }]
  const entry = branchDrift(live([a, b]), [card({ branches: stored })]).brands[0]!
  it('splits the drift: phones and new branches apply, removals wait', () => {
    const { safe, removal } = splitDrift(entry)
    expect(safe!.missing).toEqual([])
    expect(removal!.added).toEqual([])
    expect(removal!.missing.map((m) => m.address)).toEqual(['ישן 9, חיפה'])
  })
  it('writes the new phone and the new branch, and keeps the branch Raayonit dropped', () => {
    const next = applySafeDrift(stored, splitDrift(entry).safe!, 'קפה נעמי')
    expect(next).toHaveLength(3)
    expect(next[0]).toMatchObject({ phone: '03-1111111' })
    expect(next.map((x) => x.address)).toContain(b.address)
    expect(next.map((x) => x.address)).toContain('ישן 9, חיפה')
    expect(branchCounters(next).chainsCount).toBe(3)
  })
  it('an approved removal drops only the named branches', () => {
    expect(removeBranches(stored, ['ישן 9, חיפה']).map((x) => x.address)).toEqual([a.address])
  })
})

describe('chain links', () => {
  const groups = chainGroups((snapshot as { brands: RaayonitBrand[] }).brands)
  it('finds ADAM HOTELS with its four hotels, and no false groups', () => {
    const adam = groups.find((g) => g.parentName === 'ADAM HOTELS')!
    expect(adam.children).toEqual(['מלון 1935', 'מלון פיורי 41', 'אדם בוטיק', 'מלון איב'])
    expect(groups.map((g) => g.parentName).sort()).toEqual(['ADAM HOTELS', 'joya', 'הסושיה'])
  })
  it('links both ways', () => {
    const map = chainLinkMap(groups)
    expect(linkOf(map, 'ADAM HOTELS')).toMatchObject({ role: 'parent', others: ['מלון 1935', 'מלון פיורי 41', 'אדם בוטיק', 'מלון איב'] })
    expect(linkOf(map, 'מלון איב')).toMatchObject({ role: 'child', parent: 'ADAM HOTELS' })
    expect(linkOf(map, 'פיצה סטורי')).toBeNull()
  })
})

describe('three-place workflow and one badge', () => {
  const c = (tab: 'active' | 'pending' | 'archive' | 'hidden', rejected = false, superseded = false) => ({ tab, rejected, superseded })
  it('places every card exactly once', () => {
    expect(workflowOf(c('pending'))).toEqual({ tab: 'new', filter: null })
    expect(workflowOf(c('hidden'))).toEqual({ tab: 'new', filter: null })
    expect(workflowOf(c('hidden', true))).toEqual({ tab: 'directory', filter: 'hidden' })
    expect(workflowOf(c('hidden', false, true))).toEqual({ tab: 'directory', filter: 'hidden' })
    expect(workflowOf(c('active'))).toEqual({ tab: 'directory', filter: 'active' })
    expect(workflowOf(c('archive'))).toEqual({ tab: 'directory', filter: 'archive' })
  })
  it('gives one badge per card', () => {
    expect(['active', 'pending', 'archive'].map((t) => cardBadgeOf(c(t as 'active')))).toEqual(['live', 'awaiting', 'archived'])
    expect(cardBadgeOf(c('hidden'))).toBe('draft')
    expect(cardBadgeOf(c('hidden', true))).toBe('rejected')
  })
  it('derives one review state per change and which need a decision', () => {
    expect(reviewStateOf('updated', 'pending', true)).toBe('auto_applied')
    expect(reviewStateOf('updated', 'pending', false)).toBe('noted')
    expect(reviewStateOf('branches_removed', 'pending', false)).toBe('branch_removal')
    expect(reviewStateOf('removed', 'pending', false)).toBe('business_closed')
    expect(reviewStateOf('added', 'pending', false)).toBe('new_business')
    expect(reviewStateOf('added', 'approved', false)).toBe('reviewed')
    expect(isDecisionState('branch_removal')).toBe(true)
    expect(isDecisionState('auto_applied')).toBe(false)
    expect(filterOfState('auto_applied')).toBe('applied')
    expect(filterOfState('new_business')).toBe('approval')
  })
  it('a stored change reads back with its state', () => {
    const r = changedRowOf('x', { kind: 'updated', key: 'k', nameHe: 'n', status: 'pending', payload: { autoApplied: true, changes: [] }, detectedAt: Timestamp.now() }, null)
    expect(r.state).toBe('auto_applied')
    expect(changedRowOf('y', { kind: 'branches_removed', nameHe: 'n', after: 'branches -1', payload: { changes: [{ businessId: 'k', businessName: 'n', changeType: 'branch_removed', branch: 'x', before: '', after: '' }] } }, null).changes).toHaveLength(1)
  })
  it('every new label exists in Hebrew and English', () => {
    for (const k of ['rc.tbl.approve', 'rc.tbl.ignore', 'rc.tbl.auto', 'rc.tbl.autoHint', 'rc.tbl.kind.returning', 'rc.chg.settled.network_member', 'rc.wf.new', 'rs.summary']) {
      expect(translate('he', k as never, { parent: 'x', n: 1 })).not.toBe(translate('en', k as never, { parent: 'x', n: 1 }))
    }
    expect(readFileSync('components/admin/inventory/RaayonitCardsPanel.tsx', 'utf8')).toContain('<ChangesTable rows={rows}')
  })
})
