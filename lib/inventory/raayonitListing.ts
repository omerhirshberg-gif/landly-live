// Raayonit's full "תו על" listing (VoucherNum=253): every business and branch by section (chef restaurants, cafes,
// chains, spas, hotels, attractions ...), each with a detail pane (own image, blurb, notes) fetched per row.
// Pure (no I/O): the scraper script and the tests share it. The 74 "רשתות" network pages are parsed in raayonitCatalog.ts.
import { cleanDescription } from './raayonitDescription'
import { dedupeTerms } from '../offers/dedupeTerms'
import { decodeEntities, inferCategory, inferMethods, type RaayonitBrand, type RaayonitBranch } from './raayonitCatalog'
import { isClosedText, isNamedClosure } from './raayonitClosure'
import { aliasOf } from './raayonitSanitize'
import { channelOfNotes, HOTEL_CATEGORY } from './raayonitHotelChannel'
import { networkStem } from './raayonitNetworkNames'
import { kosherLevelOf, stricterLevel, type KosherLevel } from '../offers/kosher'

export interface ListingSection { id: string; title: string; description: string }
export interface ListingRow {
  rowId: string; sid: string; sectionId: string; regionId: string
  title: string; address: string; phone: string; website: string; kosher: boolean
  /** Raayonit's `kashrut` attribute: 1 is "כשר", 2 is "כשר למהדרין". Absent when the row is not kosher (or was built before levels existed). */
  kosherLevel?: KosherLevel
}
export interface SupplierInfo { image: string; notes: string[]; text: string; /** The venue's own paragraph under its name (the grey cell beside the logo), exactly as Raayonit prints it; '' when the pane has none. */ description?: string }

const text = (html: string) => decodeEntities(html.replace(/<[^>]+>/g, ' ')).replace(/[‎‏]/g, '').replace(/\s+/g, ' ').trim()

export function parseListingSections(html: string): ListingSection[] {
  const out: ListingSection[] = []
  for (const m of html.matchAll(/id="supplier_header_(\d+)">\s*<div class="title">([\s\S]*?)<\/div>\s*(?:<div class="desc">([\s\S]*?)<\/div>)?/g)) {
    out.push({ id: m[1]!, title: text(m[2]!), description: m[3] ? text(m[3]).replace(/^[-–•]\s*/, '') : '' })
  }
  return out
}

export function parseListingRows(html: string): ListingRow[] {
  const tags = [...html.matchAll(/<div class="row supplier_item_(\d+)"[^>]*?regid="(\d+)"[^>]*?rtype="summary"[^>]*?rowid="(\d+)"[^>]*?sid="(\d+)"[^>]*?kashrut="(\d)"[^>]*>([\s\S]*?)(?=<div class="details supplier_item_)/g)]
  return tags.map((m) => {
    const body = m[6]!
    const title = body.match(/<div class="title">\s*<b>([\s\S]*?)<\/b>/)
    const address = body.match(/<div class="address[^"]*">([\s\S]*?)<\/div>/)
    const phone = body.match(/<div class="phones[^"]*">([\s\S]*?)<\/div>/)
    const site = body.match(/<a href="([^"]*)"[^>]*class="grid_website"/)
    const kashrutCell = body.match(/<div class="kashrut">([\s\S]*?)<\/div>/)
    const cell = kashrutCell ? text(kashrutCell[1]!) : ''
    const kosher = m[5] !== '0' || /כשר/.test(cell)
    // The attribute and the cell agree on the page ("2" is always "כשר למהדרין"); either one is enough to mark the stricter level.
    const mehadrin = m[5] === '2' || /מהדרין/.test(cell)
    return {
      rowId: m[3]!, sid: m[4]!, sectionId: m[1]!, regionId: m[2]!,
      title: title ? text(title[1]!) : '', address: address ? text(address[1]!) : '', phone: phone ? text(phone[1]!) : '',
      website: site?.[1] ?? '', kosher, ...(kosher ? { kosherLevel: mehadrin ? 'mehadrin' as const : 'kosher' as const } : {}),
    }
  }).filter((r) => r.title)
}

/** One row's detail pane (SupplierVoucherInfo.asp): its own image, blurb and the notes under "הערות". */
export function parseSupplierInfo(html: string): SupplierInfo {
  // Raayonit's own uploads are absolute links; a relative one (/img/ribuakatan1_04.jpg) is its generic placeholder, not the business's image.
  const found = html.match(/<img[^>]*src="([^"]+)"/)?.[1] ?? ''
  const image = /^https?:\/\//i.test(found) ? found : ''
  const notes = [...html.matchAll(/<div class="bold"[^>]*>הערות<\/div>\s*<div[^>]*>([\s\S]*?)<\/div>/g)]
    .flatMap((m) => m[1]!.split(/<br\s*\/?>/i).map((line) => text(line).replace(/^[-–•]\s*/, '')))
    .filter(Boolean)
  // The description is the grey cell beside the logo, never the "הערות" box (those are the terms).
  const cell = html.match(/<td[^>]*color:\s*#777[^>]*>([\s\S]*?)<\/td>/i)?.[1] ?? ''
  const description = cleanDescription(decodeEntities(cell.replace(/\s*\n\s*/g, ' ').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ')).replace(/[‎‏]/g, ''))
  return { image, notes, text: text(html), description }
}

// A site that does not honour vouchers for now: Raayonit's notice in the row's name or detail pane, or a property known to be closed (raayonitClosure.ts).
export const isSuspended = (title: string, detailText = ''): boolean => isClosedText(title) || isClosedText(detailText) || isNamedClosure(title)

/** The branch's name without the "closed" or "take-away only" notice Raayonit appends to it. */
const cleanTitle = (title: string) => title.replace(/\s+-\s+התו תקף[^|]*$/, '').replace(/\*+$/, '').trim()

// `sections`: the chain only claims rows from these listing sections, so a name that appears in two (Leonardo's hotels in 78, its spas in 4) never merges them.
interface ChainDef { id: string; nameHe: string; nameEn: string; match: RegExp; sections?: readonly string[] }
// Brands that appear as several rows. A section's rows can all be one chain (SECTION_CHAINS); the rest match by name.
export const NAME_CHAINS: ChainDef[] = [
  { id: 'sharespa', nameHe: 'ShareSpa', nameEn: 'ShareSpa', match: /ShareSpa/i },
  { id: 'holmes', nameHe: 'הולמס פלייס', nameEn: 'Holmes Place', match: /^הולמס פלייס/ },
  { id: 'japan', nameHe: "ג'אפן ג'אפן", nameEn: 'Japan Japan', match: /^ג'[אפ]{2}ן ג'[אפ]{2}ן/ },
  { id: 'max-brenner', nameHe: 'מקס ברנר', nameEn: 'Max Brenner', match: /^מקס ברנר/ },
  { id: 'greg', nameHe: 'גרג', nameEn: 'Greg Cafe', match: /^גרג(?:\s|$)/ },
  { id: 'mexicana', nameHe: 'מקסיקנה', nameEn: 'Mexicana', match: /^מקסיקנה/ },
  { id: 'bleecker', nameHe: 'בליקר בייקרי', nameEn: 'Bleecker Bakery', match: /BLEECKER Bakery/i },
  { id: '4chef', nameHe: '4Chef', nameEn: '4Chef', match: /^4Chef/i },
  { id: 'just-music', nameHe: "ג'אסט מיוזיק", nameEn: 'Just Music', match: /^ג'אסט מיוזיק/ },
  { id: 'cafe-roasters', nameHe: 'קפה רוסטרס', nameEn: 'Cafe Roasters', match: /^קפה רוסטרס/ },
  { id: 'frangelico', nameHe: "פרנג'ליקו", nameEn: 'Frangelico', match: /^פרנג'ליקו/ },
  { id: 'siciliano', nameHe: 'סיציליאנו', nameEn: 'Siciliano', match: /^סיציליאנו/ },
  { id: 'tilia', nameHe: 'טיליה', nameEn: 'Tilia', match: /^טיליה/ },
  { id: 'spa-daniel', nameHe: 'ספא דניאל', nameEn: 'Spa Daniel', match: /^ספא דניאל/ },
  { id: 'mila-spa', nameHe: 'מילה ספא', nameEn: 'Mila Spa', match: /^מילה ספא/ },
  { id: 'la-bourse', nameHe: 'לה בורסה', nameEn: 'La Bourse', match: /^לה בורסה/ },
  { id: 'leonardo', nameHe: 'לאונרדו', nameEn: 'Leonardo Hotels', match: /לאונרדו|Fattal|פתאל/, sections: ['78'] },
  { id: 'leonardo-spa', nameHe: 'ספא לאונרדו', nameEn: 'Leonardo Spa', match: /לאונרדו/, sections: ['4'] },
  { id: 'u-hotels', nameHe: 'יו', nameEn: 'U Hotels', match: /^יו (?:קורל|מג'יק|בוטיק)/, sections: ['78'] },
  { id: 'brown', nameHe: 'בראון', nameEn: 'Brown Hotels', match: /BROWN|בראון/i },
  { id: 'vert', nameHe: 'VERT', nameEn: 'VERT Hotels', match: /^VERT/i },
  { id: 'herods', nameHe: 'הרודס', nameEn: 'Herods Hotels', match: /^הרודס/ },
]
export const SECTION_CHAINS: Record<string, { nameHe: string; nameEn: string }> = {
  '93': { nameHe: 'קפה קפה', nameEn: 'Cafe Cafe' },
  '52': { nameHe: 'פיצה עגבנייה', nameEn: 'Pizza Agvania' },
  '110': { nameHe: 'פיצה סטורי', nameEn: 'Pizza Story' },
  '100': { nameHe: 'ביסקוטי', nameEn: 'Biscotti' },
  '109': { nameHe: 'Mr. Pretzels', nameEn: 'Mr. Pretzels' },
  '83': { nameHe: "באשר פרומז'רי", nameEn: 'Bashar Fromagerie' },
  '16': { nameHe: 'סינמה סיטי', nameEn: 'Cinema City' },
}
/** A listing section's category in our catalogue, from Raayonit's own groupings. Sections without an entry fall back to the name. */
const SECTION_CATEGORY: Record<string, string> = {
  '84': 'Restaurants and Cafes', '15': 'Restaurants and Cafes', '93': 'Restaurants and Cafes', '52': 'Restaurants and Cafes',
  '110': 'Restaurants and Cafes', '100': 'Restaurants and Cafes', '109': 'Restaurants and Cafes', '83': 'Restaurants and Cafes',
  '19': 'Fashion and Shopping', '94': 'Home and Furnishing', '4': 'Pampering Bundles', '78': 'Israel and Global Tourism',
  '20': 'Attractions and Tours', '97': 'Home and Furnishing', '112': 'Beauty and Skincare', '96': 'Fashion and Shopping',
  '16': 'Attractions and Tours', '111': 'Fashion and Shopping',
}

const slug = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'x'
const hash = (s: string) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h.toString(36) }

/** The brand a row belongs to: a chain (by section or name) or the business itself. `key` is stable across runs. */
export function brandOfRow(row: Pick<ListingRow, 'title' | 'sectionId' | 'sid'>): { key: string; nameHe: string; nameEn: string; chain: boolean } {
  const title = cleanTitle(row.title)
  const named = NAME_CHAINS.find((c) => c.match.test(title) && (!c.sections || c.sections.includes(row.sectionId)))
  if (named) return { key: `l-${named.id}`, nameHe: named.nameHe, nameEn: named.nameEn, chain: true }
  const section = SECTION_CHAINS[row.sectionId]
  if (section) return { key: `l-s${row.sectionId}`, ...section, chain: true }
  return { key: `l-${row.sid}`, nameHe: title, nameEn: /^[\x20-\x7e]+$/.test(title) ? title : '', chain: false }
}

const cityOf = (address: string) => address.split(',').map((s) => s.trim()).filter(Boolean).pop() ?? ''

export interface ListingBrand extends RaayonitBrand { section: string; kosher: boolean; branchCount: number; suspendedSkipped: number }

/**
 * Groups listing rows into brands, drops suspended rows (by their notice, in the row name or detail pane, or by name), and
 * attaches each brand's own image and notes. `infos` is keyed by the row's `sid`. `skipNames` are brands already covered by a
 * network page (matched on the Hebrew name), so none appears twice.
 */
export function groupListing(rows: ListingRow[], sections: ListingSection[], infos: Map<string, SupplierInfo>, skipNames: ReadonlySet<string> = new Set()): { brands: ListingBrand[]; suspended: string[] } {
  const sectionById = new Map(sections.map((s) => [s.id, s]))
  const suspended: string[] = []
  const groups = new Map<string, { brand: ReturnType<typeof brandOfRow>; rows: ListingRow[]; sectionId: string }>()
  for (const row of rows) {
    if (isSuspended(row.title, infos.get(row.sid)?.text ?? '')) { suspended.push(row.title); continue }
    const brand = brandOfRow(row)
    // A network's own "{Network} - {City}" rows are skipped with the network too.
    const stem = networkStem(brand.nameHe, row.address)?.trim().toLowerCase()
    if (skipNames.has(brand.nameHe.trim().toLowerCase()) || skipNames.has(brand.nameEn.trim().toLowerCase()) || (stem && skipNames.has(stem))) continue
    const g = groups.get(brand.key) ?? { brand, rows: [], sectionId: row.sectionId }
    g.rows.push(row)
    groups.set(brand.key, g)
  }
  const brands: ListingBrand[] = []
  for (const { brand, rows: list, sectionId } of groups.values()) {
    const section = sectionById.get(sectionId)
    // The venue's own terms: the notice in a row's name and the notes in its "הערות" box. A line Raayonit prints twice (or this code builds twice
    // from two rows) is kept once, whatever its hyphen or spelling (lib/offers/dedupeTerms.ts).
    const own: string[] = []
    const isHotel = SECTION_CATEGORY[sectionId] === HOTEL_CATEGORY
    for (const r of list) {
      const notice = r.title.match(/\s-\s(התו תקף[^|]*)$/)?.[1]
      if (notice) own.push(notice.replace(/\s+/g, ' ').replace('אווי', 'אוויי').trim())
      for (const note of infos.get(r.sid)?.notes ?? []) own.push(note)
    }
    // The section's blurb ("not valid for business meals and deliveries, unless stated otherwise") is a heading over a whole category of
    // businesses, not something Raayonit says about this venue. It only accompanies a venue that has terms of its own, and never stands alone
    // (a venue with no notes box has no terms), nor for the hotels section, whose blurb is about the whole page.
    const restrictions = dedupeTerms([...(own.length > 0 && section?.description && !isHotel ? [section.description] : []), ...own])
    const image = list.map((r) => infos.get(r.sid)?.image ?? '').find(Boolean) ?? ''
    // A hotel row's own "הערות" box decides its booking channel (read only when its pane was fetched).
    const category = SECTION_CATEGORY[sectionId] ?? inferCategory(brand.nameHe, restrictions)
    const channelOf = (r: ListingRow) => (isHotel && infos.has(r.sid) ? channelOfNotes(infos.get(r.sid)!.notes) : undefined)
    const branches: RaayonitBranch[] = list.map((r) => ({ name: cleanTitle(r.title), address: r.address, phone: r.phone, kosher: r.kosher || undefined, ...(r.kosher ? { kosherLevel: kosherLevelOf(r)! } : {}), city: cityOf(r.address) || undefined, bookingChannel: channelOf(r), ...(infos.has(r.sid) ? { note: infos.get(r.sid)!.description ?? '' } : {}) }))
    brands.push({
      key: brand.key, nameHe: brand.nameHe, nameEn: brand.nameEn, category, logoUrl: image,
      siteUrl: list.map((r) => r.website).find(Boolean) ?? '', restrictions, methods: inferMethods(restrictions), branches,
      section: section?.title ?? '', kosher: branches.some((b) => b.kosher), branchCount: branches.length, suspendedSkipped: 0,
    })
  }
  return { brands, suspended }
}

const normText = (s: string) => s.normalize('NFC').toLowerCase().replace(/[.‎‏'"׳״,]/g, '').replace(/[\s\-–]+/g, ' ').trim()
const placeKey = (b: { address?: string; name?: string }) => normText(b.address || '') || normText(b.name || '')

/**
 * Sets `kosher: true` (and its level, "כשר" or "כשר למהדרין") on a brand's branches that Raayonit's listing marks kosher. A business that has its own "רשתות" network page is skipped
 * by `groupListing` (so it never appears twice), and the network page carries no kosher flag, so its kosher branches would be lost: this brings
 * them over from the listing rows of the same business (same alias, else same name), matched by address. It only ever adds `true` or raises
 * the level (mehadrin beats kosher, also when two rows list one address); a kosher branch with no level takes the listing's. A branch the
 * listing does not flag keeps whatever it had, and no phone, address or name is touched. Pure and idempotent.
 */
export function applyListingKosher<T extends RaayonitBrand>(brands: readonly T[], rows: readonly ListingRow[]): T[] {
  const kosherRows = rows.filter((r) => r.kosher && !isSuspended(r.title))
  return brands.map((brand) => {
    const own = aliasOf(brand)
    const sameBusiness = (r: ListingRow) => {
      const listed = brandOfRow(r)
      const alias = aliasOf(listed)
      const stem = networkStem(listed.nameHe, r.address)
      return (own !== null && alias === own) || normText(listed.nameHe) === normText(brand.nameHe) || (!!listed.nameEn && normText(listed.nameEn) === normText(brand.nameEn))
        || (stem !== null && normText(stem) === normText(brand.nameHe))
    }
    const places = new Map<string, KosherLevel>()
    for (const r of kosherRows.filter(sameBusiness)) places.set(placeKey(r), stricterLevel(places.get(placeKey(r)), kosherLevelOf(r))!)
    if (places.size === 0) return brand
    let changed = false
    const branches = brand.branches.map((b) => {
      const listed = places.get(placeKey(b))
      if (!listed) return b
      const level = stricterLevel(kosherLevelOf(b), listed)!
      if (b.kosher === true && b.kosherLevel === level) return b
      changed = true
      return { ...b, kosher: true, kosherLevel: level }
    })
    return changed ? { ...brand, branches } : brand
  })
}
