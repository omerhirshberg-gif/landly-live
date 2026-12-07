import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { keepRaayonitFilters, sameRaayonitCategories, toggleRaayonitCategory } from '@/lib/offers/discoverTab'
import { rememberedCategories } from '@/lib/offers/raayonitFilterMemory'
import { kashrutOffered } from '@/lib/offers/kosher'
import { kashrutSubjects } from '@/components/raayonit/RaayonitFilterMenu'
import { translations } from '@/lib/i18n/translations'

const read = (p: string) => readFileSync(p, 'utf8')

describe('multi-select categories', () => {
  it('toggles a category on and off, keeping the order picked', () => {
    expect(toggleRaayonitCategory([], 'hotels')).toEqual(['hotels'])
    expect(toggleRaayonitCategory(['hotels'], 'cafes')).toEqual(['hotels', 'cafes'])
    expect(toggleRaayonitCategory(['hotels', 'cafes'], 'hotels')).toEqual(['cafes'])
  })
  it('compares picks in any order', () => {
    expect(sameRaayonitCategories(['a', 'b'], ['b', 'a'])).toBe(true)
    expect(sameRaayonitCategories(['a'], ['a', 'b'])).toBe(false)
    expect(sameRaayonitCategories([], [])).toBe(true)
  })
  it('drops a picked category the data no longer has', () => {
    const groups = [{ id: 'hotels', offers: [] }, { id: 'cafes-restaurants', offers: [] }] as never
    expect(keepRaayonitFilters(['hotels', 'spa', 'cafes-restaurants'] as never, groups)).toEqual(['hotels', 'cafes-restaurants'])
  })
  it('offers Kashrut when any picked category has a kosher venue, and for the whole directory with none picked', () => {
    const scopes = new Set(['cafes-restaurants', 'all'] as const)
    expect(kashrutSubjects([])).toEqual(['all'])
    expect(kashrutOffered(scopes as never, kashrutSubjects(['hotels'] as never))).toBe(false)
    expect(kashrutOffered(scopes as never, kashrutSubjects(['hotels', 'cafes-restaurants'] as never))).toBe(true)
    expect(kashrutOffered(scopes as never, kashrutSubjects([]))).toBe(true)
  })
  it('reads both stored forms', () => {
    expect(rememberedCategories({ category: 'hotels' })).toEqual(['hotels'])
    expect(rememberedCategories({ category: 'all' })).toEqual([])
    expect(rememberedCategories({ categories: ['a', 'b'], category: 'c' })).toEqual(['a', 'b'])
    expect(rememberedCategories({})).toBeNull()
    expect(rememberedCategories(null)).toBeNull()
  })
  it('lists the picks as OR, with everything else as AND, on both platforms', () => {
    for (const path of ['landly-mobile/src/components/RaayonitTab.tsx', 'components/raayonit/RaayonitTab.tsx']) {
      const src = read(path)
      expect(src, path).toContain('categories.length === 0 ? grouped : grouped.filter((g) => categories.includes(g.id))')
      // The active filters are a wrapping chip strip, each removable, never one truncated line.
      expect(src, path).toContain('<FilterChips')
      expect(src, path).not.toMatch(/numberOfLines=\{1\} style=\{styles\.summaryText\}|truncate text-\[13px\] font-semibold text-brand/)
    }
  })
  it('wraps the chips and never truncates them', () => {
    expect(read('components/raayonit/FilterChips.tsx')).toContain('flex-wrap')
    expect(read('components/raayonit/FilterChips.tsx')).not.toMatch(/className="[^"]*\btruncate\b/)
    const native = read('landly-mobile/src/components/FilterChips.tsx')
    expect(native).toContain("flexWrap: 'wrap'")
    expect(native).not.toContain('numberOfLines')
  })
  it('keeps one sheet height in both views on both platforms', () => {
    expect(read('landly-mobile/src/components/RaayonitFilterSheet.tsx')).toMatch(/sheet: \{[^}]*height: '78%'/)
    const web = read('components/raayonit/RaayonitFilterMenu.tsx')
    expect(web).toContain('h-[min(78dvh,680px)]')
    expect(web).toContain('height: Math.min(box.maxHeight, POPOVER_HEIGHT)')
  })
  it('has Done and the chip remove label in all five languages', () => {
    for (const lang of ['he', 'en', 'ru', 'fr', 'es'] as const) {
      expect(translations[lang].raayonit_filter_done, lang).toBeTruthy()
      expect(translations[lang].raayonit_filter_remove, lang).toContain('{label}')
    }
  })
})

describe('business card (ChainTile)', () => {
  const paths = ['landly-mobile/src/components/ChainTile.tsx', 'components/raayonit/ChainTile.tsx']
  it('shows no branch or location count', () => {
    for (const path of paths) {
      const src = read(path)
      expect(src, path).not.toMatch(/raayonit_branch_count|brands_one_branch|raayonit_nationwide/)
    }
  })
  it('holds no blank lines and pins the footer, so short cards are not stretched by empty slots', () => {
    for (const path of paths) {
      const src = read(path)
      expect(src, path).not.toMatch(/min-h-10|min-h-8|minHeight: 40 \* fontScale|minHeight: 32 \* fontScale|reserve \/>/)
      expect(src, path).toMatch(/marginTop: 'auto'|mt-auto/)
    }
  })
  it('names the category without the chain half that repeats the title', async () => {
    const { raayonitCategoryCardName } = await import('@/lib/offers/raayonitCategories')
    expect(raayonitCategoryCardName('cafe-cafe' as never, 'en')).toBe('Cafés')
    expect(raayonitCategoryCardName('pizza-story' as never, 'he')).toBe('פיצה')
    expect(raayonitCategoryCardName('cafes-restaurants' as never, 'en')).toBe('Cafés & Restaurants')
  })
})
