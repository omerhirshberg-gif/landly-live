// "Find your business" on a pass: the category pills and the search combined (web: components/member/FindBusinessDialog.tsx,
// native: landly-mobile/src/components/FindBusinessSheet.tsx). Pure and client-safe, so both surfaces and the tests share one rule.
import type { OfferDocument } from '../firebase/offers'
import type { TranslationKey } from '../i18n/translations'
import { chainsByCategory } from './discoverTab'
import type { RaayonitCategoryId } from './raayonitCategories'
import { chainMatchesSearch } from './raayonitRegions'

export type FindBusinessCategory = RaayonitCategoryId | 'all'
type Translate = (key: TranslationKey) => string

export interface FindBusinessIndex {
  /** Every chain once, grouped by its primary category (the list's order with no category chosen). */
  all: OfferDocument[]
  /** Raayonit's categories that list at least one chain, in Raayonit's order (a category with none is never offered). */
  categories: RaayonitCategoryId[]
  /** Each category's chains, a business listed in several sections appearing under each of them. */
  byCategory: Map<RaayonitCategoryId, OfferDocument[]>
}

export function indexFindBusiness(chains: readonly OfferDocument[], lang: string): FindBusinessIndex {
  const membership = chainsByCategory(chains, lang, { membership: true })
  return {
    all: chainsByCategory(chains, lang).flatMap((g) => g.offers),
    categories: membership.map((g) => g.id),
    byCategory: new Map(membership.map((g) => [g.id, g.offers])),
  }
}

/** The category kept only while it still lists a business, else 'all' (a remembered pill from a list that has since changed). */
export const validFindBusinessCategory = (value: unknown, index: FindBusinessIndex): FindBusinessCategory =>
  typeof value === 'string' && index.byCategory.has(value as RaayonitCategoryId) ? (value as RaayonitCategoryId) : 'all'

/** The businesses in the chosen category that match the search. */
export function filterFindBusiness(index: FindBusinessIndex, category: FindBusinessCategory, normalizedQuery: string, t: Translate, lang: string): OfferDocument[] {
  const base = category === 'all' ? index.all : index.byCategory.get(category) ?? []
  return base.filter((o) => chainMatchesSearch(o, normalizedQuery, t, lang))
}
