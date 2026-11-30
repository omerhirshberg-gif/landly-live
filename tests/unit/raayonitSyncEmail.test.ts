import { describe, expect, it } from 'vitest'
import { describeChange, methodLabelHe, parseStructuredChanges, type StructuredChange } from '@/lib/inventory/raayonitChangeLabels'
import { driftChange } from '@/lib/inventory/raayonitBranchDrift'
import { alertContent } from '@/lib/inventory/raayonitSyncAlert'
import type { SyncReport } from '@/lib/inventory/raayonitDailySync'

const ch = (o: Partial<StructuredChange>): StructuredChange => ({ businessId: 'raayonit:1', businessName: 'קפה נעמי', changeType: 'kosher', branch: 'קניון ביאליק, רמת גן', before: 'false', after: 'true', ...o })
const report = (o: Partial<SyncReport> = {}): SyncReport => ({ date: '2026-11-30', status: 'ok', dry: false, startedAt: '', finishedAt: '', counts: { rows: 0, liveBrands: 0, existing: 0, added: 0, addedKnown: 0, pendingReview: 0, reactivated: 0, archived: 0, unchanged: 0 }, added: [], reactivated: [], archived: [], ...o })
const full = report({
  added: [{ key: 'a', nameHe: 'ארומה', nameEn: 'Aroma', kind: 'known', category: 'Restaurants and Cafes', branchCount: 3 }, { key: 'b', nameHe: 'חדש <b>', nameEn: 'X & Y', kind: 'unknown', category: 'Odd', branchCount: 1 }],
  archived: [{ id: 'c1', nameHe: 'טורטה לוקה' }],
  updated: [
    { key: 'raayonit:1', nameHe: 'קפה נעמי', summary: 'x', details: [], changes: [ch({}), ch({ changeType: 'branch_removed', branch: 'אצ״ל 54, תל אביב', before: '', after: '' }), ch({ changeType: 'phone', branch: 'הרצל 1, חיפה', before: '03-1111111', after: '' })] },
    { key: 'raayonit:2', nameHe: 'Burger Ranch בורגר', summary: 'redemption method', details: [], changes: [ch({ businessId: 'raayonit:2', changeType: 'redemption_method', branch: '', before: 'listing', after: 'listing+online+phone' })] },
  ],
  drift: { brands: [], partialClosures: [{ key: 'k', nameHe: 'פיצה האט', closed: ['פיצה האט תל אביב - האתר לא מכבד תווים'], liveBranches: 12 }], fullSuspensions: [], counts: { brandsCompared: 0, brandsDrifted: 0, added: 0, missing: 0, changed: 0, partialClosures: 1, fullSuspensions: 0 } },
})

describe('Hebrew labels', () => {
  it('describes each change type as before / after in plain Hebrew', () => {
    expect(describeChange(ch({}))).toMatchObject({ fieldLabel: 'כשרות', branchLabel: 'סניף קניון ביאליק, רמת גן', beforeValue: 'לא כשר', afterValue: 'כשר' })
    expect(describeChange(ch({ changeType: 'branch_removed' }))).toMatchObject({ fieldLabel: 'הסרת סניף', beforeValue: 'קיים ברשימת הסניפים', afterValue: 'הוסר מרשימת הסניפים' })
    expect(describeChange(ch({ changeType: 'branch_added' }))).toMatchObject({ fieldLabel: 'הוספת סניף', afterValue: 'נוסף לרשימת הסניפים' })
    expect(describeChange(ch({ changeType: 'phone', before: '', after: '03-1' }))).toMatchObject({ beforeValue: 'ללא מספר', afterValue: '03-1', beforeLtr: false, afterLtr: true })
    expect(describeChange(ch({ changeType: 'redemption_method', branch: '', before: 'listing', after: 'listing+online+phone' }))).toMatchObject({ branchLabel: '', beforeValue: 'רשימת עסקים', afterValue: 'רשימת עסקים, אתר, טלפון' })
    expect(methodLabelHe('network')).toBe('עמוד רשת')
  })
  it('keeps only well-formed stored records', () => {
    expect(parseStructuredChanges([ch({}), { changeType: 'nope' }, null, 'x'])).toHaveLength(1)
    expect(parseStructuredChanges(undefined)).toEqual([])
  })
  it('driftChange yields the structured records next to the English details', () => {
    const d = driftChange({ key: '9', nameHe: 'מסעדה', cardBranches: 1, liveBranches: 1, added: [], missing: [], changed: [{ address: 'א, חיפה', field: 'kosher', before: 'false', after: 'true' }] })
    expect(d.changes).toEqual([{ businessId: 'raayonit:9', businessName: 'מסעדה', changeType: 'kosher', branch: 'א, חיפה', before: 'false', after: 'true' }])
  })
})

describe('the nightly email', () => {
  const { subject, text, html } = alertContent(full)
  it('is a Hebrew RTL document with the four sections and the four-column updated table', () => {
    expect(html).toContain('<html lang="he" dir="rtl">')
    for (const h of ['עסקים שנוספו', 'עסקים שירדו מהקטלוג', 'עסקים שעודכנו', 'סניפים סגורים זמנית']) expect(html).toContain(h)
    const updated = html.slice(html.indexOf('עסקים שעודכנו'), html.indexOf('סניפים סגורים זמנית'))
    for (const th of ['שם העסק', 'מה שונה', 'לפני', 'אחרי']) expect(updated).toContain(`>${th}</th>`)
    expect(updated).toContain('rowspan="3"')
    expect(updated).toContain('כשרות — סניף <bdi dir="auto">קניון ביאליק, רמת גן</bdi>')
    expect(updated).toContain('>לא כשר<')
    expect(updated).toContain('הסרת סניף — סניף <bdi dir="auto">אצ״ל 54, תל אביב</bdi>')
    expect(updated).toContain('<bdi dir="ltr" style="white-space:nowrap;">03-1111111</bdi>')
    expect(updated).toContain('רשימת עסקים, אתר, טלפון')
    expect(html).toContain('הוסר מקטלוג רעיונית, ממתין לאישור ארכוב')
    expect(html).toContain('ממתין לאישור פרסום')
    expect(html).toContain('דורש בדיקה')
  })
  it('isolates names, English tokens, dates and counts, and escapes everything', () => {
    expect(html).toContain('<bdi dir="auto">ארומה</bdi>')
    expect(html).toContain('<bdi dir="ltr">Aroma</bdi>')
    expect(html).toContain('<bdi dir="ltr">2026-11-30</bdi>')
    expect(html).toContain('<bdi dir="ltr">12</bdi>')
    expect(html).toContain('חדש &lt;b&gt;')
    expect(html).toContain('X &amp; Y')
    expect(html).not.toContain('<b>')
  })
  it('has no emoji, arrows or English change codes in the visible output', () => {
    for (const out of [html, text, subject]) {
      expect(out).not.toMatch(/\p{Extended_Pictographic}/u)
      expect(out).not.toContain('->')
      expect(out).not.toMatch(/\bfalse\b|\btrue\b|branch added|branches \+/)
    }
  })
  it('builds a Hebrew subject and a Hebrew plain-text part', () => {
    expect(subject).toBe('סנכרון רעיונית: 5 שינויים בעסקים (2 נוספו, 1 ירדו, 2 עודכנו)')
    expect(text).toContain('קפה נעמי — כשרות — סניף קניון ביאליק, רמת גן: לא כשר ← כשר')
    expect(text.startsWith('‏')).toBe(true)
  })
  it('uses a table-only layout that stays inside a phone width', () => {
    expect(html).toContain('max-width:720px')
    expect(html).toContain('table-layout:fixed')
    expect(html).not.toMatch(/<(ul|li|div)\b/)
  })
  it('says why a stopped run stopped, with the English reason isolated', () => {
    const c = alertContent(report({ status: 'aborted_guard', abortReason: '40 brands would be archived (limit 15)' }))
    expect(c.subject).toBe('סנכרון רעיונית נעצר: 40 brands would be archived (limit 15)')
    expect(c.html).toContain('<bdi dir="ltr">40 brands would be archived (limit 15)</bdi>')
  })
  it('falls back to a single row for an update recorded before structured records existed', () => {
    const c = alertContent(report({ updated: [{ key: 'k', nameHe: 'ישן', summary: 'phones 1', details: [] }] }))
    expect(c.html).toContain('עדכון בפרטי העסק')
  })
})
