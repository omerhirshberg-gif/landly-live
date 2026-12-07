'use client'

// The admin portal's view of next/navigation (lib/admin/adminPaths.ts). Admin code keeps writing `/admin/...`; these translate to and
// from the secret prefix the browser actually uses, which the admin layout supplies (AdminBasePathProvider) from the server-only
// ADMIN_ROUTE_SLUG. Admin files import useRouter and usePathname from here instead of next/navigation (tests/unit/adminSecretPath.test.ts
// keeps it that way); everything else is re-exported unchanged.
import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { usePathname as useNextPathname, useRouter as useNextRouter } from 'next/navigation'
import { ADMIN_INTERNAL_BASE, toInternalAdminPath, toPublicAdminPath } from './adminPaths'

export { notFound, useParams, useSearchParams, useSelectedLayoutSegment, useSelectedLayoutSegments } from 'next/navigation'

const BaseContext = createContext<string>(ADMIN_INTERNAL_BASE)

// The same prefix for code outside React (the 401 handler in lib/admin/adminSession.ts). Set by the provider on its first render; one
// portal per page, so a module value is enough.
let currentBase = ADMIN_INTERNAL_BASE

export function AdminBasePathProvider({ base, children }: { base: string; children: ReactNode }) {
  currentBase = base
  return <BaseContext.Provider value={base}>{children}</BaseContext.Provider>
}

/** The prefix the browser uses for the portal: `/<slug>`, or `/admin` in local development. */
export const useAdminBase = (): string => useContext(BaseContext)

/** An internal `/admin/...` href as the browser should open it; usable outside React. */
export const adminHref = (href: string): string => toPublicAdminPath(href, currentBase)

/** The current path in the `/admin/...` form the route tree (lib/admin/routes.ts) knows. */
export function usePathname(): string {
  const base = useAdminBase()
  return toInternalAdminPath(useNextPathname() ?? '', base)
}

type NextRouter = ReturnType<typeof useNextRouter>

/** next/navigation's router, taking `/admin/...` hrefs. */
export function useRouter(): NextRouter {
  const router = useNextRouter()
  const base = useAdminBase()
  return useMemo<NextRouter>(() => ({
    ...router,
    push: (href, options) => router.push(toPublicAdminPath(href, base), options),
    replace: (href, options) => router.replace(toPublicAdminPath(href, base), options),
    prefetch: (href, options) => router.prefetch(toPublicAdminPath(href, base), options),
  }), [router, base])
}
