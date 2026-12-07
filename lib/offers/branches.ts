import { relocateBundledImage } from './imageUrl'
import { branchI18n, localizeAddress, localizeBranch } from '../inventory/raayonitBranchText'
import { noteKey, NOTE_LANGS } from '../inventory/raayonitDescription'
import type { LocalizedName, PlaceSnapshot } from '../geo'
import { kosherLevelOf, type KosherLevel } from './kosher'

// A participating branch as the offer carries it (Raayonit): a clean name, where it is, and whether it is kosher ("כשר" or "כשר למהדרין").
export type BranchText = { name: string; city: string; address: string }
/** A branch's name, city and street per reader language (Hebrew is the base text); written by the Raayonit sync. */
export type BranchI18n = Partial<Record<'en' | 'ru' | 'fr' | 'es', BranchText>>
/** `note` is this branch's own description exactly as Raayonit wrote it (Hebrew), present only when the branches of the business differ; `noteI18n` is that text per reader language. */
export interface OfferBranch { name: string; city: string; address: string; phone: string; kosher: boolean; /** Set when `kosher` is true; a kosher branch stored before levels existed reads as 'kosher' (lib/offers/kosher.ts). */ kosherLevel?: KosherLevel; /** Where the branch is, resolved offline by the Raayonit sync (lib/branchPlace.ts); absent on a branch it could not place. */ lat?: number; lng?: number; bookingChannel?: 'raayonit' | 'direct'; i18n?: BranchI18n; note?: string; noteI18n?: Partial<Record<'en' | 'ru' | 'fr' | 'es', string>> }

/** The branch's own description in the reader's language: the translation when there is one, else the Hebrew text (the page sets its direction). '' when it has none. */
export function localizedNote(branch: Pick<OfferBranch, 'note' | 'noteI18n'>, lang: string): { text: string; lang: string } {
  if (!branch.note) return { text: '', lang }
  const own = (branch.noteI18n as Record<string, string | undefined> | undefined)?.[lang]
  return own ? { text: own, lang } : { text: branch.note, lang: 'he' }
}

/** The branch's text in the reader's language, falling back to the Hebrew base when no translation exists. */
export function localizedBranch(branch: OfferBranch, lang: string): BranchText {
  const own = (branch.i18n as Record<string, BranchText | undefined> | undefined)?.[lang]
  return own?.name ? own : { name: branch.name, city: branch.city, address: branch.address }
}

/** One line for a branch: its name, and where it is when the name doesn't already say. */
export function branchLine(branch: OfferBranch, lang: string): string {
  const t = localizedBranch(branch, lang)
  return `${t.name}${t.address && !t.name.includes(t.address) ? ` — ${t.address}` : ''}`.replace(/\s+/g, ' ').trim()
}
/** One tile of the multi-chain card's brand strip: a brand's own offer, its name and how many branches honour the voucher. */
export interface BrandIndexEntry { offerId: string; name: string; nameTranslations?: unknown; logoUrl: string; branchCount: number; photo?: boolean; /** A hotel's booking channel, so a tile built from the live index says the same as the hotel's own page. */ bookingChannel?: 'raayonit' | 'direct' | 'mixed' }

export const MAX_OFFER_BRANCHES = 150
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

function parseBranchI18n(raw: unknown): BranchI18n | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const out: BranchI18n = {}
  for (const lang of ['en', 'ru', 'fr', 'es'] as const) {
    const t = (raw as Record<string, Record<string, unknown> | undefined>)[lang]
    if (t && str(t.name)) out[lang] = { name: str(t.name), city: str(t.city), address: str(t.address) }
  }
  return Object.keys(out).length > 0 ? out : undefined
}

/**
 * The branches of an offer as stored. When the offer's Hebrew brand name is known, each branch is read the way the sync writes it today: the name
 * carries the brand's commercial name, the street is a street ("54 Etzel St, Tel Aviv"), and no raw transliteration or stray quote survives. That makes
 * a card written by an older sync read cleanly at once (web and the Expo app share this parser); a branch with no Hebrew text is left as stored.
 */
export function parseBranches(raw: unknown, brandHe?: string, noteTranslations?: unknown): OfferBranch[] {
  if (!Array.isArray(raw)) return []
  const out: OfferBranch[] = []
  for (const r of raw.slice(0, MAX_OFFER_BRANCHES)) {
    const b = r as Record<string, unknown> | null
    const name = str(b?.name)
    if (!name) continue
    const stored = parseBranchI18n(b?.i18n)
    const base = { name, city: str(b?.city), address: str(b?.address) }
    const hebrew = /[א-ת]/.test(`${base.name}${base.city}${base.address}`)
    const he = hebrew ? localizeBranch(base, brandHe, 'he') : base
    const i18n = hebrew ? branchI18n(base, brandHe) : stored
    const note = typeof b?.note === 'string' ? b.note.trim() : ''
    const noteSet = note && noteTranslations && typeof noteTranslations === 'object' ? (noteTranslations as Record<string, Record<string, unknown> | undefined>)[noteKey(note)] : undefined
    const noteI18n = noteSet ? Object.fromEntries(NOTE_LANGS.flatMap((l) => (typeof noteSet[l] === 'string' && (noteSet[l] as string).trim() ? [[l, (noteSet[l] as string).trim()]] : []))) : {}
    out.push({ ...(note ? { note } : {}), ...(Object.keys(noteI18n).length > 0 ? { noteI18n } : {}), name: he.name, city: he.city, address: he.address, ...(typeof b?.lat === 'number' && typeof b?.lng === 'number' && Number.isFinite(b.lat) && Number.isFinite(b.lng) ? { lat: b.lat, lng: b.lng } : {}), phone: str(b?.phone), kosher: b?.kosher === true, ...(b?.kosher === true ? { kosherLevel: kosherLevelOf(b)! } : {}), ...(b?.bookingChannel === 'raayonit' || b?.bookingChannel === 'direct' ? { bookingChannel: b.bookingChannel } : {}), ...(i18n ? { i18n } : {}) })
  }
  return out
}

export function parseBrandIndex(raw: unknown): BrandIndexEntry[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((r) => {
    const b = r as Record<string, unknown> | null
    const offerId = str(b?.offerId), name = str(b?.name)
    return offerId && name ? [{ offerId, name, nameTranslations: b?.nameTranslations, logoUrl: relocateBundledImage(str(b?.logoUrl)), branchCount: Number(b?.branchCount) || 0, ...(b?.photo === true ? { photo: true } : {}), ...(b?.bookingChannel === 'raayonit' || b?.bookingChannel === 'direct' || b?.bookingChannel === 'mixed' ? { bookingChannel: b.bookingChannel } : {}) }] : []
  })
}

/** A Raayonit single-venue card's address snapshot, each non-Hebrew line rebuilt from its Hebrew text with the same street rules as the branches. Other places are returned as they are. */
export function cleanPlaceSnapshot(place: PlaceSnapshot | null): PlaceSnapshot | null {
  if (!place || !place.placeId.startsWith('raayonit:')) return place
  const fix = (name: LocalizedName): LocalizedName => {
    const he = name.he
    if (!he || !/[א-ת]/.test(he)) return name
    const out: LocalizedName = { ...name, he: localizeAddress(he, 'he') }
    for (const lang of ['en', 'ru', 'fr', 'es'] as const) if (name[lang] !== undefined) out[lang] = localizeAddress(he, lang)
    return out
  }
  return { ...place, formatted: fix(place.formatted), short: fix(place.short) }
}
