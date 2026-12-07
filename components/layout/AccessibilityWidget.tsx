'use client'

import { useEffect, useState } from 'react'
import Script from 'next/script'
import { usePathname } from 'next/navigation'
import { useInAdminPortal } from '@/lib/admin/adminPortalFlag'

// Route exclusions do not unload code already run on an earlier page during
// client-side navigation. This residual risk is explicitly accepted; no reloads.
// /checkout and the order confirmation (/order-success) are excluded for
// card-data security (PCI DSS 6.4.3): no third-party script may run beside
// the payment iframe.
export function excludesAccessibilityWidget(pathname: string): boolean {
  return ['/admin', '/business/dashboard', '/business/login', '/login', '/signup',
    '/forgot-password', '/reset-password', '/verify-email', '/unsubscribe', '/checkout', '/order-success'].some(
    (path) => pathname === path || pathname.startsWith(`${path}/`)
  )
}

export default function AccessibilityWidget() {
  const pathname = usePathname()
  // The admin portal sits under a secret prefix the path list cannot know; its shell raises a flag once mounted
  // (lib/admin/adminPortalFlag.ts). The script waits one tick after mount so it is never injected before the flag is read.
  const inAdmin = useInAdminPortal()
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  if (!mounted || inAdmin || !pathname || excludesAccessibilityWidget(pathname)) return null

  return <Script src="https://cdn.enable.co.il/licenses/enable-L563244uhpzx2wnq-0926-83757/init.js" strategy="afterInteractive" />
}
