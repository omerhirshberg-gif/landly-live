import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { COVER_MAX_WIDTH, DESKTOP_MIN_WIDTH, FOLD_MIN_WIDTH, MODAL_MAX_WIDTH, webFormFactor } from '@/lib/layout/foldable'
vi.mock('@/lib/firebase/config', () => ({ db: {}, auth: {} }))

import { OFFER_FEED_GRID } from '@/components/discover/OfferCard'

const read = (path: string) => readFileSync(path, 'utf8')
const tailwind = createRequire(import.meta.url)('../../tailwind.config.js')

describe('foldable breakpoints', () => {
  it.each([
    [344, 'cover'], // Galaxy Z Fold cover screen
    [379, 'cover'],
    [380, 'phone'],
    [412, 'phone'],
    [599, 'phone'],
    [600, 'unfolded'],
    [707, 'unfolded'], // Galaxy Z Fold inner screen
    [841, 'unfolded'], // Pixel Fold inner screen
    [1023, 'unfolded'],
    [1024, 'desktop'],
    [1440, 'desktop'],
  ] as const)('lays a %ipx viewport out as %s', (width, factor) => {
    expect(webFormFactor(width)).toBe(factor)
  })

  it('anchors the unfolded layout at Android’s 600 large-screen line, below md', () => {
    expect(FOLD_MIN_WIDTH).toBe(600)
    expect(COVER_MAX_WIDTH).toBeLessThan(FOLD_MIN_WIDTH)
    expect(DESKTOP_MIN_WIDTH).toBe(1024)
    expect(MODAL_MAX_WIDTH).toBe(540)
  })
})

describe('tailwind screens', () => {
  const screens = tailwind.theme.screens as Record<string, unknown>

  it('puts fold (600px) first, ahead of the default screens, so the min-width cascade holds', () => {
    expect(Object.keys(screens)).toEqual(['fold', 'sm', 'md', 'lg', 'xl', '2xl'])
    expect(screens.fold).toBe(`${FOLD_MIN_WIDTH}px`)
    expect(screens.lg).toBe(`${DESKTOP_MIN_WIDTH}px`)
    expect(tailwind.theme.extend.screens).toBeUndefined()
  })

  it('keeps every screen a plain min-width, so Tailwind still generates max-md: and the other max-* variants', () => {
    for (const value of Object.values(screens)) expect(typeof value).toBe('string')
    expect(read('components/business/Sidebar.tsx')).toMatch(/max-md:/)
  })
})

describe('foldable web layout', () => {
  it('sets viewport-fit=cover and resizes-content on every page from the root layout', () => {
    const layout = read('app/layout.tsx')
    expect(layout).toMatch(/export const viewport: Viewport = \{\s*width: 'device-width',\s*initialScale: 1,\s*viewportFit: 'cover',\s*interactiveWidget: 'resizes-content',\s*\}/)
  })

  it('steps the header and the pages below it clear of the side safe-area insets', () => {
    expect(read('app/globals.css')).toContain('.below-header,.navbar-safe-top{padding-left:env(safe-area-inset-left, 0px);padding-right:env(safe-area-inset-right, 0px);}')
  })

  it('shows two perks per row from 600px, three on desktop, four from 1280px, five from 1536px, six from 1920px, one on phones and cover screens', () => {
    expect(OFFER_FEED_GRID).toBe('grid grid-cols-1 gap-5 fold:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 min-[1920px]:grid-cols-6')
    expect(OFFER_FEED_GRID).not.toMatch(/\bmd:grid-cols-2\b/)
  })

  it('keeps the hinge gap in plain CSS, reported only where the browser sees two viewport segments', () => {
    const css = read('app/globals.css')
    expect(css).toContain(':root{--pane-gap:24px;--hinge-gap:0px;}')
    expect(css).toMatch(/@media \(horizontal-viewport-segments:2\)\{\s*:root\{--hinge-gap:calc\(env\(viewport-segment-left 1 0, 0px\) - env\(viewport-segment-right 0 0, 0px\)\);\}/)
    expect(css).toContain('column-gap:max(var(--pane-gap),var(--hinge-gap))')
    expect(css).not.toContain('screen-spanning')
  })

  it('bounds the modal box and turns the navbar drawer into a side panel with a closing scrim when unfolded', () => {
    const css = read('app/globals.css')
    expect(css).toContain('@media(min-width:600px) and (max-width:1023.98px){.modal-box{max-width:540px;')
    expect(css).toMatch(/@media \(min-width:600px\) and \(max-width:1023\.98px\)\{\s*\.mobile-menu\{left:auto;width:min\(400px,100%\);/)
    expect(css).toContain('html[dir="rtl"] .mobile-menu{left:0;right:auto;')
    const menu = read('components/layout/MobileMenu.tsx')
    expect(menu).toContain("<div aria-hidden=\"true\" className={`mobile-menu-scrim ${isOpen ? 'open' : ''}`} onClick={onClose} />")
  })

  it('gives a landscape inner screen the split sign-in screen; landscape phones are too short for it', () => {
    const css = read('components/auth/entrance/entrance.module.css')
    expect(css).toContain('@media (min-width: 1024px), (min-width: 600px) and (min-aspect-ratio: 1/1) and (min-height: 560px) {')
    expect(css).toMatch(/@media \(horizontal-viewport-segments: 2\) and \(min-width: 600px\) \{\s*\.brandPanel \{\s*flex-basis: env\(viewport-segment-width 0 0, 42%\);/)
  })

  it('keeps the offer page full-bleed below 1024px (a 360px hero from 600px) and splits it 1.15 to 1 from there', () => {
    const hero = read('components/offers/OfferHero.tsx')
    expect(hero).toContain('aspect-[4/3] w-full will-change-transform fold:aspect-auto fold:h-[360px] lg:aspect-[4/3] lg:h-auto')
    expect(hero).toContain('lg:max-w-7xl')
    expect(hero).toContain('lg:grid lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:items-start lg:gap-10')
  })

  it.each(['components/member/PerksTab.tsx', 'components/member/RedeemedTab.tsx'])('%s lists passes one to a row on phones and two from 600px, never a narrow strip on desktop', (path) => {
    expect(read(path)).toContain('<ul className="grid gap-4 fold:grid-cols-2">')
    expect(read(path)).not.toContain('max-w-xl')
  })

  it('keeps the home pass card on the member column and lets the rails reach the screen’s edges', () => {
    const home = read('components/home/LoggedInHome.tsx')
    expect(home).toContain('<MemberPageShell\n        fluid')
    expect(home.indexOf('<ActivePassCard')).toBeLessThan(home.indexOf('</MemberColumn>'))
    expect(home.indexOf('<HomeCategoryRails')).toBeGreaterThan(home.indexOf('</MemberColumn>'))
    const css = read('app/globals.css')
    expect(css).toContain('--bleed-inset:max(var(--bleed-gutter),calc((100% - 1240px)/2 + var(--bleed-gutter)))')
    expect(css).toContain('padding-inline:var(--bleed-inset);scroll-padding-inline:var(--bleed-inset);')
  })
})

describe('two-pane profile from 600px, offer split from 1024px', () => {
  it('splits the profile card about 40 / 60, the panes falling back to the phone order below 600px', () => {
    const section = read('components/profile/ProfileSection.tsx')
    expect(section).toContain('flex flex-col fold:grid fold:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] fold:items-start fold:gap-x-6')
    expect(section).toContain('<div className="contents fold:block fold:min-w-0 fold:pe-6 fold:border-e fold:border-slate-100 lg:col-span-4 lg:rounded-3xl')
    expect(section).toContain('<SegmentBadge customerType={profile?.customerType} customerTypeOther={profile?.customerTypeOther} />')
    expect(section.indexOf('<SegmentBadge')).toBeLessThan(section.indexOf("t('profile_edit_profile_btn')"))
  })

  it('pins the offer’s action below 1024px and seats it in the details column from there', () => {
    const hero = read('components/offers/OfferHero.tsx')
    expect(hero).toContain('{action && <div className="mt-6 hidden lg:block">{action}</div>}')
    expect(hero).toMatch(/data-floating-clearance="" className="sticky bottom-0[^"]*lg:hidden"/)
    expect(hero.indexOf('{details}')).toBeLessThan(hero.indexOf('{rest}'))
  })

  it('keeps the fixed widgets clear of the side safe areas', () => {
    expect(read('components/layout/WhatsAppWidget.tsx')).toContain('right-[calc(1.25rem+env(safe-area-inset-right,0px))]')
    expect(read('components/layout/CookieNotice.tsx')).toContain('ps-[calc(1.25rem+env(safe-area-inset-left,0px))] pe-[calc(1.25rem+env(safe-area-inset-right,0px))]')
    expect(read('components/perks/SortMenu.tsx')).toContain('ps-[calc(0.75rem+env(safe-area-inset-left,0px))] pe-[calc(0.75rem+env(safe-area-inset-right,0px))]')
  })
})
