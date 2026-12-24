import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { AMBIENT_COVER_MAX_RATIO, AMBIENT_COVER_MIN_RATIO, dealPhotoFit } from '@/lib/offers/imageFit'

const read = (p: string) => readFileSync(p, 'utf8')
const app = (p: string) => read(`landly-mobile/src/${p}`)

describe('the entry screens share one brand canvas', () => {
  it('defines the canvas once, as the plan specifies', () => {
    const theme = app('theme.ts')
    for (const token of ["top: '#0038B8'", "mid: '#002A8A'", "bottom: '#0B1B3D'", "glow: '#0066FF'", "ink: '#FFFFFF'", 'sheetRadius: 28', 'headerTop: 12']) expect(theme, token).toContain(token)
  })

  it('draws it under the splash, the login screen, the lock and its privacy cover', () => {
    expect(app('components/SplashScreen.tsx')).toContain('<BrandCanvas />')
    expect(app('app/(auth)/login.tsx')).toContain('<BrandCanvas />')
    const lock = app('auth/AppLock.tsx')
    expect(lock.match(/<BrandCanvas \/>/g)).toHaveLength(2)
    // White marks on it.
    expect(app('components/SplashScreen.tsx')).toContain('tone="onDark"')
    expect(app('app/(auth)/login.tsx')).toContain('<BrandLockup scale={LOCKUP_SCALE} tone="onDark" />')
    expect(app('components/Emblem.tsx')).toContain("EMBLEM_ON_DARK = { light: '#FFFFFF', dark: '#C9DAFF' }")
  })

  it('turns the status bar light over the canvas and dark over the app', () => {
    expect(app('app/_layout.tsx')).toContain("<StatusBar style={!splashDone || !signedIn || locked || covered ? 'light' : 'dark'} />")
  })

  it('lands the splash logo on one header spot for both the login screen and the lock', () => {
    const login = app('app/(auth)/login.tsx')
    expect(login).toContain('paddingTop: insets.top + canvas.headerTop')
    expect(app('auth/AppLock.tsx')).toContain('paddingTop: insets.top + 12')
    expect(app('lib/splashMotion.ts')).toContain('export const LOCK_TOP_GAP = 12')
  })

  it('keeps the lock’s behaviour: tap-only prompt, password fallback with the email, inert on web', () => {
    const lock = app('auth/AppLock.tsx')
    const overlay = lock.slice(lock.indexOf('export function AppLockOverlay'))
    expect(overlay.match(/unlock\(\)/g)).toHaveLength(1)
    expect(overlay).toContain('onPress={unlock}')
    expect(lock).toContain('setPrefillEmail(auth.currentUser?.email ?? null)')
    expect(lock).toContain('entryExpired(lastEntry, Date.now())')
    expect(app('auth/biometricLock.web.ts')).toContain('export const APP_LOCK_SUPPORTED = false')
  })

  it('fits Sign In on one phone screen: a compact header, side-by-side providers, the footer inside the sheet', () => {
    const login = app('app/(auth)/login.tsx')
    expect(login).not.toContain('<BrandHero')
    expect(login).toContain("providerRow: { flexDirection: 'row', gap: 12, alignSelf: 'stretch' }")
    // The disclosure and the accessibility statement are one footer in the sheet, the link a 44pt target.
    const footer = login.slice(login.indexOf('style={[styles.footer, fadeStyle]}'))
    expect(footer.indexOf("t('auth_google_disclosure')")).toBeLessThan(footer.indexOf("t('a11y_title')"))
    expect(login).toContain("footerLink: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 2 }")
    // The Terms checkbox and the confirm password field stay; the marketing opt-in moved to setup's updates card.
    for (const key of ["t('signup_terms_agree')", "t('onb_confirmPasswordLabel')"]) expect(login, key).toContain(key)
    expect(login).not.toContain("t('signup_marketing_optin')")
    // Neither tab has an "Already have an account?" / "Don't have an account?" prompt: the segmented control switches tabs.
    for (const key of ["t('signup_haveAccount')", "t('login_noAccount')", "t('login_signupLink')"]) {
      expect(login, key).not.toContain(key)
      expect(read('components/auth/entrance/AuthScreen.tsx'), key).not.toContain(key)
    }
  })

  it('glides the form on a mode switch instead of snapping, and Reduce Motion skips it', () => {
    const login = app('app/(auth)/login.tsx')
    expect(login).toContain('const MODE_LAYOUT = LinearTransition.springify().damping(22).stiffness(260).mass(0.8)')
    expect(login).toContain('<Animated.View key={mode} entering={switched ? MODE_IN : undefined}>')
    const web = read('components/auth/entrance/AuthScreen.tsx')
    expect(web).toContain("window.matchMedia('(prefers-reduced-motion: reduce)').matches")
    expect(web).toContain("<div ref={formRef} key={mode} className={`${styles.fields} ${modeSwitched ? styles.modeIn : ''}`}>")
    expect(read('components/auth/entrance/entrance.module.css')).toMatch(/\.compact \.main:not\(\[data-leaving\]\),\s*\.modeIn,/)
  })

  it('gives the website the same canvas, white marks and sheet, and a blue desktop brand panel', () => {
    const css = read('components/auth/entrance/entrance.module.css')
    expect(css).toContain('linear-gradient(170deg, #0038b8 0%, #002a8a 55%, #0b1b3d 100%)')
    expect(css).toContain('linear-gradient(165deg, #0038b8 0%, #002a8a 55%, #0b1b3d 100%)')
    expect(css).toMatch(/\.heroSlot,\s*\.brandPanel \{[^}]*--emblem-light: #ffffff;[^}]*--wordmark-ink: #ffffff;/)
    expect(css).toContain('border-radius: 28px 28px 0 0;')
    expect(read('components/auth/entrance/Emblem.tsx')).toContain('var(--emblem-light, ${EMBLEM_COLORS.light})')
    expect(read('components/auth/entrance/BrandHero.tsx')).toContain('var(--wordmark-ink, ${WORDMARK_COLOR})')
  })
})

describe('the desktop split fits Sign In and Sign Up in a 1440 x 900 window, in every language', () => {
  const css = read('components/auth/entrance/entrance.module.css')
  const web = read('components/auth/entrance/AuthScreen.tsx')

  it('frames the card tightly under the back pill, wide enough for one-line footers', () => {
    expect(css).toContain('padding: calc(env(safe-area-inset-top) + 72px) clamp(32px, 5vw, 80px) calc(env(safe-area-inset-bottom) + 16px);')
    expect(css).toMatch(/\.backSlot \{\s*position: absolute;\s*top: calc\(env\(safe-area-inset-top\) \+ 16px\);/)
    expect(css).toContain('max-width: 576px;')
    expect(css).toMatch(/@media \(min-width: 1280px\) \{\s*\.card \{\s*padding: 36px 44px;/)
  })

  it('packs the form tighter on desktop only, keeping every 44px target and the Terms checkbox', () => {
    expect(css).toMatch(/\.fields :global\(\.mb-4\) \{\s*margin-bottom: 12px;/)
    expect(css).toMatch(/\.consents label \{\s*min-height: 44px;\s*padding-block: 6px;\s*margin-block: -6px;/)
    // The segmented control's 16px gap (12px on desktop) is the floor of the sheet's first flexible gap.
    expect(web).toContain('<div aria-hidden="true" className="shrink-0 grow-0 h-4 lg:h-3" />')
    expect(css).toMatch(/\.cardStack \{\s*display: flex;\s*flex-direction: column;/)
    for (const key of ["t('signup_terms_agree')", "t('onb_confirmPasswordLabel')", "t('a11y_title')"]) expect(web, key).toContain(key)
    // The marketing opt-in lives in setup now, and neither tab has an "Already have" / "Don't have an account?" row.
    expect(web).not.toContain("t('signup_marketing_optin')")
    expect(web).not.toContain("t('signup_haveAccount')")
  })

  it('tightens laptop windows and keeps the brand panel, with its step list, in view', () => {
    const laptop = css.slice(css.indexOf('@media (min-width: 1024px) and (max-height: 820px)'))
    expect(laptop).toContain('padding-top: calc(env(safe-area-inset-top) + 60px);')
    // The password pair side by side on desktop, the checklist spanning both underneath, in the phone's DOM order.
    expect(web).toContain('<div className="lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-3">')
    expect(web.indexOf('lg:col-start-1 lg:row-start-1')).toBeLessThan(web.indexOf('lg:col-span-2 lg:row-start-2'))
    expect(web.indexOf('lg:col-span-2 lg:row-start-2')).toBeLessThan(web.indexOf('lg:col-start-2 lg:row-start-1'))
    expect(laptop).toContain('transform: scale(0.75);')
    // After the base brand-panel rules, so its overrides win.
    expect(css.indexOf('@media (min-width: 1024px) and (max-height: 820px)')).toBeGreaterThan(css.indexOf('.brandTitle {'))
    expect(css).toMatch(/\.brandPanel \{[^}]*position: sticky;\s*top: 0;\s*align-self: flex-start;\s*min-height: 100vh;\s*min-height: 100dvh;/)
  })
})

describe('desktop polish: the card arrives at once, focused fields show one ring', () => {
  it('lets the split layout skip the logo wait (the brand panel keeps it; phones keep the whole sequence)', async () => {
    const { CARD_DELAY_MS, SPLIT_CARD_DELAY_MS } = await import('@/lib/brand/entranceTimeline')
    expect(CARD_DELAY_MS).toBe(60)
    expect(SPLIT_CARD_DELAY_MS).toBe(140)
    expect(read('components/auth/entrance/entranceVars.ts')).toContain("'--card-delay-split': ms(SPLIT_CARD_DELAY_MS)")
    const css = read('components/auth/entrance/entrance.module.css')
    // The phones' intro wait is untouched.
    expect(css).toContain("--card-delay: calc(var(--t-shine) + var(--t-shine-ms) + var(--t-hold) + var(--card-delay-base));")
    // On .main only (the card and back pill inherit it; the brand panel is outside), in the split query, none under Reduce Motion.
    expect(css).toMatch(/@media \(min-width: 1024px\), \(min-width: 600px\) and \(min-aspect-ratio: 1\/1\) and \(min-height: 560px\) \{\s*\.root\[data-entrance\] \.main \{\s*--card-delay: var\(--card-delay-split\);\s*\}\s*@media \(prefers-reduced-motion: reduce\) \{\s*\.root\[data-entrance\] \.main \{\s*--card-delay: 0ms;/)
  })

  it('drops the global focus outline on fields that draw their own ring, keeping keyboard focus visible', () => {
    const globals = read('app/globals.css')
    expect(globals).toContain('[data-focus-ring] input:focus-visible,.inp-consumer:focus-visible{outline:none;}')
    // After the global outline rule, both unlayered, so it wins.
    expect(globals.indexOf('[data-focus-ring] input:focus-visible')).toBeGreaterThan(globals.indexOf('input:not([type="checkbox"]):not([type="radio"])):focus-visible{outline:2px solid #0038B8'))
    const field = read('components/auth/entrance/TextField.tsx')
    expect(field).toContain('data-focus-ring=""')
    expect(field).toContain('focus-within:ring-2')
    expect(globals).toContain('.inp-consumer:focus{background-color:#fff;border-color:#0038b8;box-shadow:0 0 0 2px rgba(0,56,184,.35);}')
  })
})

describe('emails never wrap or overflow', () => {
  it('keeps every native text field on one line', () => {
    const field = app('components/TextField.tsx')
    expect(field).toContain('multiline={false}')
    expect(field).toContain('numberOfLines={1}')
    expect(field).toContain("writingDirection: rtlText ? 'rtl' : 'ltr'")
  })

  it('shows a long email on one line, its middle elided, isolated left-to-right', () => {
    const profile = app('app/(tabs)/profile.tsx')
    expect(profile.match(/<AppText ltr numberOfLines=\{1\} ellipsizeMode="middle"/g)).toHaveLength(3)
    expect(app('app/settings/privacy-security.tsx')).toContain('<AppText ltr numberOfLines={1} ellipsizeMode="middle" style={styles.email}>{user.email}</AppText>')
    // AppText wraps an `ltr` value in LRI / PDI inside a Hebrew paragraph.
    expect(app('components/AppText.tsx')).toContain('isolateLtr ? `\\u2066${children}\\u2069`')
  })

  it('truncates and isolates the website’s email displays', () => {
    expect(read('app/settings/privacy-security/page.tsx')).toContain('<bdi dir="ltr">{user.email}</bdi>')
    const profile = read('components/profile/ProfileSection.tsx')
    expect(profile.match(/truncate[^"]*" title=\{email\}><bdi dir="ltr">\{email\}<\/bdi>/g)).toHaveLength(2)
  })
})

describe('the image pipeline’s comments match its code', () => {
  it('describes the Raayonit cover band the rule actually uses', () => {
    expect([AMBIENT_COVER_MIN_RATIO, AMBIENT_COVER_MAX_RATIO]).toEqual([1.38, 1.78])
    const media = app('components/DealMedia.tsx')
    expect(media).toContain('1.38-1.78 landscape')
    expect(media).not.toContain('1.35-1.85')
    expect(dealPhotoFit({ width: 1600, height: 900 }, { ambient: true })).toBe('cover')
    expect(dealPhotoFit({ width: 1000, height: 1000 }, { ambient: true })).toBe('contain')
    expect(dealPhotoFit({ width: 1600, height: 900 }, { ambient: true, graphic: true })).toBe('contain')
  })

  it('overscans the blurred backdrop by the same 10% on both platforms', () => {
    expect(app('components/DealMedia.tsx')).toContain('const BACKDROP_ZOOM = 8.8')
    expect(app('components/DealMedia.tsx')).toContain('backdropSmall: { transform: [{ scale: BACKDROP_ZOOM }] }')
    expect(read('components/discover/DealMedia.tsx')).toContain('h-[12.5%] w-[12.5%] flex-shrink-0 scale-[8.8]')
    // The studio tint is 45% on both.
    expect(app('components/DealMedia.tsx')).toContain("backgroundColor: 'rgba(244, 246, 249, 0.45)'")
    expect(read('components/discover/DealMedia.tsx')).toContain('bg-[#F4F6F9]/45')
  })

  it('says an offer photo keeps its own shape unless the admin picks the 16:9 crop', () => {
    expect(read('lib/images/crop.ts')).toContain('An offer\'s photo is NOT cropped by default')
    expect(read('components/admin/ImageUploadField.tsx')).toContain("useState<'none' | '16:9'>('none')")
  })

  it('lists every Storage path the rules cover and denies the rest', () => {
    const rules = read('storage.rules')
    for (const path of ['match /avatars/{userId}', 'match /banners/{fileName}', 'match /logos/{fileName}', 'match /merchantDocs/{allPaths=**}', 'match /payouts/{allPaths=**}']) expect(rules, path).toContain(path)
    expect(rules).toMatch(/match \/\{allPaths=\*\*\} \{\s*allow read, write: if false;/)
    expect(rules).toContain('whatsapp_media/')
    expect(rules).not.toContain('holds three things')
  })
})
