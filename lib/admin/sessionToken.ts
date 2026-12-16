import 'server-only'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { getAdminDb } from '@/lib/firebase/admin'

// Signed, expiring credential issued by /api/admin/verify-password after a
// correct ADMIN_PASSWORD check (see checkAdminPassword.ts, unchanged), so
// the client only ever needs the raw password once, at login, instead of
// holding and resending it on every request. Signed with its own secret
// (ADMIN_SESSION_SECRET) rather than ADMIN_PASSWORD itself, so leaking one
// doesn't leak the other, and so all outstanding sessions can be force-
// invalidated by rotating this secret without touching the login password.
//
// The browser holds it in an httpOnly cookie (ADMIN_SESSION_COOKIE), which
// page scripts can't read and every same-origin admin call carries: "Stay
// logged in" makes it last REMEMBER_TTL_MS, otherwise SESSION_TTL_MS. The
// cookie's Max-Age and the token's own exp always match. A token also carries
// when it was issued (iat). Logging out stamps adminSessionState/current with
// the time (revokeAdminSessions), and every token issued up to then is refused
// at once, stolen copies included; rotating ADMIN_SESSION_SECRET does the same.
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000
export const REMEMBER_TTL_MS = 7 * 24 * 60 * 60 * 1000
export const ADMIN_SESSION_COOKIE = 'landly_admin_session'

function getSecret(): string | undefined {
  return process.env.ADMIN_SESSION_SECRET
}

function sign(payloadB64: string, secret: string): string {
  return createHmac('sha256', secret).update(payloadB64).digest('base64url')
}

// Throws rather than silently issuing an unverifiable token -- a missing
// secret should fail loudly at login, not manifest later as "login works
// but every subsequent admin call 401s" with no obvious cause.
export function issueAdminSessionToken(remember = false, now = Date.now()): string {
  const secret = getSecret()
  if (!secret) throw new Error('ADMIN_SESSION_SECRET is not configured.')

  const payload = { iat: now, exp: now + (remember ? REMEMBER_TTL_MS : SESSION_TTL_MS) }
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url')
  return `${payloadB64}.${sign(payloadB64, secret)}`
}

/** The session cookie's attributes: Secure wherever the site is served over https (every Vercel deployment), not on http://localhost. */
export function adminSessionCookieOptions(remember: boolean) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge: (remember ? REMEMBER_TTL_MS : SESSION_TTL_MS) / 1000,
  }
}

/** The session cookie's value in a request's Cookie header, if any. */
export function adminSessionFromCookies(cookieHeader: string | null): string | null {
  for (const part of (cookieHeader ?? '').split(';')) {
    const eq = part.indexOf('=')
    if (eq !== -1 && part.slice(0, eq).trim() === ADMIN_SESSION_COOKIE) return part.slice(eq + 1).trim() || null
  }
  return null
}

/** Signature and expiry only: no revocation check. Authorize with verifyAdminSessionToken. */
function readToken(token: string | null | undefined): { iat: number; exp: number } | null {
  const secret = getSecret()
  if (!secret || !token) return null

  const parts = token.split('.')
  if (parts.length !== 2) return null
  const [payloadB64, signature] = parts

  const expected = sign(payloadB64, secret)
  const a = Buffer.from(signature)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null

  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'))
    if (typeof payload.exp !== 'number' || payload.exp <= Date.now()) return null
    // A token from before iat existed counts as issued at 0: the first logout ends it.
    return { iat: typeof payload.iat === 'number' ? payload.iat : 0, exp: payload.exp }
  } catch {
    return null
  }
}

/** When a well-signed, unexpired token expires (ms), or null. Says nothing about revocation. */
export function adminSessionExpiry(token: string | null | undefined): number | null {
  return readToken(token)?.exp ?? null
}

// Server-only (the catch-all deny in firestore.rules), one per project.
const stateRef = () => getAdminDb().collection('adminSessionState').doc('current')

/** The revocation state couldn't be read, so no session can be trusted right now. */
export class AdminSessionCheckError extends Error {}

/**
 * Whether the token is a live admin session: signed, unexpired and issued after
 * the last logout. Throws AdminSessionCheckError when Firestore can't say.
 * A forged or expired token is refused without a read.
 */
export async function verifyAdminSessionToken(token: string | null | undefined): Promise<boolean> {
  const session = readToken(token)
  if (!session) return false
  let revokedBefore: unknown
  try {
    revokedBefore = (await stateRef().get()).get('revokedBefore')
  } catch (err) {
    console.error('admin session revocation check unavailable', (err as { code?: unknown })?.code ?? 'unknown')
    throw new AdminSessionCheckError()
  }
  return typeof revokedBefore !== 'number' || session.iat > revokedBefore
}

/** Ends every admin session issued up to `now`. */
export async function revokeAdminSessions(now = Date.now()): Promise<void> {
  await stateRef().set({ revokedBefore: now })
}
