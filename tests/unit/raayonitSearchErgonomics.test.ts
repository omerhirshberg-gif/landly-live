import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { translations } from '@/lib/i18n/translations'

const read = (path: string) => readFileSync(path, 'utf8')
const M = 'landly-mobile/src/'
const TABS = [`${M}components/RaayonitTab.tsx`, 'components/raayonit/RaayonitTab.tsx']
const LISTS = [`${M}components/RaayonitCategorySheet.tsx`, 'components/raayonit/RaayonitCategoryDialog.tsx']

describe('Raayonit search and the keyboard', () => {
  it('uses one search field, with its own clear button, in the hub and in "Show all"', () => {
    for (const path of [...TABS, ...LISTS]) expect(read(path), path).toContain('<RaayonitSearchField')
    expect(read(`${M}components/RaayonitSearchField.tsx`)).toContain("t('raayonit_clear_search')")
    expect(read('components/raayonit/RaayonitSearchField.tsx')).toContain("t('raayonit_clear_search')")
    for (const lang of ['he', 'en', 'ru', 'fr', 'es'] as const) expect(translations[lang].raayonit_clear_search, lang).toBeTruthy()
  })

  it('closes the keyboard on its Search key', () => {
    const native = read(`${M}components/RaayonitSearchField.tsx`)
    expect(native).toContain('returnKeyType="search"')
    expect(native).toContain('onSubmitEditing={() => Keyboard.dismiss()}')
    const web = read('components/raayonit/RaayonitSearchField.tsx')
    expect(web).toContain('enterKeyHint="search"')
    expect(web).toMatch(/onSubmit=\{\(e\) => \{ e\.preventDefault\(\); if \(isTouchFirst\(\)\) inputRef\.current\?\.blur\(\) \}\}/)
  })

  it('takes the first tap everywhere on the native screen, and closes the keyboard on a drag', () => {
    const screen = read(`${M}app/(tabs)/raayonit.tsx`)
    expect(screen).toContain('keyboardShouldPersistTaps="handled"')
    expect(screen).toContain("'on-drag'")
    // Its own scroll would run beside the focus scroll.
    expect(screen).not.toContain('automaticallyAdjustKeyboardInsets')
    for (const file of ['RaayonitCategoryRail', 'LocationFilterBar', 'RaayonitCategorySheet']) {
      for (const tag of read(`${M}components/${file}.tsx`).match(/<ScrollView horizontal[^>]*/g) ?? []) expect(tag, file).toContain('keyboardShouldPersistTaps="handled"')
    }
  })

  it('has no chip for the typed text, and Clear all leaves the text alone', () => {
    for (const path of TABS) {
      const src = read(path)
      expect(src, path).not.toContain("key: 'q'")
      expect(src, path).toContain('chips.length > 0 && (')
      expect(src.match(/const clearAll = .*/)?.[0], path).not.toContain('setQuery')
    }
  })

  it('shows a place once: an area as a chip, Near me as the radius bar', () => {
    for (const path of TABS) {
      const src = read(path)
      expect(src, path).toContain("filter={loc?.kind === 'gps' ? loc : null}")
      expect(src, path).toContain("loc?.kind === 'area' ? { key: 'loc'")
    }
  })

  it('moves the page on touch devices only, below the fixed header, without the iOS zoom', () => {
    const hook = read('lib/useSearchFocusScroll.ts')
    expect(hook).toContain("'(hover: none) and (pointer: coarse)'")
    expect(hook).toContain('if (isTouchFirst()) { setFocused(true)')
    expect(read(TABS[1])).toContain('scroll-mt-[calc(var(--header-offset)+8px)]')
    expect(read('components/raayonit/RaayonitSearchField.tsx')).toContain('[@media(pointer:coarse)]:text-base')
  })

  it('reserves a screen of height only from focus until the search is left and empty', () => {
    for (const path of [`${M}lib/useSearchFocusScroll.ts`, 'lib/useSearchFocusScroll.ts']) {
      const src = read(path)
      expect(src, path).toContain("const wanted = focused || (lingering && query !== '')")
      expect(src, path).toContain('setLingering(false), RELEASE_MS')
    }
  })
})
