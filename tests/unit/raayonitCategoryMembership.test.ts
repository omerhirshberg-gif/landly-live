import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import membership from '@/lib/offers/raayonitCategoryMembership.json'
import { RAAYONIT_CATEGORY_IDS, RAAYONIT_CATEGORY_NAMES, SECTION_CATEGORY_ID, raayonitCategoriesOf, raayonitCategoryOf } from '@/lib/offers/raayonitCategories'
import { chainsByCategory } from '@/lib/offers/discoverTab'
import { bundledCatalog } from '@/lib/inventory/raayonitCatalogSync'
import { finalizeCatalog } from '@/lib/inventory/raayonitSanitize'
import { buildCategoryTables, parsePrintList } from '@/lib/inventory/raayonitPrintList'
import byKey from '@/lib/offers/raayonitCategoryByKey.json'

const table = membership as Record<string, string[]>
const keys = byKey as Record<string, string>
const card = (key: string, brandName: string, extra: Record<string, unknown> = {}) => ({ id: `o${key}`, sourceKey: `raayonit:${key}`, brandName, fulfillmentType: 'raayonit_pool', perkScope: 'single_business', title: brandName, ...extra }) as never

describe('Raayonit category tables come from the print page', () => {
  it('are exactly what the print page (tests/fixtures/raayonitPrintList.html) yields: re-run scripts/raayonit-print-classify.mts to refresh them', () => {
    const list = parsePrintList(readFileSync('tests/fixtures/raayonitPrintList.html', 'utf8'))
    const brands = finalizeCatalog(bundledCatalog())
    const built = buildCategoryTables(list, brands, (key, nameHe) => raayonitCategoryOf({ sourceKey: `raayonit:${key}`, brandName: nameHe }, keys))
    expect(built.byKey).toEqual(keys)
    expect(built.membership).toEqual(table)
  })

  it('files Holmes Place (network page 4) under spa only, and Brown under hotels', () => {
    expect(raayonitCategoryOf({ sourceKey: 'raayonit:4' }, keys)).toBe('spa')
    expect(raayonitCategoriesOf(card('4', 'HoLMES PLACE'), keys)).toEqual(['spa'])
    expect(raayonitCategoryOf({ sourceKey: 'raayonit:227' }, keys)).toBe('hotels')
  })

  it('keeps each primary category first and lists only known categories, each once', () => {
    for (const [key, ids] of Object.entries(table)) {
      expect(ids[0], key).toBe(keys[key])
      expect(new Set(ids).size).toBe(ids.length)
      expect(ids.every((id) => (RAAYONIT_CATEGORY_IDS as readonly string[]).includes(id))).toBe(true)
    }
  })

  it('raayonitCategoriesOf adds the extra categories, prefers what the sync stored, and leaves single-category businesses alone', () => {
    expect(raayonitCategoriesOf(card('98', '4Chef'), keys)).toEqual(['networks']) // listed under All Tastes by Raayonit, kept out on purpose
    expect(raayonitCategoriesOf(card('20', 'סבון של פעם'), keys)).toEqual(['beauty-lifestyle'])
    expect(raayonitCategoriesOf(card('98', '4Chef', { raayonitCategory: 'spa', raayonitCategories: ['spa', 'hotels'] }), keys)).toEqual(['spa', 'hotels'])
  })

  it('lists a business under each of its categories only when membership is asked for', () => {
    const offers = [card('99', 'Chocolatier', { raayonitCategory: 'all-tastes', raayonitCategories: ['all-tastes', 'networks'] }), card('20', 'סבון של פעם', { raayonitCategory: 'beauty-lifestyle' })]
    const ids = (g: ReturnType<typeof chainsByCategory>, id: string) => g.find((x) => x.id === id)?.offers.map((o) => o.id) ?? []
    expect(ids(chainsByCategory(offers), 'networks')).toEqual([])
    const member = chainsByCategory(offers, 'he', { membership: true })
    expect(ids(member, 'all-tastes')).toEqual(['o99'])
    expect(ids(member, 'networks')).toEqual(['o99'])
    expect(ids(member, 'beauty-lifestyle')).toEqual(['o20'])
  })
})

describe('Raayonit category names', () => {
  it('uses Raayonit\'s own spelling for the Pizza Agvania section', () => {
    expect(RAAYONIT_CATEGORY_NAMES['pizza-agvania'].he).toBe('פיצה - רשת פיצה עגבנייה')
  })
  it('has exactly the 18 sections Raayonit lists with rows (Spacez, section 94, has none and is skipped)', () => {
    expect(Object.keys(SECTION_CATEGORY_ID)).toHaveLength(18)
    expect(Object.keys(SECTION_CATEGORY_ID)).not.toContain('94')
    expect(RAAYONIT_CATEGORY_IDS).toHaveLength(18)
  })
})
