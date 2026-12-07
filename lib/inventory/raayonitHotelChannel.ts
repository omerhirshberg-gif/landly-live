// How each Raayonit hotel / B&B takes bookings. Two channels exist on Raayonit's "Hotels & Hospitality" listing (VoucherNum=253):
//  - 'raayonit': the venue's detail pane has the light-blue "הערות" box ("bookings only through Raayonit ... 03-9223392 ext. 4");
//  - 'direct':   no such box, so the guest books with the venue itself and gives the voucher code.
// The section-wide blurb above the listing is NOT a per-venue note and never decides the channel. Pure; shared by the sync, the audit and the tests.
import type { BookingChannel, RaayonitBranch, RaayonitBrand } from './raayonitCatalog'

export const HOTEL_CATEGORY = 'Israel and Global Tourism'
export const RAAYONIT_RESERVATION_PHONE = '03-9223392'

/** The section-wide sentence ("some hotels are booked only through Raayonit ..."): it applies to the page, not to a venue. */
const SECTION_BLURB = /^בבתי המלון והארחה יש להיכנס למידע הנוסף/
/** A line of a venue's own "הערות" box that sends the booking to Raayonit. */
const RAAYONIT_NOTE = /יבוצעו דרך חברת רעיונית|9223392/

export const isHotelBrand = (b: Pick<RaayonitBrand, 'category'>): boolean => b.category === HOTEL_CATEGORY
export const isSectionBlurb = (line: string): boolean => SECTION_BLURB.test(line.trim())
/** Whether notes (a venue's "הערות" lines) put the booking through Raayonit. */
export const notesSayRaayonit = (notes: readonly string[]): boolean => notes.some((n) => !isSectionBlurb(n) && RAAYONIT_NOTE.test(n))
export const channelOfNotes = (notes: readonly string[]): BookingChannel => (notesSayRaayonit(notes) ? 'raayonit' : 'direct')
/** True when a line states the "up to 50% of the deal" limit. */
export const mentionsHalfCap = (lines: readonly string[]): boolean => lines.some((l) => /50\s?%/.test(l))

/** The brand's channel from its branches': one shared value, else 'mixed'. */
export function brandChannel(branches: readonly Pick<RaayonitBranch, 'bookingChannel'>[], fallback: BookingChannel): BookingChannel | 'mixed' {
  const set = new Set(branches.map((b) => b.bookingChannel ?? fallback))
  return set.size === 0 ? fallback : set.size === 1 ? [...set][0]! : 'mixed'
}

/**
 * A hotel brand with its booking channel set: the section blurb dropped from its terms (a direct venue must never carry a Raayonit hint), each branch's
 * channel kept when the scraper read it from that branch's own pane, otherwise taken from the brand's notes. Idempotent; other categories pass through.
 */
export function applyHotelChannel<T extends RaayonitBrand>(brand: T): T {
  return isHotelBrand(brand) ? withHotelChannel(brand) : brand
}

/**
 * The same, whatever section Raayonit files the brand under: a card in our Hotels category can come from another one (Leonardo is listed with
 * the "Pampering Bundles"). `own` is the brand-wide channel its notes give, for a stored branch that no live row matches.
 */
export function withHotelChannel<T extends Pick<RaayonitBrand, 'restrictions' | 'branches'>>(brand: T): T & { bookingChannel: BookingChannel | 'mixed'; own: BookingChannel } {
  const restrictions = brand.restrictions.filter((r) => !isSectionBlurb(r))
  const own = channelOfNotes(restrictions)
  const branches = brand.branches.map((b) => ({ ...b, bookingChannel: b.bookingChannel ?? own }))
  return { ...brand, restrictions, branches, bookingChannel: brandChannel(branches, own), own }
}

/**
 * Stored fine print ("- line" per line) without the hotels section's page-wide blurb, and each translation without the same line (matched by
 * position, so only when it has as many lines as the Hebrew; otherwise null, and the reader sees the Hebrew rather than a stale line).
 * Null when there is no blurb to drop. An empty result means the card has no fine print of its own.
 */
export function withoutSectionBlurb(he: string, translated: Readonly<Record<string, string | undefined>>): { he: string; translated: Record<string, string | null> } | null {
  const lines = he.split('\n')
  const keep = lines.map((l) => !isSectionBlurb(l.replace(/^\s*-\s*/, '')))
  if (keep.every(Boolean)) return null
  const next = lines.filter((_, i) => keep[i]).join('\n').trim()
  const out: Record<string, string | null> = {}
  for (const [lang, text] of Object.entries(translated)) {
    if (!text) continue
    const own = text.split('\n')
    out[lang] = next && own.length === lines.length ? own.filter((_, i) => keep[i]).join('\n').trim() || null : null
  }
  return { he: next, translated: out }
}

/** Phone cross-check: the print list shows 03-9223392 as the phone of a Raayonit-channel venue. A disagreement is a warning, never a rewrite. */
export function channelPhoneMismatch(brand: Pick<RaayonitBrand, 'nameHe' | 'bookingChannel'>, printedPhones: readonly string[]): string | null {
  if (!brand.bookingChannel || brand.bookingChannel === 'mixed') return null
  const printedRaayonit = printedPhones.some((p) => p.replace(/\D/g, '').includes('039223392'))
  if (brand.bookingChannel === 'direct' && printedRaayonit) return `${brand.nameHe}: no notes box (direct) but the print list shows ${RAAYONIT_RESERVATION_PHONE}`
  return null
}
