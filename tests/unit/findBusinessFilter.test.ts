import { describe, expect, it } from 'vitest'
import { filterFindBusiness, indexFindBusiness, validFindBusinessCategory } from '@/lib/offers/findBusinessFilter'
import { normalizeQuery } from '@/lib/perks/perksFilter'
import { raayonitCategoryShortName } from '@/lib/offers/raayonitCategories'

const chain = (id: string, brandName: string, raayonitCategory: string, raayonitCategories?: string[]) =>
  ({ id, brandName, title: brandName, fulfillmentType: 'raayonit_pool', category: 'Restaurants and Cafes', businessName: brandName, branches: [], perkScope: 'single_business', raayonitCategory, raayonitCategories: raayonitCategories ?? [raayonitCategory], sourceKey: `raayonit:${id}` }) as never
const CHAINS = [
  chain('a', 'Max Brenner', 'cafes-restaurants', ['cafes-restaurants', 'networks']),
  chain('b', 'Cafe Nola', 'cafes-restaurants'),
  chain('c', 'Herbert Samuel', 'chef-restaurants'),
  chain('d', 'Holmes Place', 'spa'),
]
const t = (k: string) => k
const names = (list: { brandName?: string }[]) => list.map((o) => o.brandName)
const run = (index: ReturnType<typeof indexFindBusiness>, category: Parameters<typeof filterFindBusiness>[1], query: string) =>
  names(filterFindBusiness(index, category, normalizeQuery(query), t as never, 'en'))

describe('Find your business: category pills + search', () => {
  const index = indexFindBusiness(CHAINS, 'en')

  it('offers only the categories that list a business, in Raayonit\'s order (hides the empty ones)', () => {
    expect(index.categories).toEqual(['chef-restaurants', 'cafes-restaurants', 'spa', 'networks'])
  })
  it('"all" lists every business once', () => {
    expect(run(index, 'all', '')).toHaveLength(4)
  })
  it('a category lists its businesses, and a business in two sections appears under each', () => {
    expect(run(index, 'cafes-restaurants', '')).toEqual(['Cafe Nola', 'Max Brenner'])
    expect(run(index, 'networks', '')).toEqual(['Max Brenner'])
    expect(run(index, 'spa', '')).toEqual(['Holmes Place'])
  })
  it('combines the category with the live search', () => {
    expect(run(index, 'cafes-restaurants', 'nola')).toEqual(['Cafe Nola'])
    expect(run(index, 'cafes-restaurants', 'holmes')).toEqual([])
    expect(run(index, 'all', 'holmes')).toEqual(['Holmes Place'])
  })
  it('ignores multi-chain passes (only chains are listed)', () => {
    const withPass = indexFindBusiness([...CHAINS, { ...(CHAINS[0] as object), id: 'z', perkScope: 'multi_chain' } as never], 'en')
    expect(withPass.all).toHaveLength(4)
  })
  it('keeps a remembered category only while it still lists a business', () => {
    expect(validFindBusinessCategory('spa', index)).toBe('spa')
    expect(validFindBusinessCategory('hotels', index)).toBe('all')
    expect(validFindBusinessCategory('nonsense', index)).toBe('all')
    expect(validFindBusinessCategory(undefined, index)).toBe('all')
  })
  it('labels the pills with the short name where one exists, in every language', () => {
    expect(raayonitCategoryShortName('cafe-cafe', 'he')).toBe('קפה קפה')
    expect(raayonitCategoryShortName('spa', 'fr')).toBe('Spa')
    expect(raayonitCategoryShortName('chef-restaurants', 'he')).toBe('מסעדות שף')
  })
})
