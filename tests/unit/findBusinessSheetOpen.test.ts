import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { filterFindBusiness, indexFindBusiness, validFindBusinessCategory } from '@/lib/offers/findBusinessFilter'
import { RAAYONIT_CATEGORY_IDS, raayonitCategoryName, raayonitCategoryOf, raayonitCategoryShortName } from '@/lib/offers/raayonitCategories'
import { normalizeQuery } from '@/lib/perks/perksFilter'
import { sheetHeightFor, SHEET_MAX, SHEET_MIN } from '../../landly-mobile/src/lib/sheetHeight'

// What the native "Find your business" and "Show all chains" sheets derive on the render that follows `visible` going false -> true:
// the category pills, the rows, and the height. None of it may throw or produce a non-finite style value, whatever the offers hold.
const t = (k: string) => k
const LANGS = ['en', 'he', 'ru', 'fr', 'es'] as const
const read = (p: string) => readFileSync(p, 'utf8')

const raayonit = (i: number, extra: Record<string, unknown> = {}) =>
  ({ id: `r${i}`, title: `Brand ${i}`, businessName: `Brand ${i}`, brandName: `Brand ${i}`, fulfillmentType: 'raayonit_pool', perkScope: 'single_business', category: 'Restaurants and Cafes', branches: [], sourceKey: `raayonit:${i}`, raayonitCategory: RAAYONIT_CATEGORY_IDS[i % RAAYONIT_CATEGORY_IDS.length], ...extra }) as never

describe('Find your business opens on any Raayonit voucher data', () => {
  const realistic = Array.from({ length: 232 }, (_, i) => raayonit(i))
  const hostile = [
    raayonit(900, { raayonitCategory: undefined, raayonitCategories: null }),
    raayonit(901, { raayonitCategory: 'not-a-category', raayonitCategories: ['also-bad', 7, null] }),
    raayonit(902, { businessName: undefined, brandName: undefined, title: undefined }),
    raayonit(903, { sourceKey: undefined, imageUrl: null, logoKind: undefined, translations: undefined }),
    raayonit(904, { sourceKey: 12345, raayonitCategories: 'networks' }),
    raayonit(905, { branches: undefined, participatingChains: undefined }),
  ]

  for (const lang of LANGS) {
    it(`derives pills, rows and labels without throwing (${lang})`, () => {
      const index = indexFindBusiness([...realistic, ...hostile] as never[], lang)
      expect(index.all.length).toBeGreaterThan(0)
      for (const id of index.categories) {
        expect(raayonitCategoryShortName(id, lang)).toBeTruthy()
        expect(raayonitCategoryName(id, lang)).toBeTruthy()
        expect(RAAYONIT_CATEGORY_IDS).toContain(id)
      }
      for (const o of index.all) expect(RAAYONIT_CATEGORY_IDS).toContain(raayonitCategoryOf(o))
      for (const category of ['all', ...index.categories] as const) {
        expect(() => filterFindBusiness(index, category, normalizeQuery(''), t as never, lang)).not.toThrow()
        expect(() => filterFindBusiness(index, category, normalizeQuery('בר'), t as never, lang)).not.toThrow()
      }
    })
  }

  it('opens on no chains at all, and on a remembered pill that no longer exists', () => {
    const empty = indexFindBusiness([], 'en')
    expect(empty.categories).toEqual([])
    expect(filterFindBusiness(empty, 'all', '', t as never, 'en')).toEqual([])
    const index = indexFindBusiness(realistic as never[], 'en')
    for (const bad of [undefined, null, 5, '', 'gone', {}]) expect(validFindBusinessCategory(bad, index)).toBe('all')
    expect(validFindBusinessCategory('spa', index)).toBe('spa')
  })

  it('closing and reopening (false -> true -> false -> true) derives the same list each time', () => {
    const first = filterFindBusiness(indexFindBusiness(realistic as never[], 'he'), 'all', '', t as never, 'he').map((o) => o.id)
    const again = filterFindBusiness(indexFindBusiness(realistic as never[], 'he'), 'all', '', t as never, 'he').map((o) => o.id)
    expect(again).toEqual(first)
    expect(first).toHaveLength(232)
  })
})

describe('the sheet height is always a valid layout value', () => {
  it('is finite and within [360, 620] for any window height, including one not measured yet', () => {
    for (const h of [0, -1, NaN, Infinity, undefined as unknown as number, 320, 667, 956, 2000]) {
      const v = sheetHeightFor(h)
      expect(Number.isFinite(v)).toBe(true)
      expect(v).toBeGreaterThanOrEqual(SHEET_MIN)
      expect(v).toBeLessThanOrEqual(SHEET_MAX)
    }
    expect(sheetHeightFor(956)).toBe(620)
    expect(sheetHeightFor(667)).toBe(520)
  })
})

describe('native sheets on the voucher screen are built crash-safe', () => {
  const find = read('landly-mobile/src/components/FindBusinessSheet.tsx')
  const strip = read('landly-mobile/src/components/BrandStrip.tsx')
  it('Find your business windows its rows instead of mounting every chain', () => {
    expect(find).toContain('<SheetFlatList')
    expect(find).not.toMatch(/shown\.map\(/)
  })
  it('both list sheets use the guarded height, the shared pill rail and an error boundary', () => {
    for (const src of [find, strip]) {
      expect(src).toContain('sheetHeightFor(windowHeight)')
      expect(src).toContain('<CategoryPillRail')
      expect(src).toContain('<SheetBoundary onError={onClose}>')
      expect(src).not.toMatch(/Math\.min\(windowHeight/)
    }
  })
  it('the pill scroll waits a frame and never throws', () => {
    const hook = read('landly-mobile/src/lib/useCenterPill.ts')
    expect(hook).toContain('requestAnimationFrame')
    expect(hook).toContain('Number.isFinite')
    expect(hook).toMatch(/try \{[^}]*scrollTo/)
  })
  it('the boundary closes the sheet on a render error', () => {
    const boundary = read('landly-mobile/src/components/SheetBoundary.tsx')
    expect(boundary).toContain('getDerivedStateFromError')
    expect(boundary).toContain('this.props.onError()')
  })
})
