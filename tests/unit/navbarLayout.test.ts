import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { LangContext } from '@/lib/i18n/LangProvider'
import { RTL_LANGS, translations, Lang, TranslationKey } from '@/lib/i18n/translations'
import { APP_VERSION } from '@/lib/config'

const authState: { user: { uid: string } | null } = { user: null }

vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: () => {} }) }))
vi.mock('firebase/auth', () => ({ signOut: vi.fn() }))
vi.mock('@/lib/firebase/config', () => ({ auth: {} }))
vi.mock('@/lib/firebase/users', () => ({ updateUserLanguage: vi.fn() }))
vi.mock('@/lib/firebase/useAuth', () => ({ useAuth: () => ({ user: authState.user, loading: false }) }))
const wishlistState: { wishlistIds: string[] } = { wishlistIds: [] }
// The badges show wishlistCount (saved perks whose offer still exists); here every id resolves.
vi.mock('@/lib/firebase/useWishlist', () => ({ useWishlist: () => ({ ...wishlistState, wishlistCount: wishlistState.wishlistIds.length }) }))

const { default: Navbar } = await import('@/components/layout/Navbar')

function render(lang: Lang, { loggedIn = false } = {}) {
  authState.user = loggedIn ? { uid: 'u1' } : null
  const t = (key: TranslationKey) => translations[lang][key]
  const isRtl = (RTL_LANGS as readonly string[]).includes(lang)
  return renderToStaticMarkup(
    createElement(LangContext.Provider, { value: { lang, setLang: () => {}, t, isRtl } }, createElement(Navbar))
  )
}

// The bar's physical order is fixed in every language: logo left, language
// switcher then hamburger on the right — Hebrew must not mirror it.
describe('navbar layout lock', () => {
  const cases = (['en', 'he'] as const).flatMap((lang) => [false, true].map((loggedIn) => ({ lang, loggedIn })))

  it.each(cases)('keeps logo → language switcher → hamburger left-to-right ($lang, loggedIn=$loggedIn)', ({ lang, loggedIn }) => {
    const html = render(lang, { loggedIn })
    const nav = html.slice(0, html.indexOf('</nav>'))
    expect(nav).toMatch(/<nav[^>]*><div dir="ltr"/)

    const logo = nav.indexOf(`aria-label="${translations[lang].brand_lockup_label}"`)
    const langSwitch = nav.indexOf('lucide-globe')
    const hamburger = nav.indexOf(`aria-label="${translations[lang].nav_menu_label}"`)
    expect(logo).toBeGreaterThan(-1)
    expect(logo).toBeLessThan(langSwitch)
    expect(langSwitch).toBeLessThan(hamburger)
  })

  it('wears the solo GoLandly lockup: the mark and the wordmark, never the Raayonit logo', () => {
    const nav = render('en')
    expect(nav).toContain('src="/logo-mark.png"')
    expect(nav).toContain('GoLandly')
    expect(nav).not.toContain('raayonit-logo.png')
    expect(nav).not.toContain('opacity-20')
  })

  it('anchors the language menu under the right-hand trigger in every direction', () => {
    for (const lang of ['en', 'he'] as const) {
      expect(render(lang)).toMatch(/class="lang-menu[^"]*" style="right:0;left:auto"/)
    }
  })

  it('lets the centre links and language menu follow the page direction', () => {
    const he = render('he')
    expect(he).toMatch(/<div dir="rtl" class="hidden lg:flex/)
    expect(he).toMatch(/<div dir="rtl" class="lang-menu/)
    expect(render('en')).toMatch(/<div dir="ltr" class="hidden lg:flex/)
  })

  it('leaves the mobile drawer to the page direction', () => {
    const he = render('he')
    const drawer = he.slice(he.indexOf('</nav>'))
    // The unfolded-screen scrim (hidden on phones) comes first, then the drawer.
    expect(drawer).toMatch(/^<\/nav><div aria-hidden="true" class="mobile-menu-scrim ?"><\/div><div id="mobile-menu" class="mobile-menu/)
    expect(drawer).not.toContain('dir="ltr"')
  })

  it('never locks the language switcher (the old /business English lock is gone)', () => {
    const html = render('he')
    expect(html).not.toContain('lang-locked')
    expect(html).toContain('>HE<')
    expect(html).toMatch(/<div dir="rtl" class="hidden lg:flex/)
  })
})

describe('desktop Deals link', () => {
  it.each(['en', 'he'] as const)('opens the /categories catalog, not the #deals overview (%s)', (lang) => {
    const nav = render(lang).slice(0, render(lang).indexOf('</nav>'))
    expect(nav).toMatch(new RegExp(`href="/categories">${translations[lang].nav_deals}<`))
    expect(nav).not.toContain('href="/#deals"')
  })
})

describe('mobile drawer', () => {
  const drawer = (lang: Lang, loggedIn = false) => {
    const html = render(lang, { loggedIn })
    return html.slice(html.indexOf('</nav>'))
  }

  it('leads guests with Home, then the consumer links', () => {
    const d = drawer('en')
    const home = d.search(new RegExp(`<a [^>]*href="/"[^>]*>(?:(?!</a>).)*>${translations.en.nav_home}<`))
    expect(home).toBeGreaterThan(-1)
    expect(home).toBeLessThan(d.indexOf('href="/#how"'))
    expect(d.indexOf('href="/#how"')).toBeLessThan(d.indexOf('href="/business"'))
    expect(d.indexOf('href="/business"')).toBeLessThan(d.indexOf('href="/support"'))
    expect(d).not.toContain('href="/olim"')
    expect(d).not.toContain('href="/#deals"')
  })

  it('sends guests to the /categories catalog from Deals, right after Home', () => {
    const d = drawer('en')
    const deals = d.search(new RegExp(`href="/categories">(?:(?!</a>).)*>${translations.en.nav_deals}<`))
    expect(deals).toBeGreaterThan(-1)
    expect(deals).toBeGreaterThan(d.indexOf(`>${translations.en.nav_home}<`))
    expect(deals).toBeLessThan(d.indexOf('href="/#how"'))
  })

  it.each(['en', 'he'] as const)('lists Partner with Us after How It Works, before About and Support, styled like its neighbours (%s)', (lang) => {
    const d = drawer(lang)
    const link = d.match(/<a class="([^"]*)" href="\/business">(.*?)<\/a>/)!
    expect(link[2]).toContain('lucide-handshake')
    expect(link[2]).toContain(`>${translations[lang].nav_partner}<`)
    expect(link[1]).toBe(d.match(/<a class="([^"]*)" href="\/about">/)![1])
    const partner = d.indexOf('href="/business"')
    expect(partner).toBeGreaterThan(d.indexOf('href="/#how"'))
    expect(partner).toBeLessThan(d.indexOf('href="/about"'))
    expect(d.indexOf('href="/about"')).toBeLessThan(d.indexOf('href="/support"'))
  })

  it('never offers members Partner with Us or any business link', () => {
    const d = drawer('en', true)
    expect(d).not.toContain('href="/business')
    expect(d).not.toContain(`>${translations.en.nav_partner}<`)
  })

  it('offers one Sign In button with a quiet sign-up link, and no Explore Perks button', () => {
    const d = drawer('he')
    expect(d).not.toContain(`>${translations.he.nav_cta}<`)
    expect(d).toMatch(/class="ds-btn ds-btn-primary ds-btn-md w-full" href="\/login">התחברות</)
    expect(d.indexOf('href="/signup"')).toBeGreaterThan(d.indexOf('href="/login"'))
    expect(d).toContain(translations.he.nav_new_to_landly)
  })

  it('spaces the language switcher and the close button apart', () => {
    const html = render('en')
    expect(html).toMatch(/<div class="flex items-center gap-2.5 lg:gap-3 flex-shrink-0 justify-self-end">/)
  })
})

describe('header account actions', () => {
  it.each(['en', 'ru', 'es', 'fr', 'he'] as const)('signed out: blue Sign Up pill, then white Sign In pill, then the language switcher (%s)', (lang) => {
    const html = render(lang)
    const nav = html.slice(0, html.indexOf('</nav>'))
    const t = translations[lang]
    expect(nav).not.toContain(`>${t.nav_cta}<`)
    const signUp = nav.search(new RegExp(`class="[^"]*bg-brand text-white[^"]*" href="/signup">${t.signup_title}<`))
    const signIn = nav.search(new RegExp(`class="[^"]*bg-white[^"]*" href="/login">${t.nav_login}<`))
    expect(signUp).toBeGreaterThan(-1)
    expect(signIn).toBeGreaterThan(signUp)
    expect(signIn).toBeLessThan(nav.indexOf('lucide-globe'))
  })

  it.each(['en', 'he'] as const)('signed in: the bar links are Home, Explore Perks, Raayonit Card, My Pass and Support (%s)', (lang) => {
    const html = render(lang, { loggedIn: true })
    const nav = html.slice(0, html.indexOf('</nav>'))
    const t = translations[lang]
    const centre = nav.slice(nav.indexOf('class="hidden lg:flex'), nav.indexOf('class="flex items-center gap-2.5 lg:gap-3 flex-shrink-0 justify-self-end"'))
    const hrefs = [...centre.matchAll(/href="([^"]*)"/g)].map((m) => m[1])
    expect(hrefs).toEqual(['/', '/categories', '/raayonit', '/member', '/support'])
    expect(centre).not.toContain('/wishlist')
    for (const label of [t.nav_home, t.nav_cta, t.nav_raayonit, t.nav_my_pass, t.nav_support]) expect(centre).toContain(`>${label}<`)
    // The avatar menu is the account: no Profile text link in the bar.
    expect(centre).not.toContain(`>${t.nav_profile}<`)
    // On / the Home link is the current page.
    expect(centre).toMatch(new RegExp(`href="/"[^>]*aria-current="page"[^>]*>${t.nav_home}<`))
  })

  it('signed in: the avatar pill hides the first name until xl so five links fit at 1024px', () => {
    const nav = render('en', { loggedIn: true }).split('</nav>')[0]
    const pill = nav.slice(nav.indexOf('aria-haspopup="menu"'), nav.indexOf('</button>', nav.indexOf('aria-haspopup="menu"')))
    expect(pill).toMatch(/<span dir="ltr" class="hidden xl:inline /)
  })

  it('signed out: the bar still offers Home', () => {
    const nav = render('en').slice(0, render('en').indexOf('</nav>'))
    expect(nav).toMatch(new RegExp(`href="/"[^>]*>${translations.en.nav_home}<`))
  })

  it.each(['en', 'he'] as const)('signed in: an avatar pill opens the account menu instead of a plain Sign Out button (%s)', (lang) => {
    const html = render(lang, { loggedIn: true })
    const nav = html.slice(0, html.indexOf('</nav>'))
    const t = translations[lang]
    expect(nav).toMatch(new RegExp(`<button type="button" aria-haspopup="menu" aria-expanded="false" aria-label="${t.account_menu_label}"`))
    expect(nav).toContain('ds-avatar-fallback')
    expect(nav).not.toContain('lucide-log-out')
    expect(nav).not.toContain(`>${t.nav_logout}<`)
    // The pill sits before the divider and the language picker.
    expect(nav.indexOf('aria-haspopup="menu"')).toBeLessThan(nav.indexOf('lucide-globe'))
  })

  it('signed in: drops the How it works link and never offers Making Aliyah', () => {
    const html = render('en', { loggedIn: true })
    const nav = html.slice(0, html.indexOf('</nav>'))
    const drawer = html.slice(html.indexOf('</nav>'))
    for (const part of [nav, drawer]) {
      expect(part).not.toContain('href="/#how"')
      expect(part).not.toContain('href="/olim"')
    }
  })

  it.each(['en', 'he'] as const)('signed in: the drawer runs member card, Home, My Pass, Explore Perks, Raayonit Card, then Settings (%s)', (lang) => {
    const html = render(lang, { loggedIn: true })
    const drawer = html.slice(html.indexOf('</nav>'))
    const t = translations[lang]
    expect([...drawer.matchAll(/href="([^"]*)"/g)].map((m) => m[1])).toEqual(['/profile', '/', '/member', '/categories', '/raayonit', '/settings', '/terms', '/privacy', '/accessibility', '/terms#cancellation'])
    expect(drawer).toContain(`>${t.nav_home}<`)
    expect(drawer).not.toContain(`>${t.nav_perks}<`)
    // Preferences live on /settings now: no accordions, language buttons or security in the drawer; the legal pages have their own section.
    expect(drawer).not.toContain('aria-expanded')
    expect(drawer).not.toMatch(/<button[^>]*lang="[a-z]{2}"/)
    expect(drawer).toContain(t.nav_legal_group.replace('&', '&amp;'))
    expect(drawer).not.toContain('lucide-bell')
  })

  it.each(['en', 'he'] as const)('signed in: the member card is a soft /profile card with only the avatar and name (%s)', (lang) => {
    const html = render(lang, { loggedIn: true })
    const drawer = html.slice(html.indexOf('</nav>'))
    const card = drawer.match(/<a [^>]*href="\/profile"[^>]*>(.*?)<\/a>/)!
    const cls = card[0].match(/class="([^"]*)"/)![1].split(' ')
    for (const c of ['tap-target', 'rounded-2xl', 'border-slate-100', 'bg-slate-50', 'p-4', 'active:bg-slate-100']) expect(cls).toContain(c)
    expect(card[1]).toContain('ds-avatar-fallback')
    expect(card[1]).toContain('width:44px')
    // The test member has no profile, so the card names the destination instead.
    expect(card[1]).toContain('<span class="min-w-0 flex-1 truncate text-base font-bold text-ink">' + translations[lang].nav_profile + '</span>')
    // No email, badge or chevron.
    expect(card[1]).not.toContain('@')
    expect(card[1]).not.toContain('rounded-full bg-emerald')
    expect(card[1]).not.toContain('lucide-chevron')
  })

  it.each(['en', 'ru', 'es', 'fr', 'he'] as const)('signed in: My Pass is a plain link row to /member right under Home, with no promo card (%s)', (lang) => {
    const html = render(lang, { loggedIn: true })
    const drawer = html.slice(html.indexOf('</nav>'))
    const t = translations[lang]
    const home = drawer.match(/<a [^>]*href="\/"[^>]*>.*?<\/a>/)!
    const pass = drawer.match(/<a class="([^"]*)" href="\/member">(.*?)<\/a>/)!
    // Home is immediately followed by My Pass.
    expect(drawer.indexOf(pass[0])).toBe(drawer.indexOf(home[0]) + home[0].length)
    // Same 48px row as the other links: no gradient, no card.
    const homeClass = home[0].match(/class="([^"]*)"/)![1]
    expect(pass[1].replace(/ text-brand bg-brandLight| text-ink/, '')).toBe(homeClass.replace(/ text-brand bg-brandLight| text-ink/, ''))
    for (const c of ['min-h-[48px]', 'rounded-xl', 'active:bg-slate-100']) expect(pass[1].split(' ')).toContain(c)
    expect(pass[2]).toContain('lucide-qr-code')
    expect(pass[2]).toContain('>' + t.nav_my_pass + '<')
    const links = drawer.slice(drawer.indexOf(home[0]), drawer.indexOf('href="/settings"'))
    expect(links).not.toContain('href="/olim"')
    expect(links).not.toContain('lucide-chevron')
    expect(drawer).not.toContain('bg-[linear-gradient')
    expect(drawer).not.toContain(t.nav_pass_title)
  })

  it.each(['en', 'he'] as const)('signed in: Sign Out is a red destructive button in the sticky, safe-area footer (%s)', (lang) => {
    const html = render(lang, { loggedIn: true })
    const drawer = html.slice(html.indexOf('</nav>'))
    const footer = drawer.match(/<div class="sticky bottom-0[^"]*" style="padding-bottom:calc\(0\.75rem \+ env\(safe-area-inset-bottom\)\)">(.*?)<\/div>/)!
    const button = footer[1].match(/<button type="button" class="([^"]*)">(.*?)<\/button>/)!
    const cls = button[1].split(' ')
    for (const c of ['h-12', 'w-full', 'rounded-[14px]', 'border-red-200', 'text-red-600', '[@media(hover:hover)]:hover:bg-red-50', 'active:bg-red-100']) expect(cls).toContain(c)
    expect(button[2]).toContain(`${translations[lang].nav_logout}`)
    // Sign Out is the last thing in the drawer: no legal links below it.
    expect(drawer.indexOf('href="/terms"')).toBeLessThan(drawer.indexOf('class="sticky bottom-0'))
  })

  it('signed in: the heart sits before the avatar menu, with no badge while nothing is saved', () => {
    wishlistState.wishlistIds = []
    const nav = render('en', { loggedIn: true }).split('</nav>')[0]
    const heart = nav.match(/<button [^>]*aria-label="Wishlist"[^>]*>(.*?)<\/button>/)!
    expect(heart).not.toBeNull()
    expect(heart[0]).toContain('h-10 w-10 ')
    expect(heart[0]).toContain('aria-haspopup="dialog"')
    expect(heart[1]).toContain('lucide-heart')
    expect(heart[1]).not.toContain('bg-brand')
    expect(nav.indexOf('aria-label="Wishlist"')).toBeLessThan(nav.indexOf(`aria-label="${translations.en.account_menu_label}"`))
    // Not a link any more: the saved perks open in place.
    expect(nav).not.toContain('href="/wishlist"')
  })

  it('signed in: the heart badge shows the count in an LTR island and caps at 99+', () => {
    wishlistState.wishlistIds = ['a', 'b', 'c']
    let nav = render('en', { loggedIn: true }).split('</nav>')[0]
    expect(nav).toMatch(/<span class="absolute -top-1 -end-1 [^"]*bg-brand[^"]*"><bdi dir="ltr" class="tabular-nums">3<\/bdi><\/span>/)
    expect(nav).toContain('aria-label="Wishlist (3)"')
    wishlistState.wishlistIds = Array.from({ length: 120 }, (_, i) => String(i))
    nav = render('he', { loggedIn: true }).split('</nav>')[0]
    expect(nav).toContain('>99+</bdi>')
    wishlistState.wishlistIds = []
  })

  it('signed out: no heart in the bar', () => {
    expect(render('en').split('</nav>')[0]).not.toContain('lucide-heart')
  })

  it('signed in: from lg the bar is three columns with equal outer columns, so the links sit in the true centre', () => {
    const nav = render('en', { loggedIn: true }).split('</nav>')[0]
    expect(nav).toMatch(/<div dir="ltr" class="[^"]*lg:grid lg:grid-cols-\[1fr_minmax\(0,max-content\)_1fr\][^"]*">/)
    expect(nav).toMatch(/<a href="\/" class="[^"]*justify-self-start[^"]*">/)
    expect(nav).toContain('class="flex items-center gap-2.5 lg:gap-3 flex-shrink-0 justify-self-end"')
  })

  it('signed in: no dialogs are mounted (Privacy & Security is its own page, /settings/privacy-security)', () => {
    const html = render('en', { loggedIn: true })
    expect(html).not.toContain('<dialog')
  })
})

describe('header has no business icon', () => {
  it.each([false, true])('no store icon or business-login shortcut (loggedIn=%s)', (loggedIn) => {
    const html = render('en', { loggedIn })
    const nav = html.slice(0, html.indexOf('</nav>'))
    expect(nav).not.toContain('lucide-store')
    expect(nav).not.toContain('href="/business/login"')
    if (!loggedIn) expect(nav).toContain('href="/business"')
  })
})

describe('button hierarchy', () => {
  it('navbar: blue Sign Up pill and white Sign In pill, same size and shape, gap-4 apart', () => {
    const html = render('en')
    const nav = html.slice(0, html.indexOf('</nav>'))
    expect(nav).toMatch(/<div class="hidden lg:flex items-center gap-4"><a class="[^"]*" href="\/signup">/)
    const signUp = nav.match(/<a class="([^"]*)" href="\/signup">([^<]*)<\/a>/)!
    const signIn = nav.match(/<a class="([^"]*)" href="\/login">([^<]*)<\/a>/)!
    expect(signUp[2]).toBe('Sign Up')
    expect(signIn[2]).toBe('Sign In')
    const upClasses = signUp[1].split(' ')
    const inClasses = signIn[1].split(' ')
    for (const c of ['bg-brand', 'text-white', 'font-bold', '[@media(hover:hover)]:hover:bg-brandDark', 'border-transparent', 'shadow-btn-primary']) expect(upClasses).toContain(c)
    for (const c of ['bg-white', 'text-ink', 'border-line', '[@media(hover:hover)]:hover:border-slate-300', '[@media(hover:hover)]:hover:text-brand', 'shadow-btn-secondary']) expect(inClasses).toContain(c)
    // Identical box: same padding, text size, radius and a 1px border on both.
    for (const c of ['px-4', 'py-2', 'text-meta', 'rounded-xl', 'tracking-tight', 'border']) {
      expect(upClasses).toContain(c)
      expect(inClasses).toContain(c)
    }
  })

  it('hero: Get Started and Sign In are the design-system pair, wrapping long labels', async () => {
    const { default: Hero } = await import('@/components/home/Hero')
    const t = (key: TranslationKey) => translations.he[key]
    const html = renderToStaticMarkup(
      createElement(LangContext.Provider, { value: { lang: 'he', setLang: () => {}, t, isRtl: true } }, createElement(Hero, { features: [] }))
    )
    // Whole class lists, so two classes run together (a lost space) fail here.
    expect(html.match(/<a class="([^"]*)" href="\/signup">/)![1]).toBe('ds-btn ds-btn-primary ds-btn-wrap')
    expect(html.match(/<a class="([^"]*)" href="\/login">/)![1]).toBe('ds-btn ds-btn-secondary ds-btn-wrap')
    // Side by side from 380px, stacked full width below.
    expect(html).toContain('max-[379px]:flex-col max-[379px]:items-stretch')
    // "Get Started" (בואו נתחיל), with its arrow mirrored for right-to-left.
    expect(html).toContain('>בואו נתחיל<')
    expect(html).toMatch(/lucide-arrow-right h-4 w-4 rtl:-scale-x-100/)
  })
})

describe('mobile drawer: signed-out layout', () => {
  const drawer = (lang: Lang, loggedIn = false) => {
    const html = render(lang, { loggedIn })
    return html.slice(html.indexOf('</nav>'))
  }

  it.each(['en', 'he'] as const)('gives every guest link the same 20px fine-stroke vector glyph in a 40px tinted tile, with no images (%s)', (lang) => {
    const d = drawer(lang)
    const links = d.slice(0, d.indexOf('href="/settings"'))
    for (const icon of ['house', 'gift', 'list-checks', 'handshake', 'info', 'headset']) {
      expect(links).toMatch(new RegExp(`stroke-width="1.75"[^>]*class="lucide lucide-${icon}[^"]* h-5 w-5"`))
    }
    expect(links).not.toContain('fa-')
    // One 40px tile for every row: same box, tint and hairline, 4px clear of the 48px row.
    const tiles = links.match(/<span class="[^"]*w-10 h-10[^"]*"/g)!
    expect(tiles.length).toBeGreaterThanOrEqual(6)
    for (const tile of tiles) expect(tile).toBe('<span class="flex-shrink-0 flex items-center justify-center w-10 h-10 rounded-xl border border-brand/10 bg-brandTint text-brand"')
    expect(d).not.toContain('<img')
  })

  it('gives every menu item a 48px rounded touch target', () => {
    const d = drawer('en')
    for (const href of ['/#how', '/support', '/business']) {
      const cls = d.match(new RegExp(`class="([^"]*)" href="${href}"`))![1]
      expect(cls).toContain('min-h-[48px]')
      expect(cls).toContain('rounded-xl')
      expect(cls).toContain('active:bg-slate-100')
    }
  })

  it.each(['en', 'he'] as const)('runs links, then Settings, then Sign In, Sign Up and the contact line, with no promo card (%s)', (lang) => {
    const d = drawer(lang)
    const t = translations[lang]
    expect(d).not.toContain('Live Israel Like a Local')
    expect(d).toMatch(/class="ds-btn ds-btn-primary ds-btn-md w-full" href="\/login">/)
    expect(d.indexOf('href="/settings"')).toBeGreaterThan(d.indexOf('href="/business"'))
    expect(d.indexOf('href="/login"')).toBeGreaterThan(d.indexOf('href="/settings"'))
    expect(d.indexOf('href="/signup"')).toBeGreaterThan(d.indexOf('href="/login"'))
    expect(d.indexOf('contact@golandly.com')).toBeGreaterThan(d.indexOf('href="/signup"'))
    expect(d).toContain('<bdi>GoLandly</bdi>')
    expect(d).not.toContain('Ltd')
    // Guests get no Sign Out; the legal pages sit in their own section.
    expect(d).not.toContain(`>${t.nav_logout}<`)
    for (const href of ['/terms', '/privacy', '/accessibility']) expect(d).toContain(`href="${href}"`)
  })
})

describe('mobile drawer: Settings link', () => {
  it.each(['en', 'ru', 'es', 'fr', 'he'] as const)('is one gear row with a direction-aware chevron that opens /settings, for guests and members (%s)', (lang) => {
    const t = translations[lang]
    for (const loggedIn of [false, true]) {
      const html = render(lang, { loggedIn })
      const d = html.slice(html.indexOf('</nav>'))
      const link = d.match(/<a class="([^"]*)" href="\/settings">(.*?)<\/a>/)!
      for (const c of ['min-h-[48px]', 'rounded-xl', '[@media(hover:hover)]:hover:bg-slate-50', 'active:bg-slate-100']) expect(link[1].split(' ')).toContain(c)
      expect(link[2]).toContain('lucide-settings')
      expect(link[2]).toContain('>' + t.nav_settings_heading + '<')
      expect(link[2]).toMatch(/lucide-chevron-right[^"]*rtl:-scale-x-100/)
      expect(d.match(/<h2/g)).toHaveLength(1)
    }
  })
})

describe('mobile drawer: Home link', () => {
  it.each(['en', 'ru', 'es', 'fr', 'he'] as const)('is the first item, styled like the others (%s)', (lang) => {
    const html = render(lang)
    const d = html.slice(html.indexOf('</nav>'))
    const firstTag = d.match(/<a [^>]*>(?:(?!<\/a>).)*<\/a>/)![0]
    expect(firstTag).toContain('href="/"')
    expect(firstTag).toContain('lucide-house')
    expect(firstTag).toContain(`<span class="min-w-0 flex-1">${translations[lang].nav_home}</span>`)
    const homeClass = firstTag.match(/class="([^"]*)"/)![1]
    const how = d.match(/<a class="([^"]*)" href="\/#how">/)![1]
    expect(homeClass).toContain('min-h-[48px]')
    expect(homeClass.replace(/ text-brand bg-brandLight| text-ink/, '')).toBe(how.replace(/ text-brand bg-brandLight| text-ink/, ''))
  })
})

describe('account capsules, divider and language picker', () => {
  const navOf = (lang: Lang, loggedIn = false) => {
    const html = render(lang, { loggedIn })
    return html.slice(0, html.indexOf('</nav>'))
  }

  it.each([false, true])('puts a hairline divider between the account buttons and the language picker (loggedIn=%s)', (loggedIn) => {
    const nav = navOf('en', loggedIn)
    const divider = nav.indexOf('<div class="hidden lg:block h-4 w-[1px] bg-slate-200 mx-1" aria-hidden="true"></div>')
    expect(divider).toBeGreaterThan(nav.indexOf(loggedIn ? 'aria-haspopup="menu"' : 'href="/login"'))
    expect(divider).toBeLessThan(nav.indexOf('lucide-globe'))
  })

  it('styles the language trigger as a plain, non-capsule control', () => {
    const trigger = navOf('en').match(/<button type="button" aria-expanded="false" aria-haspopup="true" class="([^"]*)">/)![1].split(' ')
    for (const c of ['[@media(hover:hover)]:hover:bg-slate-100', 'rounded-lg', 'px-2.5', 'py-1.5']) expect(trigger).toContain(c)
    expect(trigger).not.toContain('rounded-full')
    expect(trigger.filter((c) => c === 'border' || c.startsWith('border-'))).toEqual([])
  })

  it.each(['en', 'he'] as const)('lists all five languages as keyboard-reachable buttons, marking the current one (%s)', (lang) => {
    const nav = navOf(lang)
    const items = [...nav.matchAll(/<button type="button" lang="([a-z]{2})"( aria-current="true")? class="lang-item/g)]
    expect(items.map((m) => m[1])).toEqual(['en', 'ru', 'es', 'fr', 'he'])
    expect(items.filter((m) => m[2]).map((m) => m[1])).toEqual([lang])
    expect(nav).toContain(`>${lang.toUpperCase()}<`)
  })
})

describe('language picker placement', () => {
  it.each([false, true])('below lg a member\'s bar is only the logo and the hamburger; a guest keeps the language switcher (loggedIn=%s)', (loggedIn) => {
    const html = render('en', { loggedIn })
    const nav = html.slice(0, html.indexOf('</nav>'))
    // The account controls are desktop-only; the language switcher is too, for members.
    expect(nav).toContain(loggedIn ? '<div class="lang-dropdown hidden lg:block">' : '<div class="lang-dropdown">')
    expect(nav).toContain('class="hidden lg:block h-4 w-[1px] bg-slate-200 mx-1"')
    expect(nav).toContain('<div class="hidden lg:flex items-center gap-4">')
    expect(nav).not.toMatch(/class="[^"]*\bsm:(flex|block)\b/)
    // Members get the heart (a popover, not a link); guests have none.
    expect(nav.includes('lucide-heart')).toBe(loggedIn)
    expect(nav).toMatch(new RegExp(`<button type="button" class="lg:hidden [^"]*" aria-label="${translations.en.nav_menu_label}" aria-expanded="false" aria-controls="mobile-menu">`))
    expect(nav.indexOf('lucide-globe')).toBeLessThan(nav.indexOf(`aria-label="${translations.en.nav_menu_label}"`))
    expect(nav).toContain('<div class="flex items-center gap-2.5 lg:gap-3 flex-shrink-0 justify-self-end">')
  })

  it.each(['en', 'he'] as const)('the drawer has no language controls; the bar\'s globe and /settings carry them (%s)', (lang) => {
    for (const loggedIn of [true, false]) {
      const drawer = render(lang, { loggedIn }).split('</nav>')[1]
      expect(drawer).not.toMatch(/<button[^>]*lang="[a-z]{2}"/)
      expect(drawer).not.toContain('drawer-language-label')
      expect(drawer).toContain('href="/settings"')
    }
    // A guest still switches from the globe in the bar, at every width.
    const guestBar = render(lang).split('</nav>')[0]
    expect(guestBar).toContain('class="lang-dropdown"')
    expect(guestBar).toContain('lucide-globe')
  })
})
