import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  BANNER_INTERVAL_MS,
  BANNER_SLIDES,
  backPosition,
  bannerTrack,
  forwardPosition,
  nextSlide,
  positionAt,
  realIndexAt,
  scrollOffsetFor,
  trackPosition,
  wrapPosition,
} from '@/lib/home/raayonitBanner'
import { translations } from '@/lib/i18n/translations'

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8')
const KEYS = ['chains_banner_1', 'chains_banner_2', 'chains_banner_3', 'chains_banner_label', 'chains_banner_prev', 'chains_banner_next', 'chains_banner_pause', 'chains_banner_play', 'chains_banner_go']

describe('Raayonit Card banner on Home', () => {
  it('has each photo as WebP in the web and native asset folders, byte-identical, and logged in the licence doc', () => {
    const doc = read('docs/IMAGE_LICENSES.md')
    for (const { photo } of BANNER_SLIDES) {
      const web = readFileSync(new URL(`../../public/images/raayonit-banner/${photo}.webp`, import.meta.url))
      const native = readFileSync(new URL(`../../landly-mobile/assets/raayonit-banner/${photo}.webp`, import.meta.url))
      expect(web.equals(native), photo).toBe(true)
      expect(web.length).toBeLessThan(700_000)
      expect(doc).toContain(`raayonit-banner/${photo}.webp`)
    }
  })
  it('wraps around in both directions and advances every six seconds', () => {
    expect(nextSlide(2, 3)).toBe(0)
    expect(nextSlide(0, 3, -1)).toBe(2)
    expect(BANNER_INTERVAL_MS).toBe(6000)
    expect(BANNER_SLIDES.map((s) => s.photo)).toEqual(['dining', 'spa', 'shopping'])
  })
  it('has every string in all five languages, with the slide counter keeping its placeholders', () => {
    for (const lang of ['he', 'en', 'ru', 'fr', 'es'] as const) {
      const dict = translations[lang] as Record<string, string>
      for (const k of KEYS) expect(dict[k], `${lang}.${k}`).toBeTruthy()
      expect(dict.chains_banner_go).toContain('{n}')
      expect(dict.chains_banner_go).toContain('{total}')
    }
  })
  it('opens the Raayonit tab from every slide, stops for Reduce Motion, and has no emoji', () => {
    const web = read('components/perks/RaayonitBanner.tsx')
    const native = read('landly-mobile/src/components/RaayonitBanner.tsx')
    expect(web).toContain('href={RAAYONIT_HUB}')
    expect(web).toContain('prefers-reduced-motion: reduce')
    expect(web).toContain('h-11 w-11')
    expect(native).toContain('router.push(RAAYONIT_HUB)')
    expect(native).toContain('isReduceMotionEnabled')
    expect(web + native).not.toMatch(/\p{Extended_Pictographic}/u)
  })
  it('leads Home with the carousel and Explore with the compact entry row, never a button', () => {
    expect(read('components/home/HomeCategoryRails.tsx')).toContain('<RaayonitBanner />')
    expect(read('landly-mobile/src/app/(tabs)/index.tsx')).toContain("return <RaayonitBanner />")
    expect(read('app/categories/page.tsx')).toMatch(/<RaayonitPromoStrip [^>]*\bentry\b/)
    expect(read('landly-mobile/src/app/(tabs)/perks.tsx')).toContain('<RaayonitPromoStrip offer={flagship} count={chainCount} entry />')
    for (const file of ['components/perks/LiveChainsSection.tsx', 'landly-mobile/src/components/LiveChainsSection.tsx']) expect(read(file)).not.toContain('chains_live_cta')
  })
})

describe('the banner loops forward without rewinding', () => {
  const total = BANNER_SLIDES.length

  it('renders the last slide cloned in front and the first slide cloned after', () => {
    const track = bannerTrack(BANNER_SLIDES)
    expect(track.map((t) => `${t.slide.photo}${t.clone ? '*' : ''}`)).toEqual(['shopping*', 'dining', 'spa', 'shopping', 'dining*'])
    expect(track.map((t) => t.real)).toEqual([2, 0, 1, 2, 0])
    // One slide (or none) needs no loop.
    expect(bannerTrack(['only'])).toEqual([{ slide: 'only', real: 0, clone: false }])
  })

  it('maps every track slot, clones included, to a real slide 0..n-1 for the dots', () => {
    expect([0, 1, 2, 3, 4].map((p) => realIndexAt(p, total))).toEqual([2, 0, 1, 2, 0])
    for (let real = 0; real < total; real++) expect(realIndexAt(trackPosition(real), total)).toBe(real)
  })

  it('goes forward from the last slide on to the first slide’s clone, then jumps to the real first slide', () => {
    expect(forwardPosition(0)).toBe(2)
    expect(forwardPosition(total - 1)).toBe(total + 1)
    expect(realIndexAt(forwardPosition(total - 1), total)).toBe(0)
    expect(wrapPosition(total + 1, total)).toBe(trackPosition(0))
    // The dot is the same before and after the jump: no flicker.
    expect(realIndexAt(total + 1, total)).toBe(realIndexAt(wrapPosition(total + 1, total)!, total))
  })

  it('goes back from the first slide on to the last slide’s clone, then jumps to the real last slide', () => {
    expect(backPosition(0)).toBe(0)
    expect(realIndexAt(backPosition(0), total)).toBe(total - 1)
    expect(wrapPosition(0, total)).toBe(trackPosition(total - 1))
  })

  it('never jumps from a real slide', () => {
    for (let real = 0; real < total; real++) expect(wrapPosition(trackPosition(real), total)).toBeNull()
  })

  it('mirrors the scroll offset in a right-to-left row and reads it back in either direction', () => {
    expect(scrollOffsetFor(2, 400)).toBe(800)
    expect(scrollOffsetFor(2, 400, true)).toBe(-800)
    expect(positionAt(-800, 400)).toBe(2)
    expect(positionAt(799, 400)).toBe(2)
    expect(positionAt(-1600, 400)).toBe(total + 1)
    expect(positionAt(123, 0)).toBe(1)
  })

  it('wires the loop, the silent jump and the timer guards on both platforms', () => {
    const web = read('components/perks/RaayonitBanner.tsx')
    const native = read('landly-mobile/src/components/RaayonitBanner.tsx')
    for (const src of [web, native]) {
      expect(src).toContain('bannerTrack(BANNER_SLIDES)')
      expect(src).toContain('goToPosition(forwardPosition(indexRef.current))')
      expect(src).toContain('wrapPosition(')
      expect(src).not.toContain('nextSlide(')
    }
    // The jump is never animated, and paging never scrolls the page (no scrollIntoView).
    expect(native).toContain('ref.current?.scrollTo({ x: real * step, animated: false })')
    expect(web).toContain("behavior: smooth && !reduce ? 'smooth' : 'instant'")
    expect(web).toContain("el.addEventListener('scrollend', settle)")
    expect(web).not.toContain('.scrollIntoView(')
    // Timers stop when the screen or the tab is not in front, and on unmount.
    expect(native).toContain('useFocusEffect(')
    expect(native).toContain("AppState.addEventListener('change'")
    expect(native).toContain('useEffect(() => () => clearTimeout(settleTimer.current), [])')
    expect(web).toContain("document.addEventListener('visibilitychange', sync)")
    expect(web).toContain('useEffect(() => () => window.clearTimeout(restTimer.current), [])')
    // A paging tap or tick holds the dot on its slide until it lands: no flicker back halfway through.
    for (const src of [web, native]) expect(src).toContain('if (target.current === null && real !== indexRef.current) showReal(real)')
    // No jump while a finger is on the row.
    expect(native).toContain('if (touchingRef.current) return')
    // Clones are hidden from assistive technology and the tab order.
    expect(web).toContain('inert={clone || undefined}')
    expect(native).toContain("importantForAccessibility={clone ? 'no-hide-descendants' : 'auto'}")
  })
})

describe('member Home category rail arrows', () => {
  it('ride the heading line instead of taking a row of their own, on member Home only', () => {
    expect(read('components/home/CategoryPhotoRail.tsx')).toContain('onTitle={!contained}')
    expect(read('components/discover/OfferCardRail.tsx')).toContain("'tile-rail-bar tile-rail-bar-up'")
    expect(read('app/globals.css')).toMatch(/\.tile-rail-bar-up\{margin-top:-44px/)
  })
})

describe('full-size scrims on native', () => {
  it('give every absolute-fill <Svg> an explicit 100% size (without it react-native-web draws a 300x150 box: a dark patch behind the text)', async () => {
    const { readdirSync } = await import('node:fs')
    const files = (readdirSync(new URL('../../landly-mobile/src/', import.meta.url), { recursive: true }) as string[]).filter((f) => f.endsWith('.tsx'))
    const offenders = files.filter((f) =>
      [...read(`landly-mobile/src/${f}`).matchAll(/<Svg style=\{StyleSheet\.absoluteFill(?:Object)?\}[^>]*>/g)].some((m) => !/width="100%"/.test(m[0]) || !/height="100%"/.test(m[0]))
    )
    expect(offenders).toEqual([])
  })
})
