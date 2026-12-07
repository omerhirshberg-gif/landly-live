// Structured, language-neutral records of what the Raayonit sync found changed on a business, and the one place that turns them into Hebrew.
// Pure and client-safe (no I/O, no server-only imports): the nightly email, the admin tab and the tests share it. The stored record keeps raw
// codes and values (`'true'`, a phone string, a method fingerprint), so rewording a label never needs a data migration.

export type StructuredChangeType = 'branch_added' | 'branch_removed' | 'phone' | 'kosher' | 'redemption_method' | 'other'
/** The languages the labels exist in: the email is Hebrew, the admin tab follows the admin's language. */
export type LabelLang = 'he' | 'en'

export interface StructuredChange {
  /** `raayonit:{key}` for a drifted card, the directory key for a redemption-method change. */
  businessId: string
  businessName: string
  changeType: StructuredChangeType
  /** The branch's address as Raayonit lists it (empty for a business-level change such as the redemption method). */
  branch: string
  /** Raw value before: `'true'`/`'false'` for kosher, a phone number, a method fingerprint (`listing+online`), or empty. */
  before: string
  after: string
}

export interface DescribedChange {
  businessId: string
  businessName: string
  changeType: StructuredChangeType
  /** e.g. `כשרות`, `הוספת סניף`. */
  fieldLabel: string
  /** e.g. `סניף הרצל 1, תל אביב`; empty when the change is not about one branch. */
  branchLabel: string
  /** The address on its own, for the renderer to isolate (empty for a business-level change). */
  branchAddress: string
  /** The word before the address in `branchLabel` (`סניף` / `Branch`), for renderers that isolate the address. */
  branchWord: string
  beforeValue: string
  afterValue: string
  /** The value is a phone number and must be isolated left-to-right by the renderer. */
  beforeLtr: boolean
  afterLtr: boolean
}

const WORDS = {
  he: {
    noPhone: 'ללא מספר', branch: 'סניף', empty: '-',
    field: { kosher: 'כשרות', phone: 'טלפון', branch_added: 'הוספת סניף', branch_removed: 'הסרת סניף', redemption_method: 'אופן מימוש', other: 'עדכון בפרטי העסק' },
    kosherYes: 'כשר', kosherMehadrin: 'כשר למהדרין', kosherNo: 'לא כשר', notListed: 'לא ברשימת הסניפים', addedToList: 'נוסף לרשימת הסניפים', listed: 'קיים ברשימת הסניפים', removedFromList: 'הוסר מרשימת הסניפים',
    methods: { listing: 'רשימת עסקים', network: 'עמוד רשת', online: 'אתר', phone: 'טלפון' } as Record<string, string>,
  },
  en: {
    noPhone: 'No number', branch: 'Branch', empty: '-',
    field: { kosher: 'Kosher status', phone: 'Phone', branch_added: 'Branch added', branch_removed: 'Branch removed', redemption_method: 'Redemption method', other: 'Business details updated' },
    kosherYes: 'Kosher', kosherMehadrin: 'Kosher Mehadrin', kosherNo: 'Not kosher', notListed: 'Not in the branch list', addedToList: 'Added to the branch list', listed: 'In the branch list', removedFromList: 'Removed from the branch list',
    methods: { listing: 'Business list', network: 'Network page', online: 'Website', phone: 'Phone' } as Record<string, string>,
  },
} as const

export const NO_PHONE_HE = WORDS.he.noPhone

/** A recorded kosher value: `'mehadrin'`, `'true'` (plain kosher) or `'false'`. */
const kosherWord = (v: string, lang: LabelLang): string => (v === 'mehadrin' ? WORDS[lang].kosherMehadrin : v === 'true' ? WORDS[lang].kosherYes : WORDS[lang].kosherNo)

/** `listing+online+phone` as `רשימת עסקים, אתר, טלפון`. An unknown token is shown as it is. */
export function methodLabel(fingerprint: string, lang: LabelLang = 'he'): string {
  const parts = fingerprint.split('+').map((t) => t.trim()).filter(Boolean).map((t) => WORDS[lang].methods[t] ?? t)
  return parts.length ? parts.join(', ') : '-'
}
export const methodLabelHe = (fingerprint: string): string => methodLabel(fingerprint, 'he')

export function describeChange(c: StructuredChange, lang: LabelLang = 'he'): DescribedChange {
  const w = WORDS[lang]
  const base = { businessId: c.businessId, businessName: c.businessName, changeType: c.changeType, fieldLabel: w.field[c.changeType], branchLabel: c.branch ? `${w.branch} ${c.branch}` : '', branchAddress: c.branch, branchWord: w.branch, beforeLtr: false, afterLtr: false }
  switch (c.changeType) {
    case 'kosher':
      return { ...base, beforeValue: kosherWord(c.before, lang), afterValue: kosherWord(c.after, lang) }
    case 'phone':
      return { ...base, beforeValue: c.before || w.noPhone, afterValue: c.after || w.noPhone, beforeLtr: !!c.before, afterLtr: !!c.after }
    case 'branch_added':
      return { ...base, beforeValue: w.notListed, afterValue: w.addedToList }
    case 'branch_removed':
      return { ...base, beforeValue: w.listed, afterValue: w.removedFromList }
    case 'redemption_method':
      return { ...base, branchLabel: '', branchAddress: '', beforeValue: methodLabel(c.before, lang), afterValue: methodLabel(c.after, lang) }
    case 'other':
      return { ...base, branchLabel: '', branchAddress: '', beforeValue: w.empty, afterValue: w.empty }
  }
}

/** Text form of the field and branch, `כשרות — סניף הרצל 1`. */
export const whatChangedHe = (d: Pick<DescribedChange, 'fieldLabel' | 'branchLabel'>): string => (d.branchLabel ? `${d.fieldLabel} — ${d.branchLabel}` : d.fieldLabel)

/**
 * Old `businessChanges` rows only have English `payload.details` lines (`phone, ADDR: B -> A`). This reads those four templates back into
 * structured records, deterministically and without a migration. A line that matches none becomes one generic `other` change, so a raw
 * English string is never shown. `-` in a line means an empty value.
 */
export function legacyChanges(row: { key: string; nameHe: string; details: readonly string[] }): StructuredChange[] {
  const rec = (changeType: StructuredChangeType, branch: string, before: string, after: string): StructuredChange => ({ businessId: row.key, businessName: row.nameHe, changeType, branch, before, after })
  const val = (v: string) => (v.trim() === '-' ? '' : v.trim())
  const arrow = ' -> '
  return row.details.map((line) => {
    let m = /^branch added: (.*?)(?: \(([^()]*)\))?$/.exec(line)
    if (m) return rec('branch_added', m[1]!.trim(), '', (m[2] ?? '').trim())
    m = /^branch no longer listed: (.*)$/.exec(line)
    if (m) return rec('branch_removed', m[1]!.trim(), '', '')
    m = /^(phone|kosher), (.*)$/.exec(line)
    if (m) {
      const rest = m[2]!
      const at = rest.lastIndexOf(arrow)
      const head = at >= 0 ? rest.slice(0, at) : ''
      const colon = head.lastIndexOf(': ')
      if (at >= 0 && colon >= 0) return rec(m[1] as 'phone' | 'kosher', head.slice(0, colon).trim(), val(head.slice(colon + 2)), val(rest.slice(at + arrow.length)))
    }
    m = /^redemption: (.*?) -> (.*)$/.exec(line)
    if (m) return rec('redemption_method', '', val(m[1]!), val(m[2]!))
    return rec('other', '', '', '')
  })
}

const CATEGORY_HE: Record<string, string> = {
  'Chef Restaurants': 'מסעדות שף',
  'Restaurants and Cafes': 'מסעדות ובתי קפה',
  'Pampering Bundles': 'חבילות פינוק',
  'Israel and Global Tourism': 'תיירות בארץ ובעולם',
  'Attractions and Tours': 'אטרקציות וטיולים',
  'Home and Furnishing': 'בית ועיצוב',
  'Kids and Baby': 'ילדים ותינוקות',
  'Beauty and Skincare': 'יופי וטיפוח',
  'Fashion and Shopping': 'אופנה וקניות',
}
/** The number of changes a drift summary (`branches +1, phones 2`) says there are, so a capped list can say how many it leaves out. */
export const summaryCount = (summary: string): number => summary.split(',').reduce((n, p) => n + (Number(p.trim().split(/\s+/)[1]?.replace(/^[+-]/, '')) || 0), 0)

export const categoryHe = (category: string): string => CATEGORY_HE[category] ?? category

/** Keeps only well-formed structured records (a stored payload is data, not trusted). */
export function parseStructuredChanges(value: unknown): StructuredChange[] {
  if (!Array.isArray(value)) return []
  const types: readonly string[] = ['branch_added', 'branch_removed', 'phone', 'kosher', 'redemption_method', 'other']
  return value.filter((x): x is StructuredChange => !!x && typeof x === 'object' && types.includes((x as StructuredChange).changeType) && typeof (x as StructuredChange).businessName === 'string')
    .map((x) => ({ businessId: String(x.businessId ?? ''), businessName: x.businessName, changeType: x.changeType, branch: String(x.branch ?? ''), before: String(x.before ?? ''), after: String(x.after ?? '') }))
}
