import type { Metadata, Viewport } from 'next'
import { cookies } from 'next/headers'
import AdminShell from '@/components/admin/AdminShell'
import { ADMIN_LANG_COOKIE, parseAdminLocale } from '@/lib/admin/adminLocale'
import { adminPublicBase } from '@/lib/admin/adminRoute.server'

// Admin pages read "<page> | GoLandly Admin". The default is absolute: a plain
// default would get the root "%s | GoLandly" template appended to it.
export const metadata: Metadata = {
  title: { absolute: 'Admin Portal | GoLandly', template: '%s | GoLandly Admin' },
  robots: { index: false, follow: false },
}

// viewport-fit=cover makes env(safe-area-inset-*) report the notch and home
// indicator, which the admin header, drawer and sticky form actions pad for.
// interactive-widget=resizes-content makes Android Chrome shrink the layout
// (and so dvh) for the keyboard, keeping the support reply box above it; iOS
// ignores it, and the inbox follows window.visualViewport there instead
// (lib/admin/useVisualViewport.ts). The admin is Gemini dark by default, so the
// browser chrome is too (the settings menu's Light background swaps it, lib/admin/adminTheme.tsx).
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
  themeColor: '#131314',
}

// The admin's language comes from its own cookie (lib/admin/adminLocale.ts), so the
// first paint already has the right direction. The portal's secret prefix (lib/admin/adminPaths.ts) is read here on the server and handed
// to the admin pages only, so it never sits in a public bundle.
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const initialLocale = parseAdminLocale((await cookies()).get(ADMIN_LANG_COOKIE)?.value)
  return <AdminShell initialLocale={initialLocale} basePath={adminPublicBase()}>{children}</AdminShell>
}
