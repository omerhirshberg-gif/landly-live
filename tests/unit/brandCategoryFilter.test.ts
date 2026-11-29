import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { brandCategories, brandCategoryMap, brandMatchesQuery, filterBrands, validBrandCategory } from '@/lib/offers/brandCategoryFilter'
import { clearBrandSheet, readBrandSheet, rememberBrandSheet } from '@/lib/offers/brandSheetMemory'
import { clearFindBusiness, readFindBusiness, rememberFindBusiness } from '@/lib/offers/findBusinessMemory'
import { clearBrandSheetTicket, peekBrandSheetTicket, rememberBrandSheetTicket } from '../../landly-mobile/src/lib/brandSheetMemory'
import { clearFindBusinessTicket, peekFindBusinessTicket } from '../../landly-mobile/src/lib/findBusinessMemory'

const offer = (id: string, raayonitCategory: string, extra: string[] = []) => ({ id, fulfillmentType: 'raayonit_pool', raayonitCategory, raayonitCategories: [raayonitCategory, ...extra], sourceKey: `raayonit:${id}`, brandName: id })
const OFFERS = [offer('pz', 'pizza-story'), offer('cc', 'cafe-cafe'), offer('br', 'hotels'), offer('mb', 'cafes-restaurants', ['networks']), { id: 'x', fulfillmentType: 'landly' }]
const brand = (offerId: string, label: string, name = label) => ({ offerId, name, label, logoUrl: '', branchCount: 1 })
const BRANDS = [brand('pz', 'Pizza Story'), brand('cc', 'Café Café'), brand('br', 'BROWN Hotels'), brand('mb', 'Max Brenner'), brand('zz', 'Unlisted')]
const map = brandCategoryMap(OFFERS as never)
const ids = (rows: { offerId: string }[]) => rows.map((r) => r.offerId)

describe('"Search brands" sheet: category pills + search', () => {
  it('maps only Raayonit offers, each to every section it is listed under', () => {
    expect(map.has('x')).toBe(false)
    expect(map.get('mb')).toEqual(['cafes-restaurants', 'networks'])
  })
  it('offers only categories that have a brand, in Raayonit\'s order', () => {
    expect(brandCategories(BRANDS, map)).toEqual(['cafes-restaurants', 'cafe-cafe', 'pizza-story', 'hotels', 'networks'])
    expect(brandCategories([brand('pz', 'Pizza Story')], map)).toEqual(['pizza-story'])
  })
  it('filters by category, a brand in two sections appearing under each', () => {
    expect(ids(filterBrands(BRANDS, 'hotels', '', map))).toEqual(['br'])
    expect(ids(filterBrands(BRANDS, 'networks', '', map))).toEqual(['mb'])
    expect(ids(filterBrands(BRANDS, 'all', '', map))).toHaveLength(5)
  })
  it('combines the category with the search', () => {
    expect(ids(filterBrands(BRANDS, 'cafes-restaurants', 'max', map))).toEqual(['mb'])
    expect(ids(filterBrands(BRANDS, 'hotels', 'max', map))).toEqual([])
    expect(ids(filterBrands(BRANDS, 'all', 'CAFÉ', map))).toEqual(['cc'])
  })
  it('matches the stored Hebrew name as well as the label', () => {
    expect(brandMatchesQuery({ label: 'Pizza Story', name: 'פיצה סטורי' }, 'סטורי')).toBe(true)
  })
  it('keeps a remembered category only while it still lists a brand', () => {
    const cats = brandCategories(BRANDS, map)
    expect(validBrandCategory('hotels', cats)).toBe('hotels')
    expect(validBrandCategory('spa', cats)).toBe('all')
    expect(validBrandCategory(undefined, cats)).toBe('all')
  })
})

describe('"Search brands" sheet: restoring across a trip into a brand', () => {
  const NOW = 1_700_000_000_000
  beforeEach(() => {
    const store = new Map<string, string>()
    vi.stubGlobal('sessionStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) })
    vi.stubGlobal('performance', { getEntriesByType: () => [{ type: 'back_forward' }], timeOrigin: 1 })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('web: restores the pill and search for the same voucher; X / backdrop / Escape clears', () => {
    rememberBrandSheet({ voucherId: 'v1', categoryId: 'hotels', query: 'bro' }, NOW)
    expect(readBrandSheet('v1', NOW + 1_000)).toMatchObject({ categoryId: 'hotels', query: 'bro' })
    expect(readBrandSheet('v2', NOW + 1_000)).toBeNull()
    clearBrandSheet()
    expect(readBrandSheet('v1', NOW)).toBeNull()
  })
  it('web: the two sheets keep separate tickets', () => {
    rememberBrandSheet({ voucherId: 'v1', categoryId: 'hotels', query: '' }, NOW)
    expect(readFindBusiness('v1', NOW)).toBeNull()
    rememberFindBusiness({ voucherId: 'v1', categoryId: 'spa', query: '' }, NOW)
    clearFindBusiness()
    expect(readBrandSheet('v1', NOW)).not.toBeNull()
  })
  it('native: in-memory ticket per sheet', () => {
    rememberBrandSheetTicket('v1', 'hotels', 'bro', NOW)
    expect(peekBrandSheetTicket('v1', NOW + 1_000)).toMatchObject({ categoryId: 'hotels', query: 'bro' })
    expect(peekFindBusinessTicket('v1', NOW)).toBeNull()
    clearBrandSheetTicket(); clearFindBusinessTicket()
    expect(peekBrandSheetTicket('v1', NOW)).toBeNull()
  })
})
