// The admin portal is served under a secret, non-guessable prefix (`/<ADMIN_ROUTE_SLUG>`), never at `/admin`. The pages still live in
// app/admin, and the code inside the portal keeps writing `/admin/...` paths (lib/admin/routes.ts, every link and redirect): proxy.ts
// rewrites `/<slug>/...` to `/admin/...` on the way in, and the admin's own Link, router and pathname (lib/admin/adminNavigation.tsx)
// translate back and forth at the edge. A direct request for `/admin` or anything under it answers 404, never a redirect, so the URL
// cannot be discovered from it.
//
// Pure and holds no slug: the proxy, the server and the tests share it, and it may sit in a client bundle. The slug itself is the
// server-only ADMIN_ROUTE_SLUG (never NEXT_PUBLIC_), read by lib/admin/adminRoute.server.ts and proxy.ts.

/** Where the pages live in app/; the path every admin link and route pattern is written in. */
export const ADMIN_INTERNAL_BASE = '/admin'

/** 24 to 64 characters of a-z, 0-9 and '-', starting and ending with a letter or digit. */
const SLUG = /^[a-z0-9][a-z0-9-]{22,62}[a-z0-9]$/

export function isValidAdminSlug(slug: string | undefined | null): slug is string {
  return typeof slug === 'string' && SLUG.test(slug) && slug !== 'admin' && !slug.startsWith('admin-') && !slug.startsWith('api-')
}

const under = (path: string, base: string) => path === base || path.startsWith(`${base}/`)

/** Whether a path is `/admin` or below it (a query or hash after it counts too). */
export function isInternalAdminPath(path: string): boolean {
  const bare = path.split(/[?#]/, 1)[0]!
  return under(bare, ADMIN_INTERNAL_BASE)
}

/** `/admin/offers?x=1` as the browser should see it under `base` (`/<slug>`). Anything that is not an admin path is returned as it is. */
export function toPublicAdminPath(href: string, base: string): string {
  if (base === ADMIN_INTERNAL_BASE || !isInternalAdminPath(href)) return href
  return `${base}${href.slice(ADMIN_INTERNAL_BASE.length)}`
}

/** The browser's `/<slug>/offers` as the `/admin/offers` the route tree knows. Anything outside `base` is returned as it is. */
export function toInternalAdminPath(pathname: string, base: string): string {
  if (base === ADMIN_INTERNAL_BASE || !under(pathname, base)) return pathname
  return `${ADMIN_INTERNAL_BASE}${pathname.slice(base.length)}`
}

export interface AdminRouting {
  /** The valid secret slug, or null when none is configured. */
  slug: string | null
  /** `/admin` itself answers 404: whenever a slug is set, and always on Vercel (no slug there means the portal is closed). */
  hideInternal: boolean
}

/**
 * How the portal is reached for an environment. A valid slug: only under it. No (or an invalid) slug: local `next dev` and the tests
 * keep `/admin`; on Vercel (Preview or Production) the portal fails closed and every admin URL is a 404.
 */
export function adminRouting(env: { ADMIN_ROUTE_SLUG?: string; VERCEL_ENV?: string }): AdminRouting {
  const raw = env.ADMIN_ROUTE_SLUG?.trim()
  if (isValidAdminSlug(raw)) return { slug: raw, hideInternal: true }
  const onVercel = env.VERCEL_ENV === 'production' || env.VERCEL_ENV === 'preview'
  return { slug: null, hideInternal: onVercel }
}

/** The prefix the browser uses for the portal: `/<slug>`, or `/admin` where no slug is set (local development). */
export const adminPublicBaseOf = (routing: AdminRouting): string => (routing.slug ? `/${routing.slug}` : ADMIN_INTERNAL_BASE)

export type AdminRequestAction = { kind: 'pass' } | { kind: 'notFound' } | { kind: 'rewrite'; pathname: string }

/** What the proxy does with a request path. */
export function adminRequestAction(pathname: string, routing: AdminRouting): AdminRequestAction {
  if (under(pathname, ADMIN_INTERNAL_BASE)) return routing.hideInternal ? { kind: 'notFound' } : { kind: 'pass' }
  if (routing.slug && under(pathname, `/${routing.slug}`)) return { kind: 'rewrite', pathname: toInternalAdminPath(pathname, `/${routing.slug}`) }
  return { kind: 'pass' }
}
