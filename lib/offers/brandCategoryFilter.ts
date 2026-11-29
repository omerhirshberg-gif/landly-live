// The brand strip's "Search brands" sheet: Raayonit category pills combined with the search (web: components/offers/BrandStrip.tsx,
// native: landly-mobile/src/components/BrandStrip.tsx). A brand entry is the live offer's tile, so its categories come from the offer itself
// (every section Raayonit lists it under, via raayonitCategoriesOf): nothing is stored on the pass, and DEV and PROD read the same rule.
import type { BrandIndexEntry } from './branches'
import { RAAYONIT_CATEGORY_IDS, raayonitCategoriesOf, type RaayonitCategoryId } from './raayonitCategories'

export type BrandCategory = RaayonitCategoryId | 'all'
type Named = BrandIndexEntry & { label: string }

/** Offer id -> the Raayonit categories the offer is listed under, for the offers that belong to one. */
export function brandCategoryMap(offers: readonly { id: string; fulfillmentType?: unknown; raayonitCategory?: unknown; raayonitCategories?: unknown; sourceKey?: unknown; brandName?: unknown }[] | null | undefined): Map<string, RaayonitCategoryId[]> {
  const map = new Map<string, RaayonitCategoryId[]>()
  for (const o of offers ?? []) if (o.fulfillmentType === 'raayonit_pool') map.set(o.id, raayonitCategoriesOf(o))
  return map
}

/** The categories at least one of the brands is listed under, in Raayonit's order (a category with no brand is never offered). */
export function brandCategories(entries: readonly Pick<BrandIndexEntry, 'offerId'>[], categoryOf: ReadonlyMap<string, readonly RaayonitCategoryId[]>): RaayonitCategoryId[] {
  const present = new Set<RaayonitCategoryId>()
  for (const e of entries) for (const id of categoryOf.get(e.offerId) ?? []) present.add(id)
  return RAAYONIT_CATEGORY_IDS.filter((id) => present.has(id))
}

/** The category kept only while it still lists a brand, else 'all'. */
export const validBrandCategory = (value: unknown, categories: readonly RaayonitCategoryId[]): BrandCategory =>
  typeof value === 'string' && (categories as readonly string[]).includes(value) ? (value as RaayonitCategoryId) : 'all'

export const brandMatchesQuery = (e: Pick<Named, 'label' | 'name'>, query: string): boolean => {
  const q = query.trim().toLowerCase()
  return !q || e.label.toLowerCase().includes(q) || e.name.includes(query.trim())
}

/** The brands in the chosen category that match the search. */
export function filterBrands<T extends Named>(entries: readonly T[], category: BrandCategory, query: string, categoryOf: ReadonlyMap<string, readonly RaayonitCategoryId[]>): T[] {
  return entries.filter((e) => (category === 'all' || !!categoryOf.get(e.offerId)?.includes(category)) && brandMatchesQuery(e, query))
}
