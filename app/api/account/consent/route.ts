import { NextResponse } from 'next/server'
import { corsHeaders } from '@/lib/auth/cors'
import { getAdminDb } from '@/lib/firebase/admin'
import { RequestAuthError, requireCustomer } from '@/lib/firebase/verifyRequestUser'
import { discardUnconsentedProfile, syncNewAccountConsent } from '@/lib/legal/consent.server'
import { checkUidRateLimit } from '@/lib/auth/uidRateLimit'

// POST (Bearer ID token): keeps the signed-in new member's Terms acceptance (lib/legal/consent.server.ts). Everything
// comes from the token and the profile, except the body's one claim: { legalReviewed: true } once the member has been
// through the sign-up reader; or { decline: true } when they close it, which removes the unconsented stub profile.
export function OPTIONS(request: Request) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(request) })
}

export async function POST(request: Request) {
  const headers = corsHeaders(request)
  const reply = (body: Record<string, unknown>, status = 200) => NextResponse.json(body, { status, headers })
  let decoded
  try {
    decoded = await requireCustomer(request)
  } catch (error) {
    if (error instanceof RequestAuthError) return reply({ error: error.message }, error.status)
    return reply({ error: 'Authorization service unavailable.' }, 503)
  }
  if (await checkUidRateLimit('sessions', decoded.uid)) return reply({ error: 'Too many requests.' }, 429)
  const body = (await request.json().catch(() => null)) as { legalReviewed?: unknown; decline?: unknown } | null
  const scrolled = body?.legalReviewed === true
  try {
    if (body?.decline === true) return reply({ ok: true, removed: await discardUnconsentedProfile(getAdminDb(), decoded.uid) })
    return reply({ ok: true, recorded: await syncNewAccountConsent(getAdminDb(), decoded.uid, decoded.firebase.sign_in_provider, Date.now(), scrolled) })
  } catch (error) {
    console.error('consent record failed', error instanceof Error ? error.message : 'unknown error')
    return reply({ error: 'Service unavailable.' }, 503)
  }
}
