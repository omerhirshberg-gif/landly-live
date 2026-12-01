import { renderToStaticMarkup } from 'react-dom/server'
import { Timestamp } from 'firebase-admin/firestore'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryFirestore } from '../helpers/memoryFirestore'
import ChangesTable from '@/components/admin/inventory/ChangesTable'
import { recordBusinessChanges, type RecordedChange } from '@/lib/inventory/ledger/businessChanges'
import { approveBusinessChange, dismissBusinessChange } from '@/lib/inventory/ledger/businessChangeApproval'
import { changeFingerprint, openLockId, suppressionOf } from '@/lib/inventory/raayonitChangeIdentity'
import { changedRowOf, withNights } from '@/lib/inventory/raayonitChangedList'
import { brandIdentities, sameBusiness } from '@/lib/inventory/raayonitIdentity'
import { diffCatalog, type ExistingCard, type LiveEntry } from '@/lib/inventory/raayonitLiveDiff'
import { applyMirrorOps } from '@/lib/inventory/raayonitMirrorApply'
import { classifyPrint, rowIdentities } from '@/lib/inventory/raayonitPrintList'
import { applyStaleSettle, planStaleSettle, readPendingChanges } from '@/lib/inventory/raayonitStaleChanges'

// The two recurring review-queue faults seen in production (Nov 2026): the same business waiting several times ("Torta Loca" removed on four nights,
// "ADAM HOTELS" added on two), and a business we already hold ("אווזי תל אביב") coming back every night as a new business.

vi.mock('server-only', () => ({}))
const lang = vi.hoisted(() => ({ current: 'he' as 'he' | 'en' }))
vi.mock('@/lib/admin/translations', async (orig) => {
  const real = await orig<typeof import('@/lib/admin/translations')>()
  return { ...real, useAdminT: () => ({ t: (k: string, v?: Record<string, unknown>) => real.translate(lang.current, k as never, v as never), tn: () => '', locale: lang.current, dir: lang.current === 'he' ? 'rtl' : 'ltr' }) }
})

let store: MemoryFirestore
const db = () => store.db as never
const changes = () => store.list('businessChanges')
const locks = () => store.list('businessChangesOpen')
beforeEach(() => { store = new MemoryFirestore() })

const branch = (address: string, phone = '03-1234567') => ({ name: 'סניף', address, phone, kosher: false })
const added = (key: string, nameHe: string, branches = [branch('אצ״ל 54, תל אביב')]): RecordedChange => ({ kind: 'added', key, nameHe, payload: { brand: { key, nameHe, nameEn: '', branches }, known: false, reuseOfferId: null } })
const removed = (key: string, nameHe: string, offerId: string): RecordedChange => ({ kind: 'removed', key, nameHe, payload: { offerId, sourceKey: key } })
const card = (o: Partial<ExistingCard>): ExistingCard => ({ id: 'c1', sourceKey: 'raayonit:l-1', brandName: 'עסק', published: true, pending: false, ...o })

describe('one pending change per business (open lock)', () => {
  it('the same new business on two nights is recorded once, and its lock names the row', async () => {
    expect((await recordBusinessChanges(db(), '2026-11-29', [added('l-2829', 'אווזי תל אביב')])).created).toBe(1)
    const second = await recordBusinessChanges(db(), '2026-11-30', [added('l-2829', 'אווזי תל אביב')])
    expect(second.created).toBe(0)
    expect(second.suppressed).toEqual([{ kind: 'added', key: 'l-2829', why: 'pending' }])
    expect(Object.keys(changes())).toEqual(['2026-11-29_added_l-2829'])
    expect(locks()[openLockId('added', 'l-2829')]).toMatchObject({ changeId: '2026-11-29_added_l-2829', kind: 'added' })
  })
  it('a removal is matched whichever form of the key it carries', async () => {
    await recordBusinessChanges(db(), '2026-11-25', [removed('raayonit:l-7902', 'Torta Loca', 'Oe8')])
    for (const day of ['2026-11-26', '2026-11-27', '2026-11-28']) expect((await recordBusinessChanges(db(), day, [removed('raayonit:l-7902', 'Torta Loca', 'Oe8')])).created).toBe(0)
    expect(Object.keys(changes())).toHaveLength(1)
    expect(openLockId('removed', 'raayonit:l-7902')).toBe(openLockId('removed', 'l-7902'))
  })
  it('a row recorded before the lock existed still blocks a second one (looked up by key, not the newest 1000 rows)', async () => {
    store.seed('businessChanges/2026-01-01_removed_raayonit_l-7902', { supplierId: 'raayonit', kind: 'removed', key: 'raayonit:l-7902', nameHe: 'Torta Loca', status: 'pending', payload: { offerId: 'Oe8' }, detectedAt: Timestamp.fromMillis(1) })
    for (let i = 0; i < 1005; i++) store.seed(`businessChanges/noise-${i}`, { supplierId: 'raayonit', kind: 'updated', key: `raayonit:${i}`, status: 'approved', detectedAt: Timestamp.fromMillis(10 + i) })
    expect((await recordBusinessChanges(db(), '2026-11-30', [removed('raayonit:l-7902', 'Torta Loca', 'Oe8')])).created).toBe(0)
  })
  it('a lock left by a decided row does not block a genuinely new change', async () => {
    store.seed('businessChangesOpen/added_l-5', { changeId: 'old', kind: 'added', key: 'l-5' })
    store.seed('businessChanges/old', { supplierId: 'raayonit', kind: 'added', key: 'l-5', nameHe: 'ב', status: 'approved', payload: null })
    expect((await recordBusinessChanges(db(), '2026-11-30', [added('l-5', 'ב')])).created).toBe(1)
    expect(locks()['added_l-5']).toMatchObject({ changeId: '2026-11-30_added_l-5' })
  })
  it('a business that came back on its own is written as approved history, beside a pending row, and takes no lock', async () => {
    await recordBusinessChanges(db(), '2026-11-28', [added('259', 'ADAM HOTELS')])
    const r = await recordBusinessChanges(db(), '2026-11-29', [{ ...added('259', 'ADAM HOTELS'), autoDecided: true }])
    expect(r.created).toBe(1)
    expect(changes()['2026-11-29_added_259']).toMatchObject({ status: 'approved', decidedBy: 'auto-revive' })
    expect(locks()['added_259']).toMatchObject({ changeId: '2026-11-28_added_259' })
  })
})

describe('a dismissed new business stays dismissed while its content is the same', () => {
  it('an admin dismissal of the same content suppresses it; a real change on Raayonit records it again', async () => {
    await recordBusinessChanges(db(), '2026-11-29', [added('l-2829', 'אווזי')])
    await dismissBusinessChange(db(), '2026-11-29_added_l-2829', 'admin')
    expect(locks()).toEqual({})
    const again = await recordBusinessChanges(db(), '2026-11-30', [added('l-2829', 'אווזי')])
    expect(again.suppressed).toEqual([{ kind: 'added', key: 'l-2829', why: 'dismissed' }])
    // Phone formatting and the renamed form of the name are the same content.
    expect((await recordBusinessChanges(db(), '2026-12-01', [added('l-2829', 'אווזי תל אביב', [branch('אצ"ל 54, תל אביב', '031234567')])])).created).toBe(0)
    // A new branch is new content.
    expect((await recordBusinessChanges(db(), '2026-12-02', [added('l-2829', 'אווזי', [branch('אצ״ל 54, תל אביב'), branch('הרצל 1, חיפה')])])).created).toBe(1)
  })
  it('a row the sync settled by itself never suppresses anything', () => {
    const c = added('l-9', 'קפה')
    const prior = [{ supplierId: 'raayonit', kind: 'added', key: 'l-9', nameHe: 'קפה', status: 'dismissed', resolvedReason: 'already_in_catalog', payload: c.payload }]
    expect(suppressionOf({ kind: 'added', key: 'l-9', nameHe: 'קפה', payload: c.payload }, prior)).toBeNull()
    expect(suppressionOf({ kind: 'added', key: 'l-9', nameHe: 'קפה', payload: c.payload }, [{ ...prior[0]!, resolvedReason: undefined }])).toBe('dismissed')
  })
  it('the fingerprint ignores branch order and differs per business key', () => {
    const p = (bs: ReturnType<typeof branch>[]) => ({ brand: { nameHe: 'ק', branches: bs } })
    expect(changeFingerprint('added', 'l-1', 'ק', p([branch('א 1'), branch('ב 2')]))).toBe(changeFingerprint('added', 'l-1', 'ק', p([branch('ב 2'), branch('א 1')])))
    expect(changeFingerprint('added', 'l-1', 'ק', p([branch('א 1')]))).not.toBe(changeFingerprint('added', 'l-2', 'ק', p([branch('א 1')])))
  })
})

describe('one matching rule for every step', () => {
  const entry = (key: string, nameHe: string): LiveEntry => ({ key, nameHe, nameEn: '', source: 'listing' })
  it("Raayonit's plain \"אווזי\" is the card \"אווזי תל אביב\", never Avazi Haifa", () => {
    expect(sameBusiness({ nameHe: 'אווזי' }, { nameHe: 'אווזי תל אביב' })).toBe(true)
    expect(sameBusiness({ nameHe: 'אווזי' }, { nameHe: 'אווזי חיפה' })).toBe(false)
    expect(brandIdentities('אווזי')).toEqual(brandIdentities('אווזי תל אביב'))
  })
  it('the diff finds the Tel Aviv card by name even under another key, and does not call it new', () => {
    const cards = [card({ id: 'ta', sourceKey: 'raayonit:l-old', brandName: 'אווזי תל אביב' }), card({ id: 'haifa', sourceKey: 'raayonit:l-4475', brandName: 'אווזי חיפה' })]
    const d = diffCatalog([entry('l-2829', 'אווזי'), entry('l-4475', 'אווזי חיפה')], cards)
    expect(d.added).toEqual([])
    expect(d.matched.sort()).toEqual(['haifa', 'ta'])
  })
  it('one business under two keys in one run is one new business', () => {
    const d = diffCatalog([entry('l-10', 'Torta Loca'), entry('l-11', 'TORTA LOCA')], [card({ id: 'x', sourceKey: 'raayonit:l-1', brandName: 'אחר' })])
    expect(d.added.map((e) => e.key)).toEqual(['l-10'])
    expect(d.folded.map((e) => e.key)).toEqual(['l-11'])
  })
  it('the print page matches the same way', () => {
    expect(rowIdentities({ name: 'אווזי', category: null } as never)).toEqual(expect.arrayContaining(brandIdentities('אווזי תל אביב')))
    const { byKey } = classifyPrint({ rows: [{ name: 'אווזי', category: 'restaurants' }], sections: [] } as never, [{ key: 'ta', nameHe: 'אווזי תל אביב' }, { key: 'haifa', nameHe: 'אווזי חיפה' }])
    expect([...byKey.keys()]).toEqual(['ta'])
  })
})

describe('stale rows are closed before the sync records', () => {
  const row = (id: string, data: Record<string, unknown>) => ({ id, data: { supplierId: 'raayonit', status: 'pending', ...data } })
  const at = (ms: number) => Timestamp.fromMillis(ms)
  it('settles each production case with its reason, and keeps the newest of real duplicates', () => {
    const rows = [
      ...['25', '26', '27', '28'].map((d, i) => row(`2026-11-${d}_removed_raayonit_l-7902`, { kind: 'removed', key: 'raayonit:l-7902', nameHe: 'Torta Loca', payload: { offerId: 'Oe8' }, detectedAt: at(i) })),
      row('2026-11-28_added_259', { kind: 'added', key: '259', nameHe: 'ADAM HOTELS', payload: { brand: { nameHe: 'ADAM HOTELS' } }, detectedAt: at(5) }),
      row('2026-11-29_added_259', { kind: 'added', key: '259', nameHe: 'ADAM HOTELS', payload: { brand: { nameHe: 'ADAM HOTELS' } }, detectedAt: at(6) }),
      row('2026-11-30_added_l-2829', { kind: 'added', key: 'l-2829', nameHe: 'אווזי תל אביב', payload: { brand: { nameHe: 'אווזי תל אביב' } }, detectedAt: at(7) }),
      row('r-archived', { kind: 'removed', key: 'raayonit:l-3', nameHe: 'ג', payload: { offerId: 'arch' }, detectedAt: at(8) }),
      row('r-listed', { kind: 'removed', key: 'raayonit:l-4', nameHe: 'ד', payload: { offerId: 'back' }, detectedAt: at(9) }),
      row('new-a', { kind: 'added', key: 'l-50', nameHe: 'חדש', payload: { brand: { nameHe: 'חדש' } }, detectedAt: at(10) }),
      row('new-b', { kind: 'added', key: 'l-50', nameHe: 'חדש', payload: { brand: { nameHe: 'חדש' } }, detectedAt: at(11) }),
      row('keep', { kind: 'removed', key: 'raayonit:l-6', nameHe: 'ו', payload: { offerId: 'live6' }, detectedAt: at(12) }),
    ]
    const cards = [
      card({ id: 'adam', sourceKey: 'raayonit:259', brandName: 'ADAM HOTELS', restored: true }),
      card({ id: 'ta', sourceKey: 'raayonit:l-2829', brandName: 'אווזי תל אביב' }),
      card({ id: 'arch', sourceKey: 'retired:arch', brandName: 'ג', published: false, archivedReason: 'removed_from_raayonit_catalog', archivedSourceKey: 'raayonit:l-3' }),
      card({ id: 'back', sourceKey: 'raayonit:l-4', brandName: 'ד' }),
      card({ id: 'live6', sourceKey: 'raayonit:l-6', brandName: 'ו' }),
    ]
    const plan = Object.fromEntries(planStaleSettle(rows, cards, new Set(['back'])).map((s) => [s.id, s.reason]))
    expect(plan).toEqual({
      '2026-11-25_removed_raayonit_l-7902': 'card_missing', '2026-11-26_removed_raayonit_l-7902': 'card_missing', '2026-11-27_removed_raayonit_l-7902': 'card_missing', '2026-11-28_removed_raayonit_l-7902': 'card_missing',
      '2026-11-28_added_259': 'already_in_catalog', '2026-11-29_added_259': 'already_in_catalog', '2026-11-30_added_l-2829': 'already_in_catalog',
      'r-archived': 'already_archived', 'r-listed': 'listed_again', 'new-a': 'duplicate',
    })
  })
  it('writes the settlement (never a delete of the row) and frees the lock the row held', async () => {
    store.seed('businessChanges/a', { supplierId: 'raayonit', kind: 'removed', key: 'raayonit:l-7902', nameHe: 'Torta Loca', status: 'pending', payload: { offerId: 'gone' } })
    store.seed('businessChangesOpen/removed_l-7902', { changeId: 'a' })
    const plan = planStaleSettle(await readPendingChanges(db()), [])
    expect(await applyStaleSettle(db(), plan)).toEqual(['a'])
    expect(changes().a).toMatchObject({ status: 'dismissed', decidedBy: 'sync', resolvedReason: 'card_missing' })
    expect(locks()).toEqual({})
  })
})

describe('deciding one row decides its duplicates', () => {
  it('approving a removal archives the card once and closes the older nights as duplicates', async () => {
    store.seed('offers/Oe8', { fulfillmentType: 'raayonit_pool', sourceKey: 'raayonit:l-7902', brandName: 'Torta Loca', published: true })
    for (const d of ['25', '26', '27']) store.seed(`businessChanges/2026-11-${d}_removed_raayonit_l-7902`, { supplierId: 'raayonit', kind: 'removed', key: 'raayonit:l-7902', nameHe: 'Torta Loca', status: 'pending', payload: { offerId: 'Oe8', sourceKey: 'raayonit:l-7902' } })
    const r = await approveBusinessChange(db(), '2026-11-27_removed_raayonit_l-7902', 'admin', true)
    expect(r.applied).toBe('archived')
    expect(r.duplicates?.sort()).toEqual(['2026-11-25_removed_raayonit_l-7902', '2026-11-26_removed_raayonit_l-7902'])
    expect(Object.values(changes()).map((c) => c.status)).toEqual(['approved', 'approved', 'approved'])
    expect(changes()['2026-11-25_removed_raayonit_l-7902']).toMatchObject({ resolvedReason: 'duplicate' })
  })
})

describe('the mirror keeps the settle reason and the lock in step', () => {
  it('a settled row arrives as settled (not an admin dismissal) and frees its lock on the peer', async () => {
    store.seed('businessChanges/x', { supplierId: 'raayonit', kind: 'added', key: 'l-2829', nameHe: 'אווזי תל אביב', status: 'pending' })
    store.seed('businessChangesOpen/added_l-2829', { changeId: 'x' })
    const r = await applyMirrorOps(db(), { from: 'prod', mode: 'live', ops: [{ type: 'change.decision', id: 'x', kind: 'added', changeKey: 'l-2829', status: 'dismissed', resolvedReason: 'already_in_catalog', at: 5 }] })
    expect(r).toMatchObject({ applied: 1, errors: [] })
    expect(changes().x).toMatchObject({ status: 'dismissed', decidedBy: 'sync', resolvedReason: 'already_in_catalog' })
    expect(locks()).toEqual({})
  })
  it('a pending row mirrored in takes the free lock', async () => {
    await applyMirrorOps(db(), { from: 'dev', mode: 'live', ops: [{ type: 'change.record', id: 'y', at: 5, data: { supplierId: 'raayonit', kind: 'removed', key: 'raayonit:l-1', nameHe: 'א', status: 'pending', payload: null } }] })
    expect(locks()['removed_l-1']).toMatchObject({ changeId: 'y' })
  })
})

describe('the review table row of a changed business', () => {
  const render = (data: Record<string, unknown>, locale: 'he' | 'en', extra: Record<string, unknown> = {}) => {
    lang.current = locale
    return renderToStaticMarkup(<ChangesTable rows={[{ ...changedRowOf('r1', { supplierId: 'raayonit', kind: 'added', key: '259', nameHe: 'ADAM HOTELS', status: 'pending', ...data }, '2026-11-30T02:00:00.000Z'), ...extra }]} />)
  }
  it('a business coming back is "back on Raayonit", not "not in the catalogue"', () => {
    const back = render({ payload: { reuseOfferId: 'old', known: true } }, 'he')
    expect(back).toContain('חזר לרעיונית')
    expect(back).toContain('היה בקטלוג והוסר')
    expect(back).not.toContain('לא היה בקטלוג')
    expect(render({ payload: { revived: true } }, 'en')).toContain('Was in the catalogue, removed')
    const fresh = render({ payload: { known: false } }, 'he')
    expect(fresh).toContain('עסק חדש')
    expect(fresh).toContain('לא היה בקטלוג')
  })
  it('shows the nights recorded as a left-to-right number and the settle reason', () => {
    const html = render({ payload: {} }, 'he', { nights: 4 })
    expect(html).toMatch(/נרשם בלילות: <bdi dir="ltr"[^>]*>4<\/bdi>/)
    expect(render({ status: 'dismissed', resolvedReason: 'network_member', payload: {} }, 'he')).toContain('רשימת העיר של הרשת')
    expect(render({ status: 'dismissed', resolvedReason: 'duplicate', payload: {} }, 'en')).toContain('Closed as a duplicate')
    expect(render({ payload: {} }, 'en', { nights: 1 })).not.toContain('Nights recorded')
  })
  it('counts the nights per business across both key forms and the closed duplicates', () => {
    const rows = [
      changedRowOf('a', { kind: 'removed', key: 'raayonit:l-7902', status: 'pending', nameHe: 'T' }, '2026-11-28T02:00:00.000Z'),
      changedRowOf('b', { kind: 'removed', key: 'l-7902', status: 'dismissed', resolvedReason: 'duplicate', nameHe: 'T' }, '2026-11-27T02:00:00.000Z'),
      changedRowOf('c', { kind: 'removed', key: 'raayonit:l-7902', status: 'dismissed', resolvedReason: 'card_missing', nameHe: 'T' }, '2026-11-26T02:00:00.000Z'),
    ]
    const keys: Record<string, string> = { a: 'raayonit:l-7902', b: 'l-7902', c: 'raayonit:l-7902' }
    expect(withNights(rows, (id) => keys[id]!).find((r) => r.id === 'a')?.nights).toBe(2)
  })
})
