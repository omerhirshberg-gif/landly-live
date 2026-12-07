'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { usePathname, useRouter } from '@/lib/admin/adminNavigation'
import { AdminCrumbProvider } from './AdminCrumbContext'
import AdminDocumentTitle from './AdminDocumentTitle'
import AdminGate from './AdminGate'
import AdminHeader from './AdminHeader'
import { DesktopSidebar, MobileDrawer } from './Sidebar'
import { logoutAdmin } from '@/lib/admin/adminSession'
import { useNeedsReplyCount } from '@/lib/admin/needsReply'
import { type AdminLocale } from '@/lib/admin/adminLocale'
import { AdminLocaleProvider, useAdminT } from '@/lib/admin/translations'
import { AdminThemeProvider, useAdminTheme } from '@/lib/admin/adminTheme'
import { AdminBasePathProvider } from '@/lib/admin/adminNavigation'
import { useMarkAdminPortal } from '@/lib/admin/adminPortalFlag'

// The admin has its own language (English or Hebrew, AdminLangSwitch) and its own background (dark or light, AdminThemeSwitch) and
// its own direction on the shell's wrapper, whatever the public site uses.
// Layout classes are logical (ps/pe, start/end) and user data carries
// dir="auto", so names in either script render correctly inside it.
//
// From md: a row of the inline sidebar and the page. Below md: the page at
// full width under the header, whose ☰ opens the drawer (./Sidebar.tsx).
const CANVAS = 'min-h-[var(--app-dvh)] bg-adm-canvas text-adm-text-2 antialiased'

// The sticky header's height, for pages that size themselves to the screen
// (AdminHeader): on phones a 3rem row between the notch (at least 0.75rem)
// and 0.75rem below; from md a 4rem row below the notch.
const SHELL_VARS = {
  '--admin-header-h': 'calc(max(env(safe-area-inset-top, 0px), 0.75rem) + 3.75rem)',
  '--admin-header-h-md': 'calc(4rem + env(safe-area-inset-top, 0px))',
} as React.CSSProperties

// Screens that fill the phone edge to edge below the header (the support
// inbox) instead of sitting in the padded, centred column; from md they're
// like every other page.
const FULL_BLEED = ['/admin/support']
const MAIN = 'mx-auto w-full min-w-0 max-w-[1600px] flex-1 px-4 pt-6 pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-6 xl:px-10 md:pt-8'
const MAIN_FULL_BLEED = 'flex w-full flex-1 flex-col md:mx-auto md:block md:min-w-0 md:max-w-[1600px] md:px-6 xl:px-10 md:pt-8 md:pb-[max(2rem,env(safe-area-inset-bottom))]'

export default function AdminShell({ children, initialLocale, basePath }: { children: React.ReactNode; initialLocale: AdminLocale; basePath: string }) {
  // Tells the site-wide widgets (WhatsApp, accessibility, passkey prompt) that this is the portal: the flag once mounted, the marker
  // below before hydration (lib/admin/adminPortalFlag.ts).
  useMarkAdminPortal()
  return (
    <AdminBasePathProvider base={basePath}>
      <span data-admin-portal="" hidden />
      <AdminLocaleProvider initialLocale={initialLocale}>
        <AdminThemeProvider>
          <AdminDocumentTitle />
          <AdminShellContent>{children}</AdminShellContent>
        </AdminThemeProvider>
      </AdminLocaleProvider>
    </AdminBasePathProvider>
  )
}

function AdminShellContent({ children }: { children: React.ReactNode }) {
  const { dir, locale } = useAdminT()
  const { theme } = useAdminTheme()
  // Gemini dark is the default; .adm-light switches every --adm-* token (app/globals.css).
  const themeClass = theme === 'light' ? 'adm-light' : ''
  const router = useRouter()
  const pathname = usePathname()
  const [isMobileOpen, setIsMobileOpen] = useState(false)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  // WhatsApp chats waiting for the team: badges on the ☰ and the nav item.
  // The inbox announces its own count (lib/admin/needsReply.ts).
  const needsReply = useNeedsReplyCount(pathname !== '/admin/login', { follow: pathname.startsWith('/admin/support') })

  // Escape, the backdrop or the close button: focus goes back to the menu button.
  const closeMenu = useCallback(() => {
    setIsMobileOpen(false)
    menuButtonRef.current?.focus()
  }, [])
  // A nav link: focus follows the navigation instead.
  const dismissMenu = useCallback(() => setIsMobileOpen(false), [])

  // Any navigation (a link, back/forward) closes the drawer.
  useEffect(() => {
    setIsMobileOpen(false)
  }, [pathname])

  // The cookie is cleared before the login page asks whether a session is still good.
  const logout = async () => {
    await logoutAdmin()
    router.push('/admin/login')
  }

  // The login page has no session to log out of yet: no sidebar, its own centered card.
  if (pathname === '/admin/login') {
    return (
      <AdminGate>
        <div className={`${CANVAS} admin-scale ${themeClass} ${locale === 'he' ? 'admin-he' : ''}`} dir={dir}>
          {children}
        </div>
      </AdminGate>
    )
  }

  return (
    <AdminGate>
      <AdminCrumbProvider>
        <div className={`${CANVAS} admin-scale ${themeClass} flex ${locale === 'he' ? 'admin-he' : ''}`} style={SHELL_VARS} dir={dir}>
          <DesktopSidebar needsReply={needsReply} />
          <MobileDrawer open={isMobileOpen} onClose={closeMenu} onNavigate={dismissMenu} needsReply={needsReply} />
          <div className="flex min-h-[var(--app-dvh)] w-full min-w-0 flex-1 flex-col">
            <AdminHeader menuOpen={isMobileOpen} onOpenMenu={() => setIsMobileOpen(true)} menuButtonRef={menuButtonRef} needsReply={needsReply} onLogout={logout} />
            {/* Fills the space beside the sidebar, capped at 1600px so very wide monitors don't stretch it. */}
            <main className={FULL_BLEED.some((path) => pathname.startsWith(path)) ? MAIN_FULL_BLEED : MAIN}>
              {children}
            </main>
          </div>
        </div>
      </AdminCrumbProvider>
    </AdminGate>
  )
}
