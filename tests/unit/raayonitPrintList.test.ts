import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { isSuspended } from '@/lib/inventory/raayonitListing'
import { classifyPrint, MIN_PRINT_ROWS, parsePrintList, primaryCategory, printListUrl, printProblem, sectionCategory, toLogicalHebrew } from '@/lib/inventory/raayonitPrintList'
import { RAAYONIT_CATEGORY_IDS } from '@/lib/offers/raayonitCategories'
import { bundledCatalog } from '@/lib/inventory/raayonitCatalogSync'
import { finalizeCatalog } from '@/lib/inventory/raayonitSanitize'

const html = readFileSync('tests/fixtures/raayonitPrintList.html', 'utf8')
const list = parsePrintList(html)

describe('Raayonit print page', () => {
  it('points at the print button page with empty region and kashrut filters', () => {
    expect(printListUrl()).toBe('https://www.raayonit.co.il/Site/he/pages/printPriceListVoucher.asp?VoucherNum=253&SupplierTypeNum=0&curr_region_id=&curr_kashrut=')
  })
  it('parses all 18 sections and every row', () => {
    expect(list.sections).toHaveLength(18)
    expect(list.sections.every((s) => s.category)).toBe(true)
    expect(list.sections.map((s) => s.category)).toEqual([...RAAYONIT_CATEGORY_IDS])
    expect(list.rows.length).toBeGreaterThan(450)
    expect(list.sections.find((s) => s.category === 'networks')?.count).toBe(47)
  })
  it('lists Holmes Place under the spa section', () => {
    const holmes = list.rows.filter((r) => /holmes|הולמס/i.test(r.name))
    expect(holmes.length).toBeGreaterThan(0)
    expect(holmes.every((r) => r.category === 'spa')).toBe(true)
  })
  it('keeps Hebrew in logical order', () => {
    expect(list.rows.find((r) => r.name.includes("הדרל'ה"))?.name).toBe("הדרל'ה")
    expect(sectionCategory('מסעדות שף')).toBe('chef-restaurants')
  })
  it('passes the guard, and refuses an empty, error or filtered page', () => {
    expect(printProblem(list, html)).toBeNull()
    expect(printProblem(parsePrintList(''), '')).toMatch(/does not mention/)
    expect(printProblem(parsePrintList('תו על'), 'תו על')).toMatch(new RegExp(`minimum ${MIN_PRINT_ROWS}`))
    const half = { ...list, rows: list.rows.slice(0, 99) }
    expect(printProblem(half, html)).toMatch(/only 99/)
  })
})

describe('toLogicalHebrew', () => {
  it('leaves logical text alone', () => {
    expect(toLogicalHebrew('ספא קאנטרי גן עברון')).toBe('ספא קאנטרי גן עברון')
    expect(toLogicalHebrew('  הולמס פלייס  ')).toBe('הולמס פלייס')
  })
  it('turns visual (reversed) Hebrew back, keeping Latin runs and numbers', () => {
    expect(toLogicalHebrew('ןורבע ןג ירטנאק אפס')).toBe('ספא קאנטרי גן עברון')
    expect(toLogicalHebrew('םילשורי ךלמ')).toBe('מלך ירושלים')
  })
})

describe('classifyPrint', () => {
  const brands = finalizeCatalog(bundledCatalog())
  const { byKey, unmatched } = classifyPrint(list, brands)
  it('puts Holmes Place (network page 4) in spa, not in the generic network list', () => {
    expect(byKey.get('4')).toContain('spa')
    expect(primaryCategory(byKey.get('4')!)).toBe('spa')
  })
  it('primary is the most specific section; networks only when nothing else lists it', () => {
    expect(primaryCategory(['networks', 'cafes-restaurants'])).toBe('cafes-restaurants')
    expect(primaryCategory(['networks'])).toBe('networks')
    expect(primaryCategory([])).toBeNull()
  })
  it('matches nearly every print row to a brand we hold', () => {
    expect(unmatched.length).toBeLessThan(list.rows.length * 0.1)
  })
  it('pins Holmes Place under Spa and keeps Brown (the hotel chain) under Hotels, never Spa', () => {
    expect(byKey.get('4')).toEqual(expect.arrayContaining(['spa']))
    expect(byKey.get('227')).toEqual(['hotels'])
    expect(primaryCategory(byKey.get('227')!)).toBe('hotels')
  })
  it('lists the three Brown SPA rows in the spa section, all marked "not honoured until further notice", so no card exists for them', () => {
    const brownSpa = list.rows.filter((r) => r.category === 'spa' && /brown/i.test(r.name))
    expect(brownSpa).toHaveLength(3)
    expect(brownSpa.every((r) => isSuspended(r.name))).toBe(true)
    // A suspended row is never a missing business: it is neither matched to a card nor reported as unlisted.
    expect(unmatched.filter((r) => /brown/i.test(r.name))).toEqual([])
  })
})
