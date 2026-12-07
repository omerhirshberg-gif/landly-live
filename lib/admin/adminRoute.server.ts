import 'server-only'
import { adminPublicBaseOf, adminRouting, toPublicAdminPath } from './adminPaths'

// The admin portal's public prefix on the server (lib/admin/adminPaths.ts): `/<ADMIN_ROUTE_SLUG>`, or `/admin` in local development
// without one. Server-only, so the slug never reaches a public bundle: the admin layout hands it to its own pages
// (AdminBasePathProvider), and server code that links into the portal (the support escalation email) builds its URL here.
export function adminPublicBase(): string {
  return adminPublicBaseOf(adminRouting({ ADMIN_ROUTE_SLUG: process.env.ADMIN_ROUTE_SLUG, VERCEL_ENV: process.env.VERCEL_ENV }))
}

/** An internal `/admin/...` path as the browser reaches it. */
export const adminPublicPath = (internal: string): string => toPublicAdminPath(internal, adminPublicBase())
