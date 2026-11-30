// The location filter on Home and Perks: "Near me" within 5 / 15 / 25 km of the member's position, or a region or city picked by
// hand. An offer is placed by its closest branch (the branches' cities, or its own address), so a chain with a branch nearby
// shows up with that branch's distance. A multi-chain pass belongs to no place and always stays. Pure; shared with the Expo app.
import { ISRAEL_CITY_COORDS, cityLabel, type RegionId } from '../israelCities'
import { formatDistance, haversineDistanceKm, type Coordinates } from '../geo'
import { cityInText, resolveBranchPlace } from '../branchPlace'
import type { Lang } from '../i18n/translations'
import type { OfferDocument } from '../firebase/offers'

export const RADII_KM = [5, 15, 25] as const
export type RadiusKm = (typeof RADII_KM)[number]
export const DEFAULT_RADIUS_KM: RadiusKm = 5

export type LocationFilter =
  | { kind: 'gps'; coords: Coordinates; radiusKm: RadiusKm }
  | { kind: 'area'; region: RegionId | null; city: string | null }

type Placed = Pick<OfferDocument, 'geo' | 'perkScope' | 'branches'> & Partial<Pick<OfferDocument, 'isNationwide' | 'fulfillmentType' | 'city' | 'participatingPlaces'>>

export interface OfferPlace extends Coordinates {
  /** Hebrew name of the city the point is in ('' when unknown); shown in the reader's language by `cityLabel`. */
  city: string
}

/**
 * Everywhere the offer can be redeemed that we can place, with the city of each: its own address, every branch (stored position, city,
 * mall or any known city in its address, name or translated text) and every picked participating place. Resolved offline.
 * Two points a few metres apart count once.
 */
export function offerPlaces(offer: Placed): OfferPlace[] {
  // An offer document is replaced, never edited in place, so its places are worked out once.
  const hit = placesCache.get(offer)
  if (hit) return hit
  const out = computePlaces(offer)
  placesCache.set(offer, out)
  return out
}

const placesCache = new WeakMap<object, OfferPlace[]>()

function computePlaces(offer: Placed): OfferPlace[] {
  const out: OfferPlace[] = []
  const seen = new Set<string>()
  const add = (p: OfferPlace) => {
    const key = `${p.lat.toFixed(3)},${p.lng.toFixed(3)}`
    if (!seen.has(key)) { seen.add(key); out.push(p) }
  }
  const ownCity = offer.city?.he?.trim() ?? ''
  if (offer.geo) add({ lat: offer.geo.lat, lng: offer.geo.lng, city: ownCity || cityInText(offer.city?.en ?? '') || '' })
  for (const place of offer.participatingPlaces ?? []) {
    const city = resolveBranchPlace({ name: place.names.he ?? place.names.en, address: place.address?.he ?? place.address?.en, lat: place.lat, lng: place.lng })?.city ?? ''
    add({ lat: place.lat, lng: place.lng, city })
  }
  for (const b of offer.branches ?? []) {
    const at = resolveBranchPlace(b)
    if (at) add({ lat: at.lat, lng: at.lng, city: at.city })
  }
  // An offer that lists no placeable branch can still sit in the city it names itself.
  if (out.length === 0 && ownCity && ISRAEL_CITY_COORDS[ownCity]) add({ lat: ISRAEL_CITY_COORDS[ownCity]!.lat, lng: ISRAEL_CITY_COORDS[ownCity]!.lng, city: ownCity })
  return out
}

/** Everywhere the offer can be redeemed that we can place (see `offerPlaces`). */
export function offerPoints(offer: Placed): Coordinates[] {
  return offerPlaces(offer).map(({ lat, lng }) => ({ lat, lng }))
}

/** The closest placeable branch to `origin`, with its city, or null when the offer can't be placed (or is a multi-chain pass). */
export function nearestPlace(offer: Placed, origin: Coordinates): { km: number; city: string } | null {
  if (offer.perkScope === 'multi_chain') return null
  let best: { km: number; city: string } | null = null
  for (const p of offerPlaces(offer)) {
    const km = haversineDistanceKm(origin, p)
    if (!best || km < best.km) best = { km, city: p.city }
  }
  return best
}

/**
 * The line under a card for a position filter: the closest branch's city and its distance ("Givatayim", "1 km"), with the same
 * floor as the badge (never closer than 1 km for a city-level placement). Null for an area filter or when it can't be placed.
 */
export function nearestBranchLabel(offer: Placed, filter: LocationFilter | null, lang: Lang): { city: string; distance: string } | null {
  if (!filter || filter.kind !== 'gps') return null
  const at = nearestPlace(offer, filter.coords)
  if (!at) return null
  const city = at.city ? cityLabel(at.city, lang) : ''
  const distance = formatDistance(offer.geo ? at.km : Math.max(at.km, 1), lang)
  // The same object while city and distance are unchanged, so a memoised card is not re-rendered by a new one.
  const key = `${city}|${distance}`
  const kept = labelCache.get(key)
  if (kept) return kept
  const label = { city, distance }
  if (labelCache.size > 500) labelCache.clear()
  labelCache.set(key, label)
  return label
}

const labelCache = new Map<string, { city: string; distance: string }>()

/** Kilometres to the closest place the offer works at, or null when it can't be placed (or is a multi-chain pass). */
export function closestKm(offer: Placed, origin: Coordinates): number | null {
  if (offer.perkScope === 'multi_chain') return null
  const km = offerPoints(offer).map((p) => haversineDistanceKm(origin, p))
  return km.length ? Math.min(...km) : null
}

/** Where an area filter looks: the picked city's centre, or every city of the picked region. */
export function areaCenters(filter: Extract<LocationFilter, { kind: 'area' }>): Coordinates[] {
  if (filter.city) { const c = ISRAEL_CITY_COORDS[filter.city]; return c ? [{ lat: c.lat, lng: c.lng }] : [] }
  return Object.values(ISRAEL_CITY_COORDS).filter((c) => c.region === filter.region).map((c) => ({ lat: c.lat, lng: c.lng }))
}

/** Whether two Hebrew city names are the same place (alternate spellings share one position). */
const sameCity = (a: string, b: string): boolean => {
  if (a === b) return true
  const x = ISRAEL_CITY_COORDS[a], y = ISRAEL_CITY_COORDS[b]
  return !!x && !!y && x.lat === y.lat && x.lng === y.lng
}

/** A point we only know by position (no city): the picked city's centre is within this far, or, for a region, the closest known city is in it. */
const UNNAMED_POINT_REACH_KM = 3

/**
 * An area filter answers by where each branch IS, not by how near it is: a picked city holds the branches in that city (Givatayim is not
 * Tel Aviv), a picked region the branches in cities of that region. A point with no city (an address with only coordinates) is placed by its position.
 */
function placeInArea(place: OfferPlace, filter: Extract<LocationFilter, { kind: 'area' }>): boolean {
  if (filter.city) {
    if (place.city) return sameCity(place.city, filter.city)
    const c = ISRAEL_CITY_COORDS[filter.city]
    return !!c && haversineDistanceKm(c, place) <= UNNAMED_POINT_REACH_KM
  }
  if (place.city) return ISRAEL_CITY_COORDS[place.city]?.region === filter.region
  let best: { km: number; region: RegionId } | null = null
  for (const c of Object.values(ISRAEL_CITY_COORDS)) {
    const km = haversineDistanceKm(c, place)
    if (!best || km < best.km) best = { km, region: c.region }
  }
  return !!best && best.km <= UNNAMED_POINT_REACH_KM * 2 && best.region === filter.region
}

export function matchesLocation(offer: Placed, filter: LocationFilter): boolean {
  if (offer.perkScope === 'multi_chain') return true
  if (filter.kind === 'gps') {
    const km = closestKm(offer, filter.coords)
    return km !== null && km <= filter.radiusKm
  }
  return offerPlaces(offer).some((p) => placeInArea(p, filter))
}

export function applyLocationFilter<T extends Placed>(offers: readonly T[], filter: LocationFilter | null): T[] {
  return filter ? offers.filter((o) => matchesLocation(o, filter)) : [...offers]
}

/** Nearest first for a position filter (offers that can't be placed keep their order, after); unchanged for an area. */
export function sortByLocation<T extends Placed>(offers: readonly T[], filter: LocationFilter | null): T[] {
  if (!filter || filter.kind !== 'gps') return [...offers]
  return offers
    .map((offer, index) => ({ offer, index, km: closestKm(offer, filter.coords) }))
    .sort((a, b) => (a.km === null ? 1 : 0) - (b.km === null ? 1 : 0) || (a.km ?? 0) - (b.km ?? 0) || a.index - b.index)
    .map((x) => x.offer)
}

/** The distance badge: only for a position filter, and never closer than 1 km for a city-level placement. */
export function badgeKm(offer: Placed, filter: LocationFilter | null): number | null {
  if (!filter || filter.kind !== 'gps') return null
  const km = closestKm(offer, filter.coords)
  if (km === null) return null
  return offer.geo ? km : Math.max(km, 1)
}

/**
 * A nationwide or Raayonit chain with no branch we can place (no address, no branch city): a location filter can't judge it,
 * so it is listed apart ("More nationwide chains") rather than dropped. A multi-chain pass is not one: it always stays.
 */
export function isUnmappedNationwideChain(offer: Placed): boolean {
  if (offer.perkScope === 'multi_chain') return false
  return (offer.isNationwide === true || offer.fulfillmentType === 'raayonit_pool') && offerPoints(offer).length === 0
}

/** Under a location filter: what matches it by place (`nearby`), and the unplaceable nationwide chains (`nationwide`). Without a filter, everything is `nearby`. */
export function partitionByLocation<T extends Placed>(offers: readonly T[], filter: LocationFilter | null): { nearby: T[]; nationwide: T[] } {
  if (!filter) return { nearby: [...offers], nationwide: [] }
  const nearby: T[] = []
  const nationwide: T[] = []
  for (const offer of offers) {
    if (matchesLocation(offer, filter)) nearby.push(offer)
    else if (isUnmappedNationwideChain(offer)) nationwide.push(offer)
  }
  return { nearby, nationwide }
}

/** Nearby and nationwide together, nearby first: what a list under a location filter shows. */
export function applyLocationFilterWithNationwide<T extends Placed>(offers: readonly T[], filter: LocationFilter | null): T[] {
  const { nearby, nationwide } = partitionByLocation(offers, filter)
  return [...nearby, ...nationwide]
}
