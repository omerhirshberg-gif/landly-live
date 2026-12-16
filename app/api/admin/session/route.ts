import { NextResponse } from 'next/server'
import { requireAdminAuth } from '@/lib/admin/adminAuth'
import { ADMIN_SESSION_COOKIE, adminSessionCookieOptions, adminSessionExpiry, adminSessionFromCookies, revokeAdminSessions } from '@/lib/admin/sessionToken'

// The admin session cookie (lib/admin/sessionToken.ts), which page scripts
// can't read. GET: whether it is still valid, for AdminGate to skip the login
// page; DELETE: log out, which also ends every admin session issued so far
// (other browsers and any copied token).

export async function GET(request: Request) {
  const denied = await requireAdminAuth(request)
  if (denied) return denied
  const expiresAt = adminSessionExpiry(adminSessionFromCookies(request.headers.get('cookie')))
  return NextResponse.json({ ok: true, ...(expiresAt ? { expiresAt: new Date(expiresAt).toISOString() } : {}) }, { headers: { 'Cache-Control': 'no-store' } })
}

// The cookie is cleared either way; only a live session may revoke the others,
// or anyone could sign the team out.
export async function DELETE(request: Request) {
  const denied = await requireAdminAuth(request)
  let response: NextResponse = NextResponse.json({ ok: true })
  if (!denied) {
    try {
      await revokeAdminSessions()
    } catch (err) {
      console.error('admin session revocation failed', (err as { code?: unknown })?.code ?? 'unknown')
      response = NextResponse.json({ error: 'Signed out here, but other sessions could not be ended. Try again.' }, { status: 503 })
    }
  }
  // The same attributes it was set with (Path=/ above all), or the browser keeps the original.
  response.cookies.set(ADMIN_SESSION_COOKIE, '', { ...adminSessionCookieOptions(false), maxAge: 0 })
  return response
}
