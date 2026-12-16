'use client'

import { useEffect, useLayoutEffect, useState } from 'react'
import Script from 'next/script'
import { usePathname } from 'next/navigation'
import { useInAdminPortal } from '@/lib/admin/adminPortalFlag'

const SCRIPT_SRC = 'https://cdn.enable.co.il/licenses/enable-L563244uhpzx2wnq-0926-83757/init.js'

// Pages the third-party script must never be on: sign-in, the profile and security screens (password, email and phone
// changes), notification and email preferences, the support form and account deletion (personal messages, an irreversible action), /checkout and the order
// confirmation (card-data security, PCI DSS 6.4.3), voucher pages (the code is the money) and the merchant pages,
// including /business/onboard (ID number, bank details, signature, and an invite token in the address).
export function excludesAccessibilityWidget(pathname: string): boolean {
  return ['/admin', '/business/dashboard', '/business/login', '/business/onboard', '/login', '/signup',
    '/forgot-password', '/reset-password', '/verify-email', '/unsubscribe', '/checkout', '/order-success', '/member/vouchers',
    '/profile', '/settings/privacy-security', '/settings/notifications', '/settings/delete-account', '/support'].some(
    (path) => pathname === path || pathname.startsWith(`${path}/`)
  )
}

// A script can't be unloaded: once it has run, only a fresh document is free of it.
const widgetRan = () => !!document.querySelector(`script[src="${SCRIPT_SRC}"]`)

/** The excluded address a click would go to in this tab, or null when the browser should handle the click itself. */
export function excludedLinkTarget(event: Pick<MouseEvent, 'button' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'defaultPrevented' | 'target'>, origin: string): string | null {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null
  const anchor = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
  if (!anchor || anchor.hasAttribute('download') || (anchor.target && anchor.target !== '_self')) return null
  const url = new URL(anchor.href, origin)
  return url.origin === origin && excludesAccessibilityWidget(url.pathname) ? url.href : null
}

export default function AccessibilityWidget() {
  const pathname = usePathname()
  // The admin portal sits under a secret prefix the path list cannot know; its shell raises a flag once mounted
  // (lib/admin/adminPortalFlag.ts). The script waits one tick after mount so it is never injected before the flag is read.
  const inAdmin = useInAdminPortal()
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  const excluded = inAdmin || !pathname || excludesAccessibilityWidget(pathname)

  // Links: turned into a full page load before the router sees them.
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (!widgetRan()) return
      const url = excludedLinkTarget(event, window.location.origin)
      if (!url) return
      event.preventDefault()
      window.location.assign(url)
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [])

  // Every other way in (router.push, back and forward, the admin flag): reload the page arrived at.
  useLayoutEffect(() => {
    if (excluded && pathname && widgetRan()) window.location.replace(window.location.href)
  }, [excluded, pathname])

  if (!mounted || excluded) return null

  return <Script src={SCRIPT_SRC} strategy="afterInteractive" />
}
