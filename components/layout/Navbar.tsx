'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import BrandLockup from './BrandLockup'
import { usePathname, useRouter } from 'next/navigation'
import { signOut } from 'firebase/auth'
import { useLang } from '@/lib/i18n/useLang'
import { useRaayonitDisplay } from '@/lib/flags/raayonitDisplayStore'
import { useAuth } from '@/lib/firebase/useAuth'
import WishlistPopover from './WishlistPopover'
import { isNavLinkActive } from '@/lib/navActive'
import { useScrollSpy } from '@/lib/useScrollSpy'
import { useBodyScrollLock } from '@/lib/useBodyScrollLock'
import { auth } from '@/lib/firebase/config'
import { endWebSession } from '@/lib/account/webSession'
import { unregisterWebPushBeforeSignOut } from '@/lib/push/webPush'
import { updateUserLanguage } from '@/lib/firebase/users'
import type { Lang } from '@/lib/i18n/translations'
import { LANGUAGES } from '@/lib/i18n/languages'
import AccountMenu from './AccountMenu'
import MobileMenu from './MobileMenu'
import { ChevronDown, Globe, Settings } from 'lucide-react'

// The only homepage section the navbar scroll-spies on — Deals now goes to the
// /categories catalog instead of the #deals overview.
const HOME_ANCHOR_IDS = ['how'] as const

export default function Navbar() {
  const { lang, setLang, t, isRtl } = useLang()
  const raayonit = useRaayonitDisplay()
  const { user } = useAuth()
  const [langMenuOpen, setLangMenuOpen] = useState(false)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const langDropdownRef = useRef<HTMLDivElement>(null)
  const pathname = usePathname()
  const router = useRouter()

  const contentDir = isRtl ? 'rtl' : 'ltr'

  const activeAnchorId = useScrollSpy(HOME_ANCHOR_IDS, pathname === '/')

  const isActive = (href: string) => isNavLinkActive(pathname, href, activeAnchorId)
  // Hover tints only where there's a real pointer, so a tap never leaves one stuck on.
  const navLinkClass = (href: string) =>
    `transition truncate py-3 ${isActive(href) ? 'text-brand font-bold underline decoration-2 underline-offset-[9px]' : '[@media(hover:hover)]:hover:text-brand'}`
  const ariaCurrent = (href: string) => (isActive(href) ? ('page' as const) : undefined)

  // Both account buttons share size and shape (the design system's 12px
  // radius, globals.css .ds-btn); the transparent border keeps the blue one
  // exactly as tall as the outlined one. Each carries the .ds-btn shadow of its kind.
  const pillBase = 'tap-target inline-flex items-center text-meta font-bold tracking-tight px-4 py-2 rounded-xl border transition-colors'
  const accountPillClass = `${pillBase} bg-brand text-white border-transparent [@media(hover:hover)]:hover:bg-brandDark shadow-btn-primary`
  const accountSecondaryPillClass = `${pillBase} bg-white text-ink border-line shadow-btn-secondary [@media(hover:hover)]:hover:border-slate-300 [@media(hover:hover)]:hover:text-brand`

  useBodyScrollLock(mobileMenuOpen)

  useEffect(() => {
    function handleOutsideClick(e: PointerEvent) {
      if (langDropdownRef.current && !langDropdownRef.current.contains(e.target as Node)) {
        setLangMenuOpen(false)
      }
    }
    function handleEscape(e: KeyboardEvent) {
      if (e.key === 'Escape') setLangMenuOpen(false)
    }
    // pointerdown, not click: iOS Safari fires no click on a tap on plain
    // content, so a guest's tap elsewhere on the page wouldn't close the menu.
    document.addEventListener('pointerdown', handleOutsideClick)
    document.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('pointerdown', handleOutsideClick)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [])

  const closeMobileMenu = () => setMobileMenuOpen(false)

  const handleSignOut = async () => {
    closeMobileMenu()
    // This browser leaves the member's device list (Privacy & Security › Sessions).
    await unregisterWebPushBeforeSignOut(auth.currentUser)
    if (auth.currentUser) await endWebSession(auth.currentUser.uid)
    await signOut(auth)
    router.push('/')
  }

  const goHome = () => {
    closeMobileMenu()
    if (pathname === '/') {
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } else {
      router.push('/')
    }
  }

  const toggleLangMenu = (e: React.MouseEvent) => {
    e.stopPropagation()
    setLangMenuOpen((v) => !v)
  }

  const chooseLang = (code: Lang) => {
    setLang(code)
    setLangMenuOpen(false)
    if (user) updateUserLanguage(user.uid, code)
  }

  return (
    <>
      <nav className="navbar-safe-top fixed top-0 inset-x-0 z-[1000] bg-white/80 backdrop-blur-md border-b border-slate-200/60 shadow-sm">
        {/* The bar's physical order is locked in every language: logo on the
            left, language switcher and hamburger on the right (below lg a
            member's bar is just the logo and the hamburger, language living
            in Settings; a guest keeps the language switcher beside the
            hamburger, so they can switch before signing up). dir="ltr" stops
            Hebrew's html[dir=rtl] from mirroring it; the centre links get the
            page direction back so they still read in the language's order.
            The bar spans the full width, so the logo sits on the start edge and the account
            controls on the end edge, on the same gutters as the page's rails. From lg it's three columns, the outer two equal, so the links sit
            in the true centre of the bar rather than of the space between the
            logo and the (wider) account controls. */}
        <div dir="ltr" className="relative w-full px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3 lg:grid lg:grid-cols-[1fr_minmax(0,max-content)_1fr] lg:gap-6">
          <a href="/" onClick={(e) => { e.preventDefault(); goHome() }} className="flex items-center gap-2 flex-shrink-0 tap-target justify-self-start">
            <BrandLockup label={t('brand_lockup_label')} />
          </a>

          <div dir={contentDir} className="hidden lg:flex min-w-0 items-center justify-center gap-3 xl:gap-6 whitespace-nowrap text-meta font-semibold text-slate-600">
            {user ? (
              <>
                {/* Members get Home, Explore Perks, My Pass and Support;
                    "How it works" is a guest section they never see */}
                <a href="/" onClick={(e) => { e.preventDefault(); goHome() }} aria-current={ariaCurrent('/')} className={navLinkClass('/')}>{t('nav_home')}</a>
                <Link href="/categories" aria-current={ariaCurrent('/categories')} className={navLinkClass('/categories')}>{t('nav_cta')}</Link>
                {raayonit && <Link href="/raayonit" aria-current={ariaCurrent('/raayonit')} className={navLinkClass('/raayonit')}>{t('nav_raayonit')}</Link>}
                <Link href="/member" aria-current={ariaCurrent('/member')} className={navLinkClass('/member')}>{t('nav_my_pass')}</Link>
                <Link href="/support" aria-current={ariaCurrent('/support')} className={navLinkClass('/support')}>{t('nav_support')}</Link>
              </>
            ) : (
              <>
                <a href="/" onClick={(e) => { e.preventDefault(); goHome() }} aria-current={ariaCurrent('/')} className={navLinkClass('/')}>{t('nav_home')}</a>
                <Link href="/categories" aria-current={ariaCurrent('/categories')} className={navLinkClass('/categories')}>{t('nav_deals')}</Link>
                <Link href="/#how" aria-current={ariaCurrent('/#how')} className={navLinkClass('/#how')}>{t('nav_how')}</Link>
                {/* From 1280px: below that, the guest bar has no room for a seventh
                    link in Russian, Spanish or French, so About is in the footer
                    (and, under 1024px, the drawer). */}
                <Link href="/about" aria-current={ariaCurrent('/about')} className={`${navLinkClass('/about')} hidden xl:inline`}>{t('nav_about')}</Link>
                <Link href="/business" aria-current={ariaCurrent('/business')} className={navLinkClass('/business')}>{t('nav_partner')}</Link>
                <Link href="/support" aria-current={ariaCurrent('/support')} className={navLinkClass('/support')}>{t('nav_support')}</Link>
              </>
            )}
          </div>

          <div className="flex items-center gap-2.5 lg:gap-3 flex-shrink-0 justify-self-end">
            {/* Members' saved perks: the heart beside the avatar at every width (a popover from lg, a bottom sheet below it); on /profile the Settings gear takes its place */}
            {user && (pathname === '/profile' ? (
              // The Profile page swaps the heart for the Settings gear: same slot, same 40px circle, so the bar never shifts (native twin: SettingsHeaderButton)
              <Link
                href="/settings"
                aria-label={t('settings_gear_label')}
                className="tap-target relative inline-flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full border border-slate-200/80 bg-white text-ink transition-colors [-webkit-tap-highlight-color:transparent] [@media(hover:hover)]:hover:bg-slate-50"
              >
                <Settings aria-hidden="true" className="h-[18px] w-[18px]" strokeWidth={1.75} />
              </Link>
            ) : (
              <WishlistPopover />
            ))}
            {/* Account actions (desktop only): the blue and white capsules (signed out) or the avatar pill (signed in), then a hairline before the language picker */}
            <div className="hidden lg:flex items-center gap-4">
              {user ? (
                // Avatar + name pill; Profile, My Pass, Settings and Sign Out live in its menu
                <AccountMenu onSignOut={handleSignOut} />
              ) : (
                <>
                  {/* Sign Up is the blue pill; Sign In the white one beside the language switcher */}
                  <Link href="/signup" className={accountPillClass}>{t('signup_title')}</Link>
                  <Link href="/login" className={accountSecondaryPillClass}>{t('nav_login')}</Link>
                </>
              )}
            </div>
            <div className="hidden lg:block h-4 w-[1px] bg-slate-200 mx-1" aria-hidden="true" />

            {/* Language dropdown — the menu is pinned under the trigger's right
                edge inline, overriding globals.css's html[dir=rtl] left:0 rule
                (written for when the switcher sat on the left in Hebrew). Guests
                get it at every width; members only from lg, as below that
                their drawer's Settings link holds Language & Region */}
            <div className={`lang-dropdown${user ? ' hidden lg:block' : ''}`} ref={langDropdownRef}>
              {/* A plain trigger (no capsule) so it doesn't compete with the account buttons */}
              <button
                type="button"
                onClick={toggleLangMenu}
                aria-expanded={langMenuOpen}
                aria-haspopup="true"
                className="tap-target flex items-center gap-1.5 text-meta font-semibold text-slate-600 rounded-lg px-2.5 py-1.5 [@media(hover:hover)]:hover:bg-slate-100 [@media(hover:hover)]:hover:text-ink transition-colors"
              >
                <Globe aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>{lang.toUpperCase()}</span>
                <ChevronDown aria-hidden="true" className={`h-3 w-3 transition-transform duration-200 ${langMenuOpen ? 'rotate-180' : ''}`} strokeWidth={2} />
              </button>
              <div dir={contentDir} className={`lang-menu ${langMenuOpen ? 'show' : ''}`} style={{ right: 0, left: 'auto' }}>
                {/* Real buttons, so the options are reachable by keyboard */}
                {LANGUAGES.map((l) => (
                  <button
                    key={l.code}
                    type="button"
                    lang={l.code}
                    aria-current={lang === l.code || undefined}
                    className={`lang-item w-full text-start ${lang === l.code ? 'active-lang' : ''}`}
                    onClick={() => chooseLang(l.code)}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Hamburger (mobile/tablet only): a 40px frosted tile with a
                hairline (44px to the touch, tap-target), its three fine bars
                folding into an X while the drawer is open (globals.css .hamburger). */}
            <button
              type="button"
              className="lg:hidden tap-target flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200/80 bg-white/80 shadow-btn-secondary backdrop-blur-sm [-webkit-tap-highlight-color:transparent] transition-[background-color,transform] duration-200 [@media(hover:hover)]:hover:bg-slate-50 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100"
              onClick={() => { setLangMenuOpen(false); setMobileMenuOpen((v) => !v) }}
              aria-label={t('nav_menu_label')}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-menu"
            >
              <span aria-hidden="true" className={`hamburger ${mobileMenuOpen ? 'open' : ''}`}><span></span><span></span><span></span></span>
            </button>
          </div>
        </div>
      </nav>

      <MobileMenu isOpen={mobileMenuOpen} onClose={closeMobileMenu} onGoHome={goHome} t={t} isLoggedIn={!!user} onSignOut={handleSignOut} activeAnchorId={activeAnchorId} />
    </>
  )
}
