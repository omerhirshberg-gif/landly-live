import { renderToStaticMarkup } from 'react-dom/server'
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import ChangesTable from '@/components/admin/inventory/ChangesTable'
import { describeChange, legacyChanges, summaryCount } from '@/lib/inventory/raayonitChangeLabels'
import { changedRowOf, type ChangedRow } from '@/lib/inventory/raayonitChangedList'

const lang = vi.hoisted(() => ({ current: 'he' as 'he' | 'en' }))
vi.mock('@/lib/admin/translations', async (orig) => {
  const real = await orig<typeof import('@/lib/admin/translations')>()
  return { ...real, useAdminT: () => ({ t: (k: string, v?: Record<string, unknown>) => real.translate(lang.current, k as never, v as never), tn: () => '', locale: lang.current, dir: lang.current === 'he' ? 'rtl' : 'ltr' }) }
})
const render = (rows: ChangedRow[], locale: 'he' | 'en') => { lang.current = locale; return renderToStaticMarkup(<ChangesTable rows={rows} />) }
const at = '2026-11-30T02:01:00Z'
const legacyRow = (details: string[], summary = 'branches +1, branches -1, phones 1, kosher 1') => changedRowOf('l1', { kind: 'updated', key: 'raayonit:1', nameHe: 'קפה נעמי', nameEn: 'Cafe Naomi', after: summary, payload: { details }, status: 'pending' }, at)

describe('legacyChanges', () => {
  const rows = legacyChanges({ key: 'raayonit:1', nameHe: 'קפה נעמי', details: [
    'branch added: הרצל 1, תל אביב (03-1234567)', 'branch added: דיזנגוף 5, תל אביב', 'branch no longer listed: אצ״ל 54, תל אביב',
    'phone, הרצל 1, תל אביב: 03-1111111 -> 03-2222222', 'phone, בן יהודה 3: 03-1111111 -> -', 'kosher, קניון ביאליק, רמת גן: false -> true', 'redemption: listing -> listing+online', 'something unexpected',
  ] })
  it('reads each template back into a structured change', () => {
    expect(rows.map((r) => r.changeType)).toEqual(['branch_added', 'branch_added', 'branch_removed', 'phone', 'phone', 'kosher', 'redemption_method', 'other'])
    expect(rows[0]).toMatchObject({ branch: 'הרצל 1, תל אביב', after: '03-1234567' })
    expect(rows[1]).toMatchObject({ branch: 'דיזנגוף 5, תל אביב', after: '' })
    expect(rows[3]).toMatchObject({ branch: 'הרצל 1, תל אביב', before: '03-1111111', after: '03-2222222' })
    expect(rows[4]).toMatchObject({ before: '03-1111111', after: '' })
    expect(rows[5]).toMatchObject({ branch: 'קניון ביאליק, רמת גן', before: 'false', after: 'true' })
    expect(rows[6]).toMatchObject({ before: 'listing', after: 'listing+online' })
  })
  it('never leaks an unmatched line: it becomes a generic change', () => {
    expect(describeChange(rows[7]!, 'he')).toMatchObject({ fieldLabel: 'עדכון בפרטי העסק', beforeValue: '-', afterValue: '-' })
  })
  it('counts what a capped legacy list leaves out', () => {
    expect(summaryCount('branches +1, branches -2, phones 3, kosher 1')).toBe(7)
    const row = legacyRow(['kosher, א: false -> true'], 'kosher 1, phones 4')
    expect(row.changes).toHaveLength(1)
    expect(row.omitted).toBe(4)
  })
  it('a row with structured records ignores the legacy lines', () => {
    const r = changedRowOf('s', { kind: 'updated', nameHe: 'x', after: 'phones 1', payload: { details: ['phone, א: 1 -> 2'], changes: [{ businessId: 'k', businessName: 'x', changeType: 'phone', branch: 'ב', before: '5', after: '6' }] } }, at)
    expect(r.changes).toEqual([{ businessId: 'k', businessName: 'x', changeType: 'phone', branch: 'ב', before: '5', after: '6' }])
    expect(r.omitted).toBe(0)
  })
  it('a redemption-method row is read from its before / after', () => {
    const r = changedRowOf('m', { kind: 'method_changed', key: 'k1', nameHe: 'x', before: 'listing', after: 'listing+phone' }, at)
    expect(r.changes).toMatchObject([{ changeType: 'redemption_method', before: 'listing', after: 'listing+phone' }])
  })
})

describe('describeChange in English', () => {
  it('labels the same records for the English admin', () => {
    expect(describeChange({ businessId: 'k', businessName: 'x', changeType: 'kosher', branch: 'Herzl 1', before: 'false', after: 'true' }, 'en')).toMatchObject({ fieldLabel: 'Kosher status', branchLabel: 'Branch Herzl 1', beforeValue: 'Not kosher', afterValue: 'Kosher' })
    expect(describeChange({ businessId: 'k', businessName: 'x', changeType: 'redemption_method', branch: '', before: 'listing', after: 'listing+online+phone' }, 'en')).toMatchObject({ beforeValue: 'Business list', afterValue: 'Business list, Website, Phone' })
  })
})

describe('the review table (ChangesTable)', () => {
  const structured = changedRowOf('s1', { kind: 'updated', key: 'raayonit:1', nameHe: 'קפה נעמי', nameEn: 'Cafe Naomi', after: 'x', status: 'approved', source: 'nightly', payload: { changes: [
    { businessId: 'raayonit:1', businessName: 'קפה נעמי', changeType: 'kosher', branch: 'קניון ביאליק, רמת גן', before: 'false', after: 'true' },
    { businessId: 'raayonit:1', businessName: 'קפה נעמי', changeType: 'phone', branch: 'הרצל 1, תל אביב', before: '03-1111111', after: '' },
  ] } }, at)
  const html = render([structured], 'he')
  it('renders a Hebrew Before / After table with the sync time, one row per changed branch', () => {
    for (const h of ['עסק', 'מה שונה (סניף / שדה)', 'לפני', 'אחרי', 'מועד סנכרון']) expect(html).toContain(`>${h}</th>`)
    expect(html).toContain('כשרות')
    expect(html).toContain('<bdi dir="auto">קניון ביאליק, רמת גן</bdi>')
    expect(html).toContain('לא כשר')
    expect(html).toContain('ללא מספר')
    expect(html).toContain('<bdi dir="ltr" class="whitespace-nowrap tabular-nums">03-1111111</bdi>')
    expect(html).toContain('סנכרון לילי')
    expect(html).toContain('rowSpan="2"')
    expect(html).toContain('אושר')
  })
  it('stacks below 640px without a sideways scroll', () => {
    expect(html).toContain('hidden w-full table-fixed')
    expect(html).toContain('sm:table')
    expect(html).toContain('space-y-2.5 sm:hidden')
    expect(html).not.toContain('overflow-x')
  })
  it('never shows a raw English change string, an arrow or an emoji', () => {
    const legacy = render([legacyRow(['kosher, קניון ביאליק, רמת גן: false -> true', 'whatever'])], 'he')
    for (const markup of [html, legacy]) {
      const out = markup.replace(/<[^>]*>/g, ' ')
      expect(out).not.toContain('->')
      expect(out).not.toMatch(/\bfalse\b|\btrue\b|branch added/)
      expect(out).not.toMatch(/\p{Extended_Pictographic}/u)
    }
    expect(legacy).toContain('כשר')
  })
  it('added and removed rows show the status change', () => {
    const added = render([changedRowOf('a', { kind: 'added', nameHe: 'חדש', payload: { known: true } }, at)], 'he')
    expect(added).toContain('לא היה בקטלוג')
    expect(added).toContain('יפורסם באתר')
    const removed = render([changedRowOf('r', { kind: 'removed', nameHe: 'ירד' }, at)], 'he')
    expect(removed).toContain('פעיל באתר')
    expect(removed).toContain('יועבר לארכיון')
  })
  it('renders in the English admin locale', () => {
    const en = render([structured], 'en')
    for (const h of ['Business', 'What changed (branch / field)', 'Before', 'After', 'Synced at']) expect(en).toContain(`>${h}</th>`)
    expect(en).toContain('Kosher status')
    expect(en).toContain('Branch <bdi dir="auto">קניון ביאליק, רמת גן</bdi>')
    expect(en).toContain('Cafe Naomi')
  })
  it('is what the review tab renders; the old two-button card is gone', () => {
    const panel = readFileSync('components/admin/inventory/RaayonitCardsPanel.tsx', 'utf8')
    expect(panel).toContain('<ChangesTable rows={rows}')
    expect(panel).not.toContain('r.details.map')
    expect(existsSync('components/admin/inventory/ChangedCard.tsx')).toBe(false)
  })
})
