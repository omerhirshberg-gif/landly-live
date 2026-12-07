'use client'

import { useLayoutEffect, useSyncExternalStore } from 'react'

// Whether the page on screen is the admin portal. The site-wide widgets in the root layout (WhatsApp, accessibility, passkey prompt,
// member session heartbeat) used to hide on `/admin`; the portal now sits under a secret prefix they must not know (lib/admin/adminPaths.ts),
// so the admin shell raises this flag instead. Holds no path. Before hydration, a CSS rule hides the visible widgets
// (`html:has([data-admin-portal]) [data-public-widget]` in app/globals.css).
let inPortal = false
const listeners = new Set<() => void>()
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } }
const set = (next: boolean) => { if (inPortal !== next) { inPortal = next; for (const fn of listeners) fn() } }

/** Raises the flag while the calling component (the admin shell) is mounted. */
export function useMarkAdminPortal(): void {
  useLayoutEffect(() => { set(true); return () => set(false) }, [])
}

/** True while the admin portal is on screen. Always false on the server and during hydration. */
export function useInAdminPortal(): boolean {
  return useSyncExternalStore(subscribe, () => inPortal, () => false)
}
