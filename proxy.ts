import { NextResponse, type NextRequest } from 'next/server'
import { adminRequestAction, adminRouting } from '@/lib/admin/adminPaths'

// Hides the admin portal (lib/admin/adminPaths.ts). `/admin` and everything under it answers a plain 404 (the site's own not-found
// page), never a redirect that would reveal the real URL. `/<ADMIN_ROUTE_SLUG>/...` is rewritten internally to app/admin, so the browser
// never shows `/admin`. Every other request passes through untouched. ADMIN_ROUTE_SLUG is server-only and read per request.
//
// /api/admin/* is not handled here: those routes keep their own session check, CSRF origin check and rate limits (lib/admin/adminAuth.ts).

/** An app route that does not exist, so the rewrite renders app/not-found.tsx with a 404 status. */
const NOT_FOUND_PATH = '/__landly-not-found'

export function proxy(request: NextRequest) {
  const action = adminRequestAction(request.nextUrl.pathname, adminRouting({ ADMIN_ROUTE_SLUG: process.env.ADMIN_ROUTE_SLUG, VERCEL_ENV: process.env.VERCEL_ENV }))
  if (action.kind === 'pass') return NextResponse.next()
  if (action.kind === 'notFound') {
    const url = request.nextUrl.clone()
    url.pathname = NOT_FOUND_PATH
    url.search = ''
    return NextResponse.rewrite(url, { status: 404, headers: { 'X-Robots-Tag': 'noindex, nofollow' } })
  }
  const url = request.nextUrl.clone()
  url.pathname = action.pathname
  const response = NextResponse.rewrite(url)
  // Never indexed, and the secret path never leaves in a Referer header when an admin follows an outside link.
  response.headers.set('X-Robots-Tag', 'noindex, nofollow')
  response.headers.set('Referrer-Policy', 'same-origin')
  return response
}

export const config = {
  // Pages only: no API routes, Next's own assets, or files with an extension (public/ images, robots.txt, the service worker).
  matcher: ['/((?!api/|_next/static|_next/image|.*\\.[a-zA-Z0-9]+$).*)'],
}
