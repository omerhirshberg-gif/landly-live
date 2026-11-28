import { describe, expect, it } from 'vitest'
import { CATEGORY_TILES } from '@/lib/categories'
import type { OfferDocument } from '@/lib/firebase/offers'
import { chainsInLandlyCategory, landlyCategoryForIds, LANDLY_TO_RAAYONIT, parseLandlyScope, parseRaayonitScope, raayonitIdsFor, raayonitLandlyHref, raayonitScopeHref, raayonitTargetFor } from '@/lib/offers/landlyRaayonitCategories'
import { RAAYONIT_CATEGORY_IDS, raayonitCategoryName, raayonitCategoryShortName } from '@/lib/offers/raayonitCategories'

const chain = (id: string, raayonitCategory: string): OfferDocument => ({ id, fulfillmentType: 'raayonit_pool', perkScope: 'single_merchant', brandName: id, raayonitCategory }) as unknown as OfferDocument

describe('GoLandly -> Raayonit category mapping', () => {
  it('only maps real GoLandly categories to real Raayonit categories', () => {
    const landly = CATEGORY_TILES.map((t) => t.category as string)
    for (const [key, ids] of Object.entries(LANDLY_TO_RAAYONIT)) {
      expect(landly).toContain(key)
      for (const id of ids) expect(RAAYONIT_CATEGORY_IDS).toContain(id)
    }
  })
  it('has no match for categories Raayonit does not cover', () => {
    expect(raayonitIdsFor('Sport and Fitness')).toEqual([])
  })
  it('round-trips a scope through the hub link', () => {
    const ids = raayonitIdsFor('Pampering Bundles')
    const href = raayonitScopeHref(ids)
    expect(parseRaayonitScope(new URL(href, 'https://x.test').searchParams.get('category'))).toEqual([...ids])
    expect(landlyCategoryForIds(ids)).toBe('Pampering Bundles')
  })
  it('drops unknown ids and duplicates', () => {
    expect(parseRaayonitScope('spa, nope ,spa,hotels')).toEqual(['spa', 'hotels'])
    expect(parseRaayonitScope(undefined)).toEqual([])
  })
})

describe('raayonitTargetFor (brand-level)', () => {
  const brand = (id: string, category: string, raayonitCategory: string): OfferDocument => ({ ...chain(id, raayonitCategory), category }) as OfferDocument
  const chains = [
    brand('mango', 'Fashion and Shopping', 'networks'),
    brand('fox', 'Fashion and Shopping', 'networks'),
    brand('holmes', 'Pampering Bundles', 'spa'),
    brand('mila', 'Pampering Bundles', 'spa'),
    brand('gadgets', 'Home and Furnishing', 'luggage-gadgets-home'),
    brand('cafe', 'Restaurants and Cafes', 'cafes-restaurants'),
  ]
  it('counts only the businesses whose own category is the tapped one', () => {
    expect(raayonitTargetFor(chains, 'Fashion and Shopping')).toEqual({ ids: [], count: 2, matched: true, landly: 'Fashion and Shopping' })
    expect(raayonitTargetFor(chains, 'Pampering Bundles')).toMatchObject({ matched: true, count: 2 })
  })
  it('Perks -> Fashion lists exactly the fashion stores, Perks -> Spa exactly the spas', () => {
    expect(chainsInLandlyCategory(chains, 'Fashion and Shopping').map((o) => o.id)).toEqual(['mango', 'fox'])
    expect(chainsInLandlyCategory(chains, 'Pampering Bundles').map((o) => o.id)).toEqual(['holmes', 'mila'])
  })
  it('falls back to every business when the category has none', () => {
    expect(raayonitTargetFor(chains, 'Cars and Transport')).toEqual({ ids: [], count: 6, matched: false, landly: null })
  })
  it('round-trips the hub link and rejects an unknown category', () => {
    const href = raayonitLandlyHref('Fashion and Shopping')
    expect(parseLandlyScope(new URL(href, 'https://x.test').searchParams.get('landly'))).toBe('Fashion and Shopping')
    expect(parseLandlyScope('nope')).toBeNull()
    expect(parseLandlyScope(undefined)).toBeNull()
  })
})

describe('short pill labels', () => {
  it('shortens the long names in every language and never lengthens one', () => {
    for (const lang of ['en', 'he', 'ru', 'fr', 'es']) {
      for (const id of RAAYONIT_CATEGORY_IDS) {
        expect(raayonitCategoryShortName(id, lang).length).toBeLessThanOrEqual(raayonitCategoryName(id, lang).length)
      }
    }
    expect(raayonitCategoryShortName('basher', 'en')).toBe('Basher Fromagerie')
  })
})
