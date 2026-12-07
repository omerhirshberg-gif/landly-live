import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { translations } from '@/lib/i18n/translations'
import { matchesRedemptionMode, REDEMPTION_MODE_FILTERS, REDEMPTION_MODE_LABEL_KEYS } from '@/lib/offers/raayonitRegions'
import { NO_RAAYONIT_FILTERS, raayonitFilterCount } from '@/components/raayonit/RaayonitFilterMenu'

const read = (p: string) => readFileSync(p, 'utf8')
const SURFACES = ['landly-mobile/src/components/RaayonitFilterSheet.tsx', 'components/raayonit/RaayonitFilterMenu.tsx']

describe('Raayonit Filter: progressive disclosure', () => {
  it('opens on Redemption mode (All / In-store / Online) and one Categories row, not the category list', () => {
    for (const path of SURFACES) {
      const src = read(path)
      expect(src, path).toContain('REDEMPTION_MODE_FILTERS')
      expect(src, path).toContain("raayonit_redemption_mode")
      expect(src, path).toContain("'main' | 'categories'")
      // The main view shows the entry row; the full list is rendered only in the categories view.
      expect(src, path).toContain("setView('categories')")
      expect(src, path).toContain("setView('main')")
      expect(src, path).toContain("view === 'main'")
    }
  })

  it('drills in on tap, toggles categories in place (Show all clears them), and commits only on Apply, with Reset and Apply pinned in the footer', () => {
    for (const path of SURFACES) {
      const src = read(path)
      expect(src, path).toContain("categories: c.id === 'all' ? [] : toggleRaayonitCategory(d.categories, c.id)")
      // A tap never leaves the list: only the back header and Done return to the main view.
      expect(src, path).toContain("raayonit_filter_done")
      expect(src, path).not.toMatch(/toggleRaayonitCategory\([^)]*\)[^\n]*setView\('main'\)/)
      // Apply commits the draft once (without Kashrut where the drafted category has no kosher venue).
      expect(src.match(/onApply\(kashrutShown \? draft : \{ \.\.\.draft, kashrut: 'all' \}\)/g), path).toHaveLength(1)
      expect(src, path).toContain("categories: [], mode: 'all'")
    }
  })

  it('flips the chevrons for RTL on both platforms', () => {
    const native = read(SURFACES[0]!)
    expect(native).toContain('DirectionalIcon name="chevronEnd"')
    expect(native).toContain('DirectionalIcon name="chevronStart"')
    expect(read(SURFACES[1]!).match(/rtl:-scale-x-100/g)).toHaveLength(2)
  })

  it('counts the redemption mode as an active filter, and clears it with the rest', () => {
    expect(raayonitFilterCount(NO_RAAYONIT_FILTERS)).toBe(0)
    expect(raayonitFilterCount({ ...NO_RAAYONIT_FILTERS, mode: 'online' })).toBe(1)
    expect(raayonitFilterCount({ categories: ['spa'], mode: 'in_store', kashrut: 'all' })).toBe(2)
    expect(raayonitFilterCount({ categories: ['spa'], mode: 'in_store', kashrut: 'mehadrin' })).toBe(3)
    // Each picked category counts on its own.
    expect(raayonitFilterCount({ categories: ['cafes-restaurants', 'chef-restaurants'], mode: 'all', kashrut: 'mehadrin' })).toBe(3)
  })

  it('has no Nationwide or Online chip under the search: Redemption mode in the Filter replaces them', () => {
    for (const path of ['landly-mobile/src/components/RaayonitTab.tsx', 'components/raayonit/RaayonitTab.tsx']) {
      const src = read(path)
      expect(src, path).not.toContain('coverage')
      expect(src, path).not.toContain('raayonit_region_nationwide')
      expect(src, path).not.toContain('RAAYONIT_REGION_LABEL_KEYS')
    }
  })

  it('has every label in all five languages', () => {
    for (const lang of ['he', 'en', 'ru', 'fr', 'es'] as const) {
      for (const key of ['raayonit_redemption_mode', 'raayonit_mode_all', 'raayonit_mode_in_store', 'raayonit_categories'] as const) expect(translations[lang][key], `${lang}.${key}`).toBeTruthy()
      for (const mode of REDEMPTION_MODE_FILTERS) expect(translations[lang][REDEMPTION_MODE_LABEL_KEYS[mode]]).toBeTruthy()
    }
    expect(translations.he.raayonit_redemption_mode).toBe('אופן מימוש')
    expect(translations.he.raayonit_categories).toBe('קטגוריות')
  })
})

describe('Redemption mode filter', () => {
  const online = { redemptionMethod: 'online', redemptionModes: ['online'] } as never
  const store = { redemptionMethod: 'in_store', redemptionModes: ['in_store'] } as never
  const both = { redemptionMethod: 'in_store', redemptionModes: ['online', 'in_store'] } as never
  const legacy = { redemptionMethod: 'phone_booking' } as never
  it('All keeps everything; In-store keeps branches and both; Online keeps online and both', () => {
    for (const o of [online, store, both, legacy]) expect(matchesRedemptionMode(o, 'all')).toBe(true)
    expect([online, store, both, legacy].filter((o) => matchesRedemptionMode(o, 'in_store'))).toEqual([store, both, legacy])
    expect([online, store, both, legacy].filter((o) => matchesRedemptionMode(o, 'online'))).toEqual([online, both])
  })
})
