// Which Raayonit categories answer each GoLandly category: a category with no direct deal yet points members at the businesses that accept the
// Raayonit Card today. Pure and shared by the website and the Expo app; counts come from the live offers, so DEV and PROD stay consistent.
import type { OfferDocument } from '../firebase/offers'
import { isChain } from './discoverTab'
import { RAAYONIT_HUB } from './offerRoutes'
import { BUSINESS_CATEGORIES } from '../categories'
import { isRaayonitCategoryId, type RaayonitCategoryId } from './raayonitCategories'

/** GoLandly category -> Raayonit categories. Categories with no counterpart are left out on purpose (the fallback is every business). */
export const LANDLY_TO_RAAYONIT: Readonly<Record<string, readonly RaayonitCategoryId[]>> = {
  'Restaurants and Cafes': ['cafes-restaurants', 'cafe-cafe', 'pizza-agvania', 'pizza-story', 'biscotti', 'mr-pretzels', 'all-tastes', 'basher'],
  'Chef Restaurants': ['chef-restaurants'],
  'Attractions and Tours': ['attractions', 'cinemas'],
  'Fashion and Shopping': ['luggage-gadgets-home', 'jewelry'],
  'Israel and Global Tourism': ['hotels', 'soldier-traveler'],
  'Pampering Bundles': ['spa', 'hotels'],
  'Beauty and Skincare': ['beauty-lifestyle', 'spa'],
  'Home and Furnishing': ['luggage-gadgets-home'],
}

export const raayonitIdsFor = (landlyCategory: string): readonly RaayonitCategoryId[] => LANDLY_TO_RAAYONIT[landlyCategory] ?? []

/** `?category=` on the Raayonit hub: one id, or several separated by commas. Unknown ids are dropped. */
export const parseRaayonitScope = (raw: string | null | undefined): RaayonitCategoryId[] =>
  [...new Set((raw ?? '').split(',').map((s) => s.trim()).filter(isRaayonitCategoryId))]

/** The hub link for a list of categories (a single id is the hub's ordinary category link). */
export const raayonitScopeHref = (ids: readonly RaayonitCategoryId[]): string => (ids.length ? `${RAAYONIT_HUB}?category=${encodeURIComponent(ids.join(','))}` : RAAYONIT_HUB)

/** The GoLandly category whose mapping is exactly these ids (to name the hub's scope), or null. */
export function landlyCategoryForIds(ids: readonly RaayonitCategoryId[]): string | null {
  const key = [...ids].sort().join()
  return Object.keys(LANDLY_TO_RAAYONIT).find((c) => [...LANDLY_TO_RAAYONIT[c]].sort().join() === key) ?? null
}

/** `?landly=` on the Raayonit hub: one GoLandly category, kept only when it is a real one. */
export const parseLandlyScope = (raw: string | null | undefined): string | null => ((BUSINESS_CATEGORIES as readonly string[]).includes(raw ?? '') ? (raw as string) : null)

/** The hub link that lists exactly the businesses whose own GoLandly category this is (a brand-level scope, not a set of Raayonit sections). */
export const raayonitLandlyHref = (landlyCategory: string): string => `${RAAYONIT_HUB}?landly=${encodeURIComponent(landlyCategory)}`

/** The chains whose own GoLandly category is this one (Fashion lists fashion stores, Spa lists spas). */
export const chainsInLandlyCategory = <T extends Pick<OfferDocument, 'category'>>(chains: readonly T[], landlyCategory: string): T[] => chains.filter((o) => o.category === landlyCategory)

/**
 * How many distinct chains a GoLandly category holds on the Raayonit Card, and the scope to open: the businesses of exactly that category
 * (by each brand's own category, so a spa chain never shows under Fashion and gadgets never show under Fashion either), else every business.
 */
export function raayonitTargetFor(chains: readonly OfferDocument[], landlyCategory: string, _lang = 'en'): { ids: RaayonitCategoryId[]; count: number; matched: boolean; landly: string | null } {
  void _lang
  const hit = chainsInLandlyCategory(chains.filter(isChain), landlyCategory)
  if (hit.length > 0) return { ids: [], count: new Set(hit.map((o) => o.id)).size, matched: true, landly: landlyCategory }
  return { ids: [], count: new Set(chains.filter(isChain).map((o) => o.id)).size, matched: false, landly: null }
}
