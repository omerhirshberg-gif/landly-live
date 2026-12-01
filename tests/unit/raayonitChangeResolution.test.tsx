import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryFirestore } from '../helpers/memoryFirestore'
import ChangesTable from '@/components/admin/inventory/ChangesTable'
import { InlineError } from '@/components/admin/inventory/changeLines'
import { approveBusinessChange, dismissBusinessChange, reviewBusinessChanges, undoReviewedChanges } from '@/lib/inventory/ledger/businessChangeApproval'
import { normalizeBrandName, resolveChangeCard } from '@/lib/inventory/raayonitCardLookup'
import { changedRowOf, rowErrorKey } from '@/lib/inventory/raayonitChangedList'
import { branchDiffOf } from '@/lib/inventory/raayonitSafeApply'
import { translate } from '@/lib/admin/translations'
import { en } from '@/lib/admin/translations/en'
import { he } from '@/lib/admin/translations/he'

// A businessChanges row recorded or mirrored on the other environment carries THAT environment's offer id ("5 NOT_FOUND: No document to update").
// The approval finds this project's card by id, then canonical key, then a unique brand name, and settles the row cleanly when there is none.

vi.mock('server-only', () => ({}))
vi.mock('@/lib/admin/translations', async (orig) => {
  const real = await orig<typeof import('@/lib/admin/translations')>()
  return { ...real, useAdminT: () => ({ t: (k: string, v?: Record<string, unknown>) => real.translate('he', k as never, v as never), tn: () => '', locale: 'he', dir: 'rtl' }) }
})

let store: MemoryFirestore
const db = () => store.db as never
const CHANGES = 'businessChanges'
const card = (id: string, data: Record<string, unknown>) => store.seed(`offers/${id}`, { fulfillmentType: 'raayonit_pool', published: true, ...data })
const change = (id: string, data: Record<string, unknown>) => store.seed(`${CHANGES}/${id}`, { supplierId: 'raayonit', status: 'pending', ...data })
const BRANCHES = [
  { name: 'סניף הרצל', address: 'הרצל 1, תל אביב', city: 'תל אביב' },
  { name: 'סניף דיזנגוף', address: 'דיזנגוף 5, תל אביב', city: 'תל אביב' },
  { name: 'סניף חיפה', address: 'הנמל 3, חיפה', city: 'חיפה' },
]

beforeEach(() => { store = new MemoryFirestore() })

describe('resolveChangeCard', () => {
  it('finds the card by the canonical sourceKey when the offerId is from the other environment', async () => {
    card('prodCard', { sourceKey: 'raayonit:l-42', brandName: 'קפה נעמי' })
    const found = await resolveChangeCard(db(), { key: 'raayonit:l-42', payload: { offerId: 'Om8PSH0M1E196vkw2vIi' } })
    expect(found).toMatchObject({ id: 'prodCard', by: 'sourceKey' })
  })
  it('finds an archived card by the key it was archived from', async () => {
    card('old', { sourceKey: 'retired:old', archivedSourceKey: 'raayonit:l-7', published: false })
    expect(await resolveChangeCard(db(), { key: 'l-7', payload: { offerId: 'devId' } })).toMatchObject({ id: 'old', by: 'sourceKey' })
  })
  it('falls back to the brand name only when exactly one Raayonit card has it', async () => {
    card('a', { sourceKey: 'raayonit:l-1', brandName: 'קפה ״נעמי״' })
    expect(await resolveChangeCard(db(), { key: 'raayonit:l-999', nameHe: 'קפה נעמי', payload: { offerId: 'x' } })).toMatchObject({ id: 'a', by: 'name' })
    card('b', { sourceKey: 'raayonit:l-2', brandName: 'קפה נעמי' })
    expect(await resolveChangeCard(db(), { key: 'raayonit:l-999', nameHe: 'קפה נעמי', payload: { offerId: 'x' } })).toBeNull()
  })
  it('never matches a card that is not a Raayonit card', async () => {
    store.seed('offers/direct', { fulfillmentType: 'direct', sourceKey: 'raayonit:l-5', brandName: 'קפה' })
    expect(await resolveChangeCard(db(), { key: 'raayonit:l-5', nameHe: 'קפה', payload: { offerId: 'direct' } })).toBeNull()
  })
  it('normalises names: quotes, case, punctuation and spacing do not count', () => {
    expect(normalizeBrandName(' AM:PM  Hotels ')).toBe(normalizeBrandName('am pm hotels'))
    expect(normalizeBrandName('צ׳יפס')).toBe(normalizeBrandName("צ'יפס"))
  })
})

describe('approveBusinessChange across environments', () => {
  it('archives the card found by key and points the row at this project\'s id', async () => {
    card('prodCard', { sourceKey: 'raayonit:l-42', brandName: 'עסק' })
    change('c1', { kind: 'removed', key: 'raayonit:l-42', payload: { offerId: 'Om8PSH0M1E196vkw2vIi', sourceKey: 'raayonit:l-42' } })
    expect(await approveBusinessChange(db(), 'c1', 'admin', true)).toEqual({ applied: 'archived' })
    expect(store.read('offers/prodCard')).toMatchObject({ published: false, sourceKey: 'retired:prodCard', archivedSourceKey: 'raayonit:l-42' })
    expect(store.read(`${CHANGES}/c1`)).toMatchObject({ status: 'approved', payload: { offerId: 'prodCard' } })
    expect(store.read('offers/Om8PSH0M1E196vkw2vIi')).toBeUndefined()
  })
  it('settles a removal whose card is gone without a NOT_FOUND error and without creating a card', async () => {
    change('c2', { kind: 'removed', key: 'raayonit:l-77', nameHe: 'נעלם', payload: { offerId: 'Om8PSH0M1E196vkw2vIi', sourceKey: 'raayonit:l-77' } })
    expect(await approveBusinessChange(db(), 'c2', 'admin', true)).toEqual({ applied: 'card_missing' })
    expect(store.read(`${CHANGES}/c2`)).toMatchObject({ status: 'approved', resolvedReason: 'card_missing' })
    expect(store.list('offers')).toEqual({})
  })
  it('removes the branches on the card found by key', async () => {
    card('prodCard', { sourceKey: 'raayonit:l-42', branches: BRANCHES })
    change('c3', { kind: 'branches_removed', key: 'raayonit:l-42', payload: { offerId: 'devId', addresses: ['הנמל 3, חיפה'] } })
    expect(await approveBusinessChange(db(), 'c3', 'admin', true)).toEqual({ applied: 'branches_removed' })
    expect((store.read('offers/prodCard')!.branches as unknown[]).length).toBe(2)
  })
  it('a branch removal with no card is settled, not a 500', async () => {
    change('c4', { kind: 'branches_removed', key: 'raayonit:l-1', payload: { offerId: 'devId', addresses: ['x'] } })
    expect(await approveBusinessChange(db(), 'c4', 'admin', true)).toEqual({ applied: 'card_missing' })
  })
  it('dismissing with no card closes the row and writes no offer', async () => {
    change('c5', { kind: 'branches_removed', key: 'raayonit:l-1', payload: { offerId: 'devId', addresses: ['x'] } })
    await dismissBusinessChange(db(), 'c5', 'admin')
    expect(store.read(`${CHANGES}/c5`)).toMatchObject({ status: 'dismissed', resolvedReason: 'card_missing' })
    expect(store.list('offers')).toEqual({})
  })
})

describe('review and undo never create stub offers', () => {
  it('skips a missing card instead of merge-writing offers/{foreign id}', async () => {
    change('u1', { kind: 'updated', key: 'raayonit:l-404', contentHash: 'h1', payload: { offerId: 'foreignId' } })
    expect(await reviewBusinessChanges(db(), ['u1'], 'admin')).toEqual(['u1'])
    expect(store.list('offers')).toEqual({})
    expect(await undoReviewedChanges(db(), ['u1'], 'admin')).toBe(1)
    expect(store.list('offers')).toEqual({})
    expect(store.read(`${CHANGES}/u1`)).toMatchObject({ status: 'pending' })
  })
})

describe('branch diff', () => {
  it('splits the card branches into the ones that leave and the ones that stay', () => {
    const diff = branchDiffOf(BRANCHES, ['הנמל 3, חיפה'])
    expect(diff.current).toBe(3)
    expect(diff.removed).toHaveLength(1)
    expect(diff.remaining).toHaveLength(2)
    expect(diff.removed[0]).toContain('הנמל 3')
  })
  it('still lists an address Raayonit dropped that the card no longer has', () => {
    expect(branchDiffOf(BRANCHES, ['רחוב שאינו קיים 9']).removed).toEqual(['רחוב שאינו קיים 9'])
  })
})

const t = (locale: 'he' | 'en') => ((key: string, vars?: Record<string, string | number>) => translate(locale, key as never, vars)) as never
const branchRow = () => ({ ...changedRowOf('b1', { kind: 'branches_removed', key: 'raayonit:l-42', nameHe: 'AMPM HOTELS', after: 'branches -1', status: 'pending', payload: { addresses: ['הנמל 3, חיפה'] } }, '2026-11-30T02:00:00Z'), branchDiff: branchDiffOf(BRANCHES, ['הנמל 3, חיפה']) })

describe('a branch removal in the review table', () => {
  const actions = { busy: false, onApprove: () => {}, onIgnore: () => {}, onDismissError: () => {} }
  it('offers the one Approve with a quiet Ignore, never the old two-button labels', () => {
    const html = renderToStaticMarkup(<ChangesTable rows={[branchRow()]} actions={actions} />)
    expect(html).toContain('data-testid="approve"')
    expect(html).toContain('data-testid="ignore"')
    expect(html).toContain('אשר')
    expect(html).toContain('התעלם')
    for (const old of ['עדכן סניפים באתר', 'השאר סניפים קיימים', 'הוסף כטיוטה', 'השאר מחוץ לאתר']) expect(html).not.toContain(old)
  })
  it('shows a failed action on its own row, below the buttons, with Retry and Dismiss', () => {
    const error = { text: translate('he', 'rc.rv.err.generic'), retry: () => {} }
    const html = renderToStaticMarkup(<ChangesTable rows={[branchRow()]} actions={actions} errors={{ b1: error }} />)
    expect(html.indexOf('data-testid="row-error"')).toBeGreaterThan(html.indexOf('data-testid="approve"'))
    expect(html).toContain('role="alert"')
    expect(html).toContain('נסה שוב')
    expect(renderToStaticMarkup(<InlineError error={error} t={t('en')} onDismiss={() => {}} busy={false} />)).toContain('aria-label="Dismiss the error"')
  })
  it('maps an HTTP failure to plain words, never the raw Firestore text', () => {
    expect(rowErrorKey(500, '5 NOT_FOUND: No document to update')).toBe('rc.rv.err.generic')
    expect(rowErrorKey(409, 'Raayonit display is switched off, so changes cannot go live.')).toBe('rc.rv.err.displayOff')
    expect(rowErrorKey(409, 'This change was already decided.')).toBe('rc.rv.err.decided')
    expect(rowErrorKey(404)).toBe('rc.rv.err.notFound')
    expect(rowErrorKey(null)).toBe('rc.rv.err.network')
  })
})

describe('translations', () => {
  it('has every new key in both languages, with the same placeholders', () => {
    const keys = Object.keys(en).filter((k) => /^rc\.(bd|wf\.hint|rv\.err|chg\.settled)\.|^rc\.rv\.(retry|dismissError|cardMissing|linkedFailed\.one|linkedFailed\.other)$/.test(k))
    expect(keys.length).toBeGreaterThanOrEqual(17)
    // The old two-button card's labels are gone from both languages.
    for (const gone of ['rc.rv.stage', 'rc.rv.ignore', 'rc.rv.publish', 'rc.rv.markReviewed', 'rc.rv.removeBranches', 'rc.rv.keepBranches']) {
      expect(gone in en, gone).toBe(false)
      expect(gone in he, gone).toBe(false)
    }
    for (const key of keys) {
      const he_ = (he as Record<string, string>)[key]
      expect(he_, key).toBeTruthy()
      const ph = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
      expect(ph(he_!), key).toEqual(ph((en as Record<string, string>)[key]!))
    }
  })
  it('uses the agreed tab names', () => {
    expect([he['rc.wf.review'], he['rc.tab.changed'], he['rc.wf.new'], he['rc.tab.pending']]).toEqual(['שינויים לאישור', 'שינויים לאישור', 'עסקים חדשים לאישור', 'עסקים חדשים לאישור'])
    expect([en['rc.wf.review'], en['rc.wf.new']]).toEqual(['Changes for review', 'New businesses'])
  })
})
