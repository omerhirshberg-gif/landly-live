// The Raayonit hub's "Region" filter and the coverage / redemption badges on its venue cards, resolved from data the
// offer already carries (branch cities, the redemption method and modes): no network calls. Pure, shared with Expo.
import { ISRAEL_CITY_COORDS, type RegionId } from '../israelCities'
import { haversineDistanceKm, type Coordinates } from '../geo'
import { nearestPlace, offerPlaces } from '../perks/locationFilter'
import type { OfferDocument } from '../firebase/offers'
import type { TranslationKey } from '../i18n/translations'
import { localizedBranch } from './branches'
import { HOTEL_CHANNEL_LABEL_KEYS, HOTEL_UNKNOWN_CHANNEL_KEY, redemptionChannel, type HotelChannel } from './redemption'
import { RAAYONIT_CATEGORY_NAMES, raayonitCategoriesOf } from './raayonitCategories'
import { foldedIncludes, offerMatchesSearch } from '../perks/perksFilter'

export const RAAYONIT_REGION_FILTERS = ['all', 'center', 'sharon', 'jerusalem', 'north', 'south', 'nationwide', 'online'] as const
export type RaayonitRegionFilter = (typeof RAAYONIT_REGION_FILTERS)[number]

export const RAAYONIT_REGION_LABEL_KEYS: Record<RaayonitRegionFilter, TranslationKey> = {
  all: 'raayonit_filter_all',
  center: 'raayonit_region_center',
  sharon: 'raayonit_region_sharon',
  jerusalem: 'raayonit_region_jerusalem',
  north: 'raayonit_region_north',
  south: 'raayonit_region_south',
  nationwide: 'raayonit_region_nationwide',
  online: 'raayonit_region_online',
}

// The Gift-Zone pills over the app's six regions: Eilat and the Dead Sea belong to the South.
const REGION_OF_FILTER: Partial<Record<RaayonitRegionFilter, readonly RegionId[]>> = {
  center: ['tlv'],
  sharon: ['sharon'],
  jerusalem: ['jer'],
  north: ['north'],
  south: ['south', 'eilat'],
}

/** The Location filter's "Near me": the region of the known city closest to the member's position (Eilat and the Dead Sea count as South). */
export function regionFilterNear(coords: Coordinates): RaayonitRegionFilter {
  let best: { km: number; region: RegionId } | null = null
  for (const city of Object.values(ISRAEL_CITY_COORDS)) {
    const km = haversineDistanceKm(coords, city)
    if (!best || km < best.km) best = { km, region: city.region }
  }
  if (!best) return 'all'
  return (Object.entries(REGION_OF_FILTER).find(([, regions]) => regions?.includes(best.region))?.[0] as RaayonitRegionFilter | undefined) ?? 'all'
}

/** "Near me" shows venues within this many kilometres of the member. */
export const NEAR_ME_RADIUS_KM = 5

/**
 * How far the closest branch is from `origin`, in km, or null when none can be placed. Each branch is placed by the shared resolver
 * (lib/branchPlace.ts: stored position, city, mall, or any known city in its address, name or translations), the same one Home and Perks
 * use, so a branch with an empty city field but an address is not dropped. Online-only venues have no branches.
 */
export function distanceToNearestBranchKm(offer: LocatedSubject, origin: Coordinates): number | null {
  return nearestPlace(offer as Parameters<typeof nearestPlace>[0], origin)?.km ?? null
}

/** The venues within the radius, nearest first. */
export function nearMe<T extends LocatedSubject>(offers: readonly T[], origin: Coordinates, radiusKm = NEAR_ME_RADIUS_KM): T[] {
  return offers
    .map((offer) => ({ offer, km: distanceToNearestBranchKm(offer, origin) }))
    .filter((x): x is { offer: T; km: number } => x.km !== null && x.km <= radiusKm)
    .sort((a, b) => a.km - b.km)
    .map((x) => x.offer)
}

/** A chain spread over this many regions or more counts as nationwide, however its branches are listed. */
export const NATIONWIDE_REGION_COUNT = 4

type Subject = Pick<OfferDocument, 'branches' | 'city' | 'isNationwide' | 'redemptionMethod' | 'redemptionModes'>
type LocatedSubject = Pick<Subject, 'branches' | 'city'> & Partial<Pick<OfferDocument, 'geo' | 'perkScope' | 'participatingPlaces'>>

/** The regions the offer's branches are in, each branch placed by the shared resolver. A branch nothing names a known place for adds nothing, so it is never mislabelled. */
export function offerRegions(offer: LocatedSubject): Set<RegionId> {
  const out = new Set<RegionId>()
  for (const place of offerPlaces({ geo: null, perkScope: undefined, ...offer } as Parameters<typeof offerPlaces>[0])) {
    const region = ISRAEL_CITY_COORDS[place.city]?.region
    if (region) out.add(region)
  }
  return out
}

/** The hub's Filter > Redemption mode: everything, venues redeemed in the branches (in-store or both), or online (online or both). */
export const REDEMPTION_MODE_FILTERS = ['all', 'in_store', 'online'] as const
export type RedemptionModeFilter = (typeof REDEMPTION_MODE_FILTERS)[number]

export const REDEMPTION_MODE_LABEL_KEYS: Record<RedemptionModeFilter, TranslationKey> = {
  all: 'raayonit_mode_all',
  in_store: 'raayonit_mode_in_store',
  online: 'raayonit_region_online',
}

export function matchesRedemptionMode(offer: Pick<Subject, 'redemptionMethod' | 'redemptionModes'>, mode: RedemptionModeFilter): boolean {
  if (mode === 'all') return true
  const channel = redemptionChannel(offer)
  return mode === 'online' ? channel !== 'in_store' : channel !== 'online'
}

export function isOnlineOffer(offer: Pick<Subject, 'redemptionMethod' | 'redemptionModes'>): boolean {
  return offer.redemptionMethod === 'online' || (offer.redemptionModes ?? []).includes('online')
}

export function isNationwideOffer(offer: Pick<Subject, 'branches' | 'city' | 'isNationwide'>): boolean {
  return !!offer.isNationwide || (offer.branches?.length ?? 0) === 0 || offerRegions(offer).size >= NATIONWIDE_REGION_COUNT
}

/** Whether the offer shows under a region pill. `all` keeps everything; a venue with no placeable branch city shows under All and Nationwide only. */
export function matchesRegionFilter(offer: Subject, filter: RaayonitRegionFilter): boolean {
  if (filter === 'all') return true
  if (filter === 'online') return isOnlineOffer(offer)
  if (filter === 'nationwide') return isNationwideOffer(offer)
  const wanted = REGION_OF_FILTER[filter] ?? []
  for (const region of offerRegions(offer)) if (wanted.includes(region)) return true
  return false
}

export type RedemptionBadge = 'online' | 'phone' | 'in_store'

/** The muted redemption badge on a venue card: online, by phone (a booking or phone order), or in the branches only. */
export function redemptionBadge(offer: Pick<Subject, 'redemptionMethod' | 'redemptionModes'>): RedemptionBadge {
  if (offer.redemptionMethod === 'online') return 'online'
  if (offer.redemptionMethod === 'phone_booking' || offer.redemptionMethod === 'advance_booking' || offer.redemptionMethod === 'phone_order') return 'phone'
  return 'in_store'
}

export const REDEMPTION_BADGE_KEYS: Record<RedemptionBadge, TranslationKey> = {
  online: 'raayonit_badge_online',
  phone: 'raayonit_badge_phone',
  in_store: 'raayonit_badge_in_store',
}

/**
 * The label on a venue card (the hub rails, "Show all", every outer tile): a hotel says how to book, exactly as its own page does ("Book via Raayonit",
 * "Book directly with the venue", "Booking varies by property"); every other venue keeps its method's badge ("By phone", "In-store", "Online").
 */
export function redemptionLabelKey(offer: Pick<Subject, 'redemptionMethod' | 'redemptionModes'> & { bookingChannel?: HotelChannel }): TranslationKey {
  if (offer.bookingChannel) return HOTEL_CHANNEL_LABEL_KEYS[offer.bookingChannel]
  // A hotel without its channel yet: 'advance_booking' is the Raayonit-booked method, so it says "Book via Raayonit", as its page does.
  return offer.redemptionMethod === 'advance_booking' ? HOTEL_UNKNOWN_CHANNEL_KEY : REDEMPTION_BADGE_KEYS[redemptionBadge(offer)]
}

// A business card gives its redemption label one line beside "Details", so a hotel's channel reads shorter there than on its offer page.
const CARD_LABEL_KEYS: Partial<Record<TranslationKey, TranslationKey>> = {
  redeem_channel_hotel_raayonit: 'raayonit_card_hotel_raayonit',
  redeem_channel_hotel_direct: 'raayonit_card_hotel_direct',
  redeem_channel_hotel_mixed: 'raayonit_card_hotel_mixed',
}
export function redemptionCardLabelKey(offer: Parameters<typeof redemptionLabelKey>[0]): TranslationKey {
  const key = redemptionLabelKey(offer)
  return CARD_LABEL_KEYS[key] ?? key
}

/** Which regions have at least one venue, for hiding empty pills. `all` is always there. */
export function availableRegionFilters(offers: readonly Subject[]): RaayonitRegionFilter[] {
  return RAAYONIT_REGION_FILTERS.filter((f) => f === 'all' || offers.some((o) => matchesRegionFilter(o, f)))
}

/** The hub's search: the usual name / title / category match, or a city one of the branches is in (as written, or in the reader's language). */
export function chainMatchesSearch(offer: OfferDocument, normalizedQuery: string, t: (key: TranslationKey) => string, lang: string): boolean {
  if (!normalizedQuery) return true
  if (offerMatchesSearch(offer, normalizedQuery, t, lang)) return true
  // Raayonit's own section names, in every language: a card stored under a Latin name ("CaféCafé") is still found by "קפה קפה" or "פיצה סטורי",
  // because Raayonit files it under the section that is named that way.
  if (raayonitCategoriesOf(offer as never).some((id) => Object.values(RAAYONIT_CATEGORY_NAMES[id]).some((name) => foldedIncludes(name, normalizedQuery)))) return true
  return (offer.branches ?? []).some((b) => foldedIncludes(`${b.city} ${localizedBranch(b, lang).city}`, normalizedQuery))
}
