// Raayonit's "הדפסה" (print) page for the "תו על" directory: printPriceListVoucher.asp?VoucherNum=253. It is the whole directory as plain,
// server-rendered HTML (18 sections, one row per business or branch: name, location, phone), identical to the printed PDF, and it is
// the source of truth for which businesses honour the voucher and which of Raayonit's 18 sections each one sits in.
// Pure (no I/O, no Firebase): the nightly sync, the classify script and the tests share it.
import { decodeEntities } from './raayonitCatalog'
import { RAAYONIT_BASE, RAAYONIT_VOUCHER_NUM } from './raayonitCatalog'
import { brandIdentities } from './raayonitIdentity'
import { channelPhoneMismatch } from './raayonitHotelChannel'
import type { RaayonitBrand } from './raayonitCatalog'
import { brandOfRow, isSuspended } from './raayonitListing'
import { networkStem } from './raayonitNetworkNames'
import { RAAYONIT_CATEGORY_IDS, RAAYONIT_CATEGORY_NAMES, SECTION_CATEGORY_ID, type RaayonitCategoryId } from '@/lib/offers/raayonitCategories'

/** The print button's URL with the region and kashrut filters left empty, so every row comes back. */
export const printListUrl = (): string => `${RAAYONIT_BASE}printPriceListVoucher.asp?VoucherNum=${RAAYONIT_VOUCHER_NUM}&SupplierTypeNum=0&curr_region_id=&curr_kashrut=`

/** Fewer rows than this means the page is broken or filtered, never a real directory (it holds about 485): the nightly run then changes nothing. */
export const MIN_PRINT_ROWS = 100
/** A directory with fewer sections than this is not the full one (it has 18). */
export const MIN_PRINT_SECTIONS = 10

export interface PrintRow { section: string; category: RaayonitCategoryId | null; name: string; location: string; phone: string }
export interface PrintList { rows: PrintRow[]; sections: { title: string; category: RaayonitCategoryId | null; count: number }[] }

const FINAL = /[ךםןףץ]/
const HEBREW = /[֐-׿]/
const BIDI = /[‎‏‪-‮⁦-⁩ ]/g

/**
 * Hebrew text in logical (typing) order, whitespace-collapsed and NFC. A PDF text layer can hold a line in visual order (last letter first):
 * a word that STARTS with a final-form letter (ך ם ן ף ץ), which no Hebrew word does, shows that, so the line is reversed back, keeping any
 * Latin or digit run (a brand, a phone number) readable left to right. Text already in logical order is returned unchanged.
 */
export function toLogicalHebrew(raw: string): string {
  const clean = raw.replace(BIDI, ' ').normalize('NFC').replace(/\s+/g, ' ').trim()
  if (!HEBREW.test(clean)) return clean
  const words = clean.split(' ').filter((w) => HEBREW.test(w))
  const firstLetter = (w: string) => w.match(/[\u0590-\u05FF]/)?.[0] ?? ''
  const lastLetter = (w: string) => [...w].reverse().find((c) => HEBREW.test(c)) ?? ''
  const startsFinal = words.filter((w) => FINAL.test(firstLetter(w))).length
  const endsFinal = words.filter((w) => FINAL.test(lastLetter(w))).length
  if (startsFinal === 0 || startsFinal <= endsFinal) return clean
  const reversed = [...clean].reverse().join('')
  return reversed.replace(/[A-Za-z0-9][A-Za-z0-9 .&'’\-+/]*[A-Za-z0-9]|[A-Za-z0-9]/g, (run) => [...run].reverse().join('')).replace(/[()]/g, (c) => (c === '(' ? ')' : '('))
}

const stripTags = (html: string) => decodeEntities(html.replace(/<[^>]+>/g, ' ')).replace(BIDI, ' ').replace(/\s+/g, ' ').trim()
const norm = (s: string) => toLogicalHebrew(s).toLowerCase().replace(/[.'"׳״]/g, '').replace(/[\s\-–]+/g, ' ').trim()

/** The Raayonit category whose own Hebrew name is this section title (the print page uses the filter's names verbatim), else null. */
export function sectionCategory(title: string): RaayonitCategoryId | null {
  const key = norm(title)
  return RAAYONIT_CATEGORY_IDS.find((id) => norm(RAAYONIT_CATEGORY_NAMES[id].he) === key) ?? null
}

/** Every row of the print page, with the section it sits in. */
export function parsePrintList(html: string): PrintList {
  const rows: PrintRow[] = []
  const sections: PrintList['sections'] = []
  for (const part of html.split(/font-size:\s*1\.2em;">/).slice(1)) {
    const title = toLogicalHebrew(stripTags(part.split('</div>')[0] ?? ''))
    if (!title) continue
    const category = sectionCategory(title)
    let count = 0
    for (const tr of part.split(/<tr[\s>]/).slice(1)) {
      const cells = [...tr.matchAll(/<td[^>]*class="grid_cell[^"]*"[^>]*>([\s\S]*?)<\/td>/g)].map((m) => stripTags(m[1]!))
      if (cells.length < 3 || !cells[0]) continue
      rows.push({ section: title, category, name: toLogicalHebrew(cells[0]).replace(/\s*\*+$/, ''), location: toLogicalHebrew(cells[1] ?? ''), phone: cells[2] ?? '' })
      count++
    }
    sections.push({ title, category, count })
  }
  return { rows, sections }
}

/** Why a fetched print page cannot be trusted as the directory, or null when it can. Pure. */
export function printProblem(list: PrintList, html: string): string | null {
  if (!html.includes('תו על')) return 'the print page does not mention תו על'
  if (list.rows.length < MIN_PRINT_ROWS) return `only ${list.rows.length} print rows were found (minimum ${MIN_PRINT_ROWS})`
  if (list.sections.length < MIN_PRINT_SECTIONS) return `only ${list.sections.length} print sections were found (minimum ${MIN_PRINT_SECTIONS})`
  const unknown = list.sections.filter((s) => !s.category).map((s) => s.title)
  if (unknown.length > 3) return `${unknown.length} print sections are not Raayonit's known categories: ${unknown.join(', ')}`
  return null
}

const CATEGORY_SECTION_ID = Object.fromEntries(Object.entries(SECTION_CATEGORY_ID).map(([sid, id]) => [id, sid])) as Record<RaayonitCategoryId, string>

/** The names one business goes by: the same rule the sync's diff uses (raayonitIdentity.ts). */
const identities = brandIdentities

/** The names a print row stands for: the row itself and the chain it belongs to ("קפה קפה נוף הגליל" is Café Café), by the listing's own chain rules. */
export function rowIdentities(row: Pick<PrintRow, 'name' | 'category'>): string[] {
  const sectionId = row.category ? CATEGORY_SECTION_ID[row.category] : ''
  // A Brown hotel's SPA row ("BROWN JLM SPA") is the spa business, not the Brown hotel chain its name also matches.
  if (row.category === 'spa' && /brown|בראון/i.test(row.name)) return identities('ספא במלונות בראון')
  const chain = brandOfRow({ title: row.name, sectionId: sectionId ?? '', sid: '' })
  const own = identities(row.name, /^[\x20-\x7e]+$/.test(row.name) ? row.name : '')
  return chain.chain ? [...new Set([...identities(chain.nameHe, chain.nameEn), ...own])] : own
}

export interface PrintBrand { key: string; nameHe: string; nameEn?: string; /** Keyed by a NetworkNum: its own "{Network} - {City}" print rows are its rows too. */ network?: boolean }
export interface PrintClassification {
  /** Per brand key, the Raayonit categories the print page lists it under, in the page's section order (so the first is the page's first mention). */
  byKey: Map<string, RaayonitCategoryId[]>
  /** Rows no brand of ours matches: businesses Raayonit lists that we do not hold yet. */
  unmatched: PrintRow[]
}

/** Sections a business is kept out of although the print page lists it there, by identity. */
const NOT_IN_SECTION: Record<string, readonly RaayonitCategoryId[]> = { 'alias:4chef': ['all-tastes'] }

const PRINTED_AS: Readonly<Record<string, string>> = { 'אווזי תל אביב': 'אווזי' }

/** Matches every print row to our brands by name and collects the categories each brand is listed under. */
export function classifyPrint(list: PrintList, brands: readonly PrintBrand[]): PrintClassification {
  const byIdentity = new Map<string, string>()
  // A brand renamed on import (Avazi, which Raayonit prints as plain "אווזי") is still matched by the name the page uses.
  for (const b of brands) for (const id of [...identities(b.nameHe, b.nameEn), ...(PRINTED_AS[b.nameHe] ? identities(PRINTED_AS[b.nameHe]!) : [])]) if (!byIdentity.has(id)) byIdentity.set(id, b.key)
  // A network's own city rows ("SORA SPA - תל אביב") are matched to the network only when no business carries that exact name.
  const networkByIdentity = new Map<string, string>()
  for (const b of brands) if (b.network) for (const id of identities(b.nameHe, b.nameEn)) if (!networkByIdentity.has(id)) networkByIdentity.set(id, b.key)
  const byKey = new Map<string, RaayonitCategoryId[]>()
  const unmatched: PrintRow[] = []
  for (const row of list.rows) {
    if (!row.category) continue
    const ids = rowIdentities(row)
    // Raayonit files some businesses under a section we deliberately do not show them in (4Chef is a restaurant chain, not an "All Tastes" gift shop).
    if (ids.some((i) => NOT_IN_SECTION[i]?.includes(row.category!))) continue
    const stem = networkStem(row.name)
    const key = ids.map((i) => byIdentity.get(i)).find(Boolean) ?? (stem ? identities(stem).map((i) => networkByIdentity.get(i)).find(Boolean) : undefined)
    if (!key) { if (!isSuspended(row.name)) unmatched.push(row); continue }
    const seen = byKey.get(key) ?? []
    if (!seen.includes(row.category)) byKey.set(key, [...seen, row.category])
  }
  return { byKey, unmatched }
}

/**
 * A brand's primary category from the sections it is listed under: the most specific one. Raayonit files a chain under "רשתות" (the
 * generic network list) AND, when it is a spa, a hotel or a restaurant, under that section too, so that one wins; "רשתות" is the primary only
 * for a business listed nowhere else. The page's section order breaks a tie.
 */
export function primaryCategory(listed: readonly RaayonitCategoryId[]): RaayonitCategoryId | null {
  return listed.find((id) => CHAIN_SECTIONS.includes(id)) ?? listed.find((id) => id !== 'networks') ?? listed[0] ?? null
}
/** Sections that ARE one chain ("פיצה - רשת פיצה סטורי"): a business also listed under the broad "בתי קפה ומסעדות" belongs here. */
const CHAIN_SECTIONS: readonly RaayonitCategoryId[] = ['cafe-cafe', 'pizza-agvania', 'pizza-story', 'biscotti', 'mr-pretzels', 'basher']

/** The names of every business the print page lists: what "still honours the voucher" is checked against. */
export function printIdentitySet(list: PrintList): Set<string> {
  return new Set(list.rows.flatMap((r) => rowIdentities(r)))
}

/**
 * The two committed tables the apps read (lib/offers/raayonitCategoryByKey.json and raayonitCategoryMembership.json), from the print page:
 * every brand's primary category, and for a business listed under more than one section the whole list, primary first.
 * `fallback` gives the category of a brand the print page does not list (it keeps what the app showed before, and the sync hides it).
 */
export function buildCategoryTables(list: PrintList, brands: readonly PrintBrand[], fallback: (key: string, nameHe: string) => RaayonitCategoryId): { byKey: Record<string, RaayonitCategoryId>; membership: Record<string, RaayonitCategoryId[]> } {
  const { byKey: listed } = classifyPrint(list, brands)
  const byKey: Record<string, RaayonitCategoryId> = {}
  const membership: Record<string, RaayonitCategoryId[]> = {}
  const order = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true })
  for (const brand of [...brands].sort((a, b) => order(a.key, b.key))) {
    const sections = listed.get(brand.key)
    const primary = (sections && primaryCategory(sections)) || fallback(brand.key, brand.nameHe)
    byKey[brand.key] = primary
    if (sections && sections.length > 1) membership[brand.key] = [primary, ...sections.filter((id) => id !== primary)]
  }
  return { byKey, membership }
}

/**
 * Cross-check for the hotel booking channel: the channel comes from each venue's own "הערות" box, and the print page's phone column is a second opinion.
 * A venue read as "direct" whose print row carries Raayonit's line (03-9223392) is reported, never rewritten. Pure.
 */
export function hotelChannelWarnings(list: PrintList, brands: readonly (PrintBrand & Pick<RaayonitBrand, 'bookingChannel'>)[]): string[] {
  const byIdentity = new Map<string, string>()
  for (const b of brands) for (const id of identities(b.nameHe, b.nameEn)) if (!byIdentity.has(id)) byIdentity.set(id, b.key)
  const phones = new Map<string, string[]>()
  for (const row of list.rows) {
    if (row.category !== 'hotels') continue
    const key = rowIdentities(row).map((i) => byIdentity.get(i)).find(Boolean)
    if (key) phones.set(key, [...(phones.get(key) ?? []), row.phone])
  }
  return brands.flatMap((b) => channelPhoneMismatch(b, phones.get(b.key) ?? []) ?? [])
}
