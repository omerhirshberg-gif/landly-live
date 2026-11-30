import { escapeHtml, FONT_STACK } from '@/lib/email/brandedEmail'
import { categoryHe, describeChange, whatChangedHe, type DescribedChange } from './raayonitChangeLabels'
import type { SyncReport } from './raayonitDailySync'

// The nightly Raayonit sync email as a Hebrew right-to-left report: one table per kind of change, with the Before / After values in plain
// Hebrew. Pure (no I/O): raayonitSyncAlert.ts sends it and the tests read it. Layout is tables and inline styles only (Gmail, Apple Mail and
// Outlook ignore most else). Hebrew names and street addresses sit in <bdi dir="auto"> so "הרצל 1" keeps its Hebrew order; phone numbers,
// dates, counts and English tokens sit in <bdi dir="ltr"> so they never flip. No emoji, no arrows, no decorative badges.

export const REVIEW_HINT_HE = 'לבדיקה ואישור: ניהול > מלאי > כרטיסי רעיונית > עסקים שהשתנו.'
const RLM = '‏'

export interface PartialClosureRow { nameHe: string; closed: string[]; liveBranches: number }
export interface AddedRow { nameHe: string; nameEn?: string; category?: string; branchCount?: number; known: boolean }
export interface UpdatedBusiness { key: string; nameHe: string; changes: DescribedChange[]; fallback: string }

export interface EmailModel {
  date: string
  stopped: boolean
  head: string
  /** The English reason a stopped run gives, shown isolated inside the Hebrew sentence. */
  headReason: string
  added: AddedRow[]
  removed: { nameHe: string }[]
  updated: UpdatedBusiness[]
  closures: PartialClosureRow[]
}

const UPDATED_FALLBACK_HE = 'עדכון בפרטי העסק'

/** The report as the rows each table shows. Pure. */
export function emailModel(r: SyncReport): EmailModel {
  const stopped = r.status === 'aborted_guard' || r.status === 'error'
  return {
    date: r.date,
    stopped,
    head: stopped ? `הסנכרון של רעיונית לא יישם דבר (${r.status}): ${r.abortReason ?? 'unknown reason'}.` : '',
    headReason: r.abortReason ?? 'unknown reason',
    added: [...r.added.map((a) => ({ nameHe: a.nameHe, nameEn: a.nameEn, category: a.category, branchCount: a.branchCount, known: a.kind === 'known' })), ...r.reactivated.map((a) => ({ nameHe: a.nameHe, category: a.category, branchCount: a.branchCount, known: a.kind === 'known' }))],
    removed: r.archived.map((a) => ({ nameHe: a.nameHe })),
    updated: (r.updated ?? []).map((u) => ({ key: u.key, nameHe: u.nameHe, changes: (u.changes ?? []).map((c) => describeChange(c)), fallback: UPDATED_FALLBACK_HE })),
    closures: (r.drift?.partialClosures ?? []).map((c) => ({ nameHe: c.nameHe, closed: c.closed, liveBranches: c.liveBranches })),
  }
}

const statusHe = (known: boolean) => (known ? 'ממתין לאישור פרסום' : 'דורש בדיקה')
const branchesHe = (n: number) => (n === 1 ? 'סניף אחד' : `${n} סניפים`)
const categoryLine = (a: AddedRow) => [a.category ? categoryHe(a.category) : '', typeof a.branchCount === 'number' ? branchesHe(a.branchCount) : ''].filter(Boolean).join(' / ') || '-'

export function subjectFor(r: SyncReport, m: EmailModel): string {
  if (m.stopped) return `סנכרון רעיונית נעצר: ${r.abortReason ?? r.status}`
  const total = m.added.length + m.removed.length + m.updated.length
  const parts = [m.added.length ? `${m.added.length} נוספו` : '', m.removed.length ? `${m.removed.length} ירדו` : '', m.updated.length ? `${m.updated.length} עודכנו` : ''].filter(Boolean)
  return `סנכרון רעיונית: ${total === 1 ? 'שינוי אחד בעסקים' : `${total} שינויים בעסקים`} (${parts.join(', ')})`
}

export function textFor(m: EmailModel): string {
  const line = (s: string) => `${RLM}${s}`
  const out: string[] = [line(`סנכרון רעיונית יומי ${m.date}`)]
  if (m.head) out.push(line(m.head))
  if (m.added.length) out.push([line(`עסקים שנוספו (${m.added.length})`), ...m.added.map((a) => line(`${a.nameHe} — ${categoryLine(a)} — ${statusHe(a.known)}`))].join('\n'))
  if (m.removed.length) out.push([line(`עסקים שירדו ממתינים לארכוב (${m.removed.length})`), ...m.removed.map((a) => line(`${a.nameHe} — פעיל באתר ← הוסר מקטלוג רעיונית, ממתין לאישור ארכוב`))].join('\n'))
  if (m.updated.length) {
    out.push([line(`עסקים שעודכנו (${m.updated.length})`), ...m.updated.flatMap((u) => (u.changes.length ? u.changes.map((c) => line(`${u.nameHe} — ${whatChangedHe(c)}: ${c.beforeValue} ← ${c.afterValue}`)) : [line(`${u.nameHe} — ${u.fallback}`)]))].join('\n'))
  }
  if (m.closures.length) out.push([line(`סניפים סגורים זמנית (${m.closures.length})`), ...m.closures.map((c) => line(`${c.nameHe} — ${c.closed.length} סגורים, ${c.liveBranches} פעילים`))].join('\n'))
  out.push(line(REVIEW_HINT_HE))
  return out.join('\n\n')
}

// --- HTML ---------------------------------------------------------------------------------------------------------------------------------
const auto = (s: string) => `<bdi dir="auto">${escapeHtml(s)}</bdi>`
const ltr = (s: string) => `<bdi dir="ltr">${escapeHtml(s)}</bdi>`
const TH = `padding:9px 10px;background-color:#F1F5F9;border-bottom:1px solid #CBD5E1;text-align:right;font-size:12px;line-height:16px;font-weight:700;color:#475569;`
const TD = `padding:10px;border-top:1px solid #E2E8F0;text-align:right;vertical-align:top;font-size:13px;line-height:20px;color:#0F172A;word-break:break-word;overflow-wrap:anywhere;`
const MUTED = 'color:#64748B;'

function table(cols: { label: string; width: string }[], rows: string): string {
  return `<table role="presentation" dir="rtl" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;table-layout:fixed;border-collapse:collapse;border:1px solid #E2E8F0;"><tr>${cols.map((c) => `<th align="right" width="${c.width}" style="${TH}width:${c.width};">${escapeHtml(c.label)}</th>`).join('')}</tr>${rows}</table>`
}
const section = (title: string, count: number, body: string) => `<h2 style="margin:28px 0 10px 0;font-size:16px;line-height:24px;font-weight:700;color:#0F172A;text-align:right;">${escapeHtml(title)} (${ltr(String(count))})</h2>${body}`
const nameCell = (nameHe: string, nameEn?: string, rowspan = 1, bordered = true) =>
  `<td${rowspan > 1 ? ` rowspan="${rowspan}"` : ''} dir="rtl" align="right" style="${TD}font-weight:700;${bordered ? '' : 'border-top:0;'}">${auto(nameHe)}${nameEn ? `<br><span style="font-weight:400;${MUTED}">${ltr(nameEn)}</span>` : ''}</td>`
const cell = (inner: string, extra = '', bordered = true) => `<td dir="rtl" align="right" style="${TD}${bordered ? '' : 'border-top:0;'}${extra}">${inner}</td>`

// A phone number never breaks across lines ("03-" / "1111111").
const valueHtml = (v: string, isLtr: boolean) => (isLtr ? `<bdi dir="ltr" style="white-space:nowrap;">${escapeHtml(v)}</bdi>` : escapeHtml(v))
const whatHtml = (c: DescribedChange) => `${escapeHtml(c.fieldLabel)}${c.branchLabel ? ` — סניף ${auto(c.branchAddress)}` : ''}`

function updatedRows(list: UpdatedBusiness[]): string {
  return list.map((u) => {
    const rows = u.changes.length ? u.changes : null
    if (!rows) return `<tr>${nameCell(u.nameHe)}${cell(escapeHtml(u.fallback))}${cell('-')}${cell('-')}</tr>`
    // One business, several changes: the name cell spans them, so the four columns stay and each business reads as one block.
    return rows.map((c, i) => `<tr>${i === 0 ? nameCell(u.nameHe, undefined, rows.length) : ''}${cell(whatHtml(c), '', i === 0)}${cell(valueHtml(c.beforeValue, c.beforeLtr), '', i === 0)}${cell(valueHtml(c.afterValue, c.afterLtr), 'font-weight:600;', i === 0)}</tr>`).join('')
  }).join('')
}

export function htmlFor(m: EmailModel): string {
  const parts: string[] = []
  if (m.head) parts.push(`<p style="margin:12px 0 0 0;font-size:14px;line-height:22px;color:#B91C1C;text-align:right;">הסנכרון של רעיונית לא יישם דבר: ${ltr(m.headReason)}</p>`)
  if (m.added.length) {
    parts.push(section('עסקים שנוספו', m.added.length, table([{ label: 'שם העסק', width: '34%' }, { label: 'קטגוריה / סניפים', width: '38%' }, { label: 'סטטוס נוכחי', width: '28%' }],
      m.added.map((a) => `<tr>${nameCell(a.nameHe, a.nameEn)}${cell(escapeHtml(categoryLine(a)))}${cell(escapeHtml(statusHe(a.known)), 'font-weight:600;')}</tr>`).join(''))))
  }
  if (m.removed.length) {
    parts.push(section('עסקים שירדו מהקטלוג', m.removed.length, table([{ label: 'שם העסק', width: '25%' }, { label: 'מה שונה', width: '25%' }, { label: 'לפני', width: '18%' }, { label: 'אחרי', width: '32%' }],
      m.removed.map((a) => `<tr>${nameCell(a.nameHe)}${cell('הוסר מקטלוג רעיונית')}${cell('פעיל באתר')}${cell('הוסר מקטלוג רעיונית, ממתין לאישור ארכוב', 'font-weight:600;')}</tr>`).join(''))))
  }
  if (m.updated.length) {
    parts.push(section('עסקים שעודכנו', m.updated.length, table([{ label: 'שם העסק', width: '22%' }, { label: 'מה שונה', width: '34%' }, { label: 'לפני', width: '20%' }, { label: 'אחרי', width: '24%' }], updatedRows(m.updated))))
  }
  if (m.closures.length) {
    parts.push(section('סניפים סגורים זמנית', m.closures.length, table([{ label: 'שם העסק', width: '30%' }, { label: 'סניפים סגורים', width: '50%' }, { label: 'סניפים פעילים', width: '20%' }],
      m.closures.map((c) => `<tr>${nameCell(c.nameHe)}${cell(`${c.closed.slice(0, 8).map((t) => auto(t)).join('<br>')}${c.closed.length > 8 ? `<br>${escapeHtml(`ועוד ${c.closed.length - 8}`)}` : ''}`)}${cell(ltr(String(c.liveBranches)))}</tr>`).join(''))))
  }
  return `<!DOCTYPE html>
<html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only"><title>סנכרון רעיונית יומי</title></head>
<body dir="rtl" style="margin:0;padding:0;width:100%;background-color:#F8FAFC;-webkit-text-size-adjust:100%;">
<table role="presentation" dir="rtl" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#F8FAFC" style="background-color:#F8FAFC;"><tr><td align="center" style="padding:24px 10px;">
<table role="presentation" dir="rtl" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFFFFF" style="max-width:720px;width:100%;background-color:#FFFFFF;border:1px solid #E2E8F0;border-radius:16px;border-collapse:separate;">
<tr><td height="4" bgcolor="#0066FF" style="height:4px;line-height:4px;font-size:4px;background-color:#0066FF;border-radius:16px 16px 0 0;">&nbsp;</td></tr>
<tr><td dir="rtl" align="right" style="padding:24px 20px 24px 20px;font-family:${FONT_STACK};text-align:right;color:#0F172A;">
<p style="margin:0 0 4px 0;font-size:12px;line-height:16px;font-weight:700;color:#0038B8;">GoLandly</p>
<h1 style="margin:0;font-size:22px;line-height:30px;font-weight:800;color:#0F172A;text-align:right;">סנכרון רעיונית יומי ${ltr(m.date)}</h1>
${parts.join('')}
<p style="margin:24px 0 0 0;font-size:13px;line-height:20px;color:#64748B;text-align:right;">${escapeHtml(REVIEW_HINT_HE)}</p>
</td></tr></table></td></tr></table></body></html>`
}
