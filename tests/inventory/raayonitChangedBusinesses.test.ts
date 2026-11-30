import { readFileSync } from 'node:fs'
import { Timestamp } from 'firebase-admin/firestore'
import { describe, expect, it } from 'vitest'
import { ARCHIVED_REASON, CARD_TABS, tabOf } from '@/lib/inventory/raayonitCardTabs'
import { changedGroupOf, changedRowOf, sortChanged } from '@/lib/inventory/raayonitChangedList'
import { diffCatalog, isArchivedCard, type ExistingCard, type LiveEntry } from '@/lib/inventory/raayonitLiveDiff'
import { recordBusinessChanges, type RecordedChange } from '@/lib/inventory/ledger/businessChanges'
import { alertContent, alertGroups, needsAlert } from '@/lib/inventory/raayonitSyncAlert'
import { driftChange } from '@/lib/inventory/raayonitBranchDrift'
import type { SyncReport } from '@/lib/inventory/raayonitDailySync'

const card = (o: Partial<ExistingCard>): ExistingCard => ({ id: 'c1', sourceKey: 'raayonit:torta', brandName: 'טורטה לוקה', published: false, pending: false, ...o })
const live: LiveEntry[] = [{ key: 'other', nameHe: 'אחר', nameEn: 'Other', source: 'listing' }]

// A minimal Firestore: collection().orderBy().limit().get() and doc().create(), enough for recordBusinessChanges.
function fakeDb() {
  const docs = new Map<string, Record<string, unknown>>()
  const db = {
    collection: () => ({
      orderBy: () => ({ limit: () => ({ get: async () => ({ docs: [...docs.values()].map((data) => ({ data: () => data })) }) }) }),
      doc: (id: string) => ({ create: async (data: Record<string, unknown>) => { if (docs.has(id)) throw new Error('exists'); docs.set(id, data) } }),
    }),
  }
  return { db: db as never, docs }
}

describe('archival never leaves a card pending as well', () => {
  it('an archived card lists under Removed only, whatever its pending flag says', () => {
    expect(tabOf({ published: false, pending: true, archivedReason: ARCHIVED_REASON })).toBe('archive')
    expect(tabOf({ published: false, pending: true })).toBe('pending')
    expect(CARD_TABS).toEqual(['active', 'pending', 'archive', 'hidden'])
  })
  it('the sync, the approval and the print reconcile all clear the pending flag when they archive', () => {
    const sync = readFileSync('lib/inventory/raayonitCatalogSync.ts', 'utf8')
    expect(sync.match(/raayonitSyncPending: false, pendingSince: FieldValue\.delete\(\), sourceKey: `retired:/g)).toHaveLength(2)
    expect(readFileSync('lib/inventory/ledger/businessChangeApproval.ts', 'utf8')).toMatch(/published: false, raayonitSyncPending: false, pendingSince: FieldValue\.delete\(\), archivedReason/)
    expect(readFileSync('lib/inventory/raayonitPrintReconcile.ts', 'utf8')).toMatch(/published: false, raayonitSyncPending: false, archivedReason/)
  })
})

describe('a removal is previewed once', () => {
  it('already archived or retired cards never come back as removed', () => {
    const archived = card({ sourceKey: 'retired:c1', archivedReason: ARCHIVED_REASON, archivedSourceKey: 'raayonit:torta' })
    expect(isArchivedCard(archived)).toBe(true)
    expect(diffCatalog(live, [archived]).removed).toEqual([])
    const flaggedKey = card({ sourceKey: 'raayonit:torta', archivedReason: ARCHIVED_REASON, pending: true })
    expect(diffCatalog(live, [flaggedKey]).removed).toEqual([])
  })
  it('a live card the directory dropped is removed; a staged, rejected or hidden card is not (Torta Loca)', () => {
    expect(diffCatalog(live, [card({ published: true })]).removed.map((c) => c.id)).toEqual(['c1'])
    expect(diffCatalog(live, [card({ published: false, pending: true })]).removed).toEqual([])
    // Rejected from the pending tab: unpublished, no pending flag, not archived, key still raayonit:*.
    expect(diffCatalog(live, [card({ published: false, pending: false })]).removed).toEqual([])
  })
  it('a change still waiting for review is not recorded again on a later night', async () => {
    const { db, docs } = fakeDb()
    const removed: RecordedChange = { kind: 'removed', key: 'raayonit:torta', nameHe: 'טורטה לוקה', payload: { offerId: 'c1' } }
    expect((await recordBusinessChanges(db, '2026-11-28', [removed])).created).toBe(1)
    expect((await recordBusinessChanges(db, '2026-11-29', [removed])).created).toBe(0)
    expect(docs.size).toBe(1)
  })
  it('an identical update is recorded once, a different one is new', async () => {
    const { db } = fakeDb()
    const u = (after: string): RecordedChange => ({ kind: 'updated', key: 'raayonit:12', nameHe: 'מסעדה', after })
    expect((await recordBusinessChanges(db, '2026-11-28', [u('phones 1')])).created).toBe(1)
    expect((await recordBusinessChanges(db, '2026-11-29', [u('phones 1')])).created).toBe(0)
    expect((await recordBusinessChanges(db, '2026-11-30', [u('phones 2')])).created).toBe(1)
  })
  it('records who ran it', async () => {
    const { db, docs } = fakeDb()
    await recordBusinessChanges(db, '2026-11-28', [{ kind: 'added', key: 'k', nameHe: 'חדש' }], Timestamp.now(), 'raayonit', 'manual')
    expect([...docs.values()][0]).toMatchObject({ source: 'manual', status: 'pending' })
  })
})

describe('the Changed businesses tab', () => {
  const at = '2026-11-29T01:00:00.000Z'
  it('classifies every kind into Added, Removed or Updated', () => {
    expect(['added', 'removed', 'updated', 'method_changed'].map(changedGroupOf)).toEqual(['added', 'removed', 'updated', 'updated'])
  })
  it('an update carries its summary and field-level lines; a method change reads as an update', () => {
    const u = changedRowOf('a', { kind: 'updated', nameHe: 'מסעדה', after: 'branches +1, phones 2', payload: { details: ['branch added: הרצל 1'] }, source: 'manual', status: 'pending' }, at)
    expect(u).toMatchObject({ group: 'updated', summary: 'branches +1, phones 2', details: ['branch added: הרצל 1'], source: 'manual' })
    expect(changedRowOf('b', { kind: 'method_changed', nameHe: 'x', before: 'listing', after: 'listing+phone' }, at)).toMatchObject({ group: 'updated', details: ['redemption: listing -> listing+phone'], source: 'nightly' })
    expect(changedRowOf('c', { kind: 'removed', nameHe: 'y' }, at).group).toBe('removed')
    expect(changedRowOf('d', { kind: 'added', nameHe: 'z', payload: { known: true } }, at).summary).toBe('known')
  })
  it('lists newest first', () => {
    const rows = [changedRowOf('1', { kind: 'added' }, '2026-11-27T00:00:00Z'), changedRowOf('2', { kind: 'added' }, '2026-11-29T00:00:00Z')]
    expect(sortChanged(rows).map((r) => r.id)).toEqual(['2', '1'])
  })
  it('summarises branch drift field by field, capped', () => {
    const c = driftChange({ key: '1', nameHe: 'מסעדה', cardBranches: 2, liveBranches: 3, added: [{ address: 'הרצל 1', phone: '03-1' }], missing: [{ address: 'דיזנגוף 2', phone: '' }], changed: [{ address: 'א', field: 'phone', before: '1', after: '2' }, { address: 'ב', field: 'kosher', before: 'false', after: 'true' }] })
    expect(c.summary).toBe('branches +1, branches -1, phones 1, kosher 1')
    expect(c.details).toHaveLength(4)
    expect(c.changes.map((x) => x.changeType)).toEqual(['branch_added', 'branch_removed', 'kosher', 'phone'])
  })
  it('is wired: API view, panel tab, he and en labels, other tabs untouched', () => {
    expect(readFileSync('app/api/admin/raayonit/offers/route.ts', 'utf8')).toContain("searchParams.get('view') === 'changes'")
    const panel = readFileSync('components/admin/inventory/RaayonitCardsPanel.tsx', 'utf8')
    expect(panel).toContain("[...CARD_TABS, 'changed']")
    expect(panel).toContain('<ChangedList')
    expect(readFileSync('lib/admin/translations/he.ts', 'utf8')).toContain("'rc.tab.changed': 'עסקים שהשתנו'")
    expect(readFileSync('lib/admin/translations/en.ts', 'utf8')).toContain("'rc.tab.changed': 'Changed businesses'")
  })
})

describe('the nightly email', () => {
  const report = (o: Partial<SyncReport>): SyncReport => ({ date: '2026-11-29', status: 'ok', dry: false, startedAt: '', finishedAt: '', counts: { rows: 0, liveBrands: 0, existing: 0, added: 0, addedKnown: 0, pendingReview: 0, reactivated: 0, archived: 0, unchanged: 0 }, added: [], reactivated: [], archived: [], ...o })
  it('stays silent when nothing changed and on a dry run', () => {
    expect(needsAlert(report({}))).toBe(false)
    expect(needsAlert(report({ dry: true, added: [{ key: 'k', nameHe: 'חדש', nameEn: 'New', kind: 'known', category: 'food' }] }))).toBe(false)
  })
  it('sends for added, removed or updated businesses and for a guard stop', () => {
    expect(needsAlert(report({ archived: [{ id: 'c1', nameHe: 'ירד' }] }))).toBe(true)
    expect(needsAlert(report({ updated: [{ key: 'k', nameHe: 'עודכן', summary: 'phones 1', details: [] }] }))).toBe(true)
    expect(needsAlert(report({ status: 'aborted_guard', abortReason: 'too many removals' }))).toBe(true)
  })
  it('groups the exact businesses with Hebrew titles and field-level details', () => {
    const r = report({
      added: [{ key: 'k', nameHe: 'חדש', nameEn: 'New', kind: 'unknown', category: 'food' }],
      archived: [{ id: 'c1', nameHe: 'טורטה לוקה' }],
      updated: [{ key: 'raayonit:1', nameHe: 'מסעדה', summary: 'phones 1', details: ['phone, הרצל 1: 03-1 -> 03-2'], changes: [{ businessId: 'raayonit:1', businessName: 'מסעדה', changeType: 'phone', branch: 'הרצל 1, תל אביב', before: '03-1', after: '03-2' }] }],
    })
    expect(alertGroups(r).map((g) => g.title)).toEqual(['עסקים שנוספו', 'עסקים שירדו מהקטלוג', 'עסקים שעודכנו'])
    const { subject, text, html } = alertContent(r)
    expect(subject).toBe('סנכרון רעיונית: 3 שינויים בעסקים (1 נוספו, 1 ירדו, 1 עודכנו)')
    expect(text).toContain('טורטה לוקה — פעיל באתר')
    expect(text).toContain('מסעדה — טלפון — סניף הרצל 1, תל אביב: 03-1 ← 03-2')
    expect(html).toContain('<bdi dir="auto">טורטה לוקה</bdi>')
    expect(html).toContain('<bdi dir="ltr">2026-11-29</bdi>')
  })
  it('goes to the team inbox', () => {
    const src = readFileSync('lib/inventory/raayonitSyncAlert.ts', 'utf8')
    expect(src).toContain('to: SUPPORT_EMAIL,')
    expect(src).not.toContain('COSTS_REPORT_EMAIL')
  })
})
