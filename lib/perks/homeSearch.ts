import type { OfferDocument } from '../firebase/offers'
import { chainMatchesSearch } from '../offers/raayonitRegions'
import { isChain, landlyOffers } from '../offers/discoverTab'
import { applyLocationFilter, partitionByLocation, sortByLocation, type LocationFilter } from './locationFilter'
import { normalizeQuery, offerMatchesSearch } from './perksFilter'
import { matchRaayonitChains } from './raayonitReferral'

// What a search typed on Home shows (web: components/home/HomeSearchResults.tsx, Expo: landly-mobile/src/components/HomeSearchResults.tsx): GoLandly's own
// perks that match, then the Raayonit Card businesses that match ("Via Raayonit Card"). Every list obeys the active location filter (Near me radius, or a
// picked city or region): a Raayonit business is placed by its branches and sorted closest-branch first; one with no placeable branch can't be judged by a location,
// so it is listed apart as a nationwide chain. Pure and shared.

type Translate = (key: Parameters<NonNullable<Parameters<typeof offerMatchesSearch>[2]>>[0]) => string

export interface HomeSearchResults {
  /** Matching GoLandly perks, nearest first under a position filter. */
  direct: OfferDocument[]
  /** Matching Raayonit businesses with a branch in the area (or all of them with no location filter), nearest first. */
  raayonit: OfferDocument[]
  /** Matching Raayonit businesses no location can judge (no branch we can place), shown apart under a location filter. */
  nationwide: OfferDocument[]
}

/** `null` while the query is empty (Home shows its usual rails). */
export function searchHome(offers: readonly OfferDocument[], query: string, filter: LocationFilter | null, t: Translate, lang: string): HomeSearchResults | null {
  const normalized = normalizeQuery(query)
  if (!normalized) return null
  const direct = sortByLocation(applyLocationFilter(landlyOffers(offers), filter).filter((o) => offerMatchesSearch(o, normalized, t, lang)), filter)
  const chains = offers.filter(isChain)
  // A name in any stored language (loose: apostrophes and punctuation do not matter), or the hub's own match (title, category, a branch's city).
  const loose = new Set(matchRaayonitChains(chains, query).map((o) => o.id))
  const matching = chains.filter((o) => loose.has(o.id) || chainMatchesSearch(o, normalized, t, lang))
  const { nearby, nationwide } = partitionByLocation(matching, filter)
  return { direct, raayonit: sortByLocation(nearby, filter), nationwide }
}
