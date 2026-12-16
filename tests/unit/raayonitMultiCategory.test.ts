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
  it('orders category, name 3px under it, kashrut last, and reserves the height once for the whole block', () => {
    const native = read(paths[0])
    for (const part of ['flexGrow: 1, minHeight: 78 * fontScale', 'nameBelow: { marginTop: 3 }', "marginTop: 'auto'"]) expect(native).toContain(part)
    expect(native).not.toContain('height: 40 * fontScale')
    const web = read(paths[1])
    for (const part of ['flex flex-1 flex-col', "'min-h-[4.875rem]'", "'mt-[3px]' : ''", 'mt-auto']) expect(web).toContain(part)
    expect(web).not.toContain('block h-10')
    for (const src of [native, web]) {
      const at = ['raayonitCategoryCardName(offer.raayonitCategory', '{label}</', '<KashrutLine offer={offer} />', 'redemptionCardLabelKey(offer))}'].map((part) => src.lastIndexOf(part))
      expect(at.every((i) => i > -1)).toBe(true)
      expect(at).toEqual([...at].sort((a, b) => a - b))
    }
  })
  it('keeps the category and the redemption label to one line, and drops the word "Details" before it cuts either', () => {
    expect(read(paths[0])).toContain("flexWrap: 'wrap', justifyContent: 'flex-end', overflow: 'hidden'")
    expect(read(paths[1])).toContain('flex h-4 min-w-0 flex-1 flex-wrap justify-end overflow-hidden')
    for (const path of paths) expect(read(path), path).not.toMatch(/numberOfLines=\{2\} style=\{styles\.(count|redeem)\}|line-clamp-2[^"]*text-slate/)
  })
  it('gives every card of a list the same label width, so "Details" shows on all of them or on none', async () => {
    const { CARD_LABEL_WIDTHS, cardFooterWidth } = await import('@/lib/offers/cardFooter')
    const { redemptionCardLabelKey } = await import('@/lib/offers/raayonitRegions')
    const offers = [{ redemptionMethod: 'phone_booking' }, { redemptionMethod: 'advance_booking', bookingChannel: 'mixed' }, { redemptionMethod: 'advance_booking', bookingChannel: 'direct' }, { redemptionMethod: 'advance_booking', bookingChannel: 'raayonit' }, { redemptionMethod: 'online_code' }, {}] as never[]
    for (const lang of ['he', 'en', 'ru', 'fr', 'es'] as const) {
      for (const offer of offers) expect(CARD_LABEL_WIDTHS[lang][redemptionCardLabelKey(offer)], `${lang} ${redemptionCardLabelKey(offer)}`).toBeGreaterThan(0)
      expect(cardFooterWidth(offers, lang)).toBe(Math.max(...offers.map((o) => CARD_LABEL_WIDTHS[lang][redemptionCardLabelKey(o)]!)))
    }
    expect(cardFooterWidth([], 'en')).toBe(0)
    for (const path of ['components/raayonit/RaayonitCategoryRail.tsx', 'components/raayonit/RaayonitCategoryDialog.tsx', 'components/raayonit/RaayonitTab.tsx', 'components/landing/GuestChainRail.tsx', 'components/home/HomeSearchResults.tsx',
      'landly-mobile/src/components/RaayonitCategoryRail.tsx', 'landly-mobile/src/components/RaayonitCategorySheet.tsx', 'landly-mobile/src/components/RaayonitTab.tsx']) expect(read(path), path).toContain('cardFooterWidth(')
  })
  it('names Mehadrin briefly on a Russian card, without calling a mixed chain wholly Mehadrin', async () => {
    const { translations } = await import('@/lib/i18n/translations')
    const { kashrutCardLine, kashrutSummary } = await import('@/lib/offers/kosher')
    const line = (o: object) => kashrutCardLine(kashrutSummary(o as never)!, (k) => translations.ru[k]).parts.map((p) => ('text' in p ? p.text : String(p.num))).join('')
    expect(line({ kosherBranchCount: 2, mehadrinBranchCount: 2 })).toBe('Мехадрин')
    expect(line({ kosherBranchCount: 3, mehadrinBranchCount: 1 })).toBe('Есть мехадрин')
    expect(translations.ru.branch_kosher_mehadrin).toBe('Кошерно (мехадрин)')
  })
  it('gives the long category names a concise card form', async () => {
    const { raayonitCategoryCardName, raayonitCategoryShortName } = await import('@/lib/offers/raayonitCategories')
    expect(raayonitCategoryShortName('soldier-traveler' as never, 'ru')).toBe('Военным и туристам')
    expect(raayonitCategoryCardName('soldier-traveler' as never, 'en')).toBe('Soldiers & Travelers')
    expect(raayonitCategoryCardName('all-tastes' as never, 'he')).toBe('מכל הטעמים')
    expect(raayonitCategoryCardName('attractions' as never, 'en')).toBe('Attractions & More')
    expect(raayonitCategoryCardName('hotels' as never, 'fr')).toBe('Hôtels')
  })
  it('names the category without the chain half that repeats the title', async () => {
    const { raayonitCategoryCardName } = await import('@/lib/offers/raayonitCategories')
    expect(raayonitCategoryCardName('cafe-cafe' as never, 'en')).toBe('Cafés')
    expect(raayonitCategoryCardName('pizza-story' as never, 'he')).toBe('פיצה')
    expect(raayonitCategoryCardName('cafes-restaurants' as never, 'en')).toBe('Cafés & Restaurants')
  })
})
