import { FieldValue } from 'firebase-admin/firestore'
import { NextResponse } from 'next/server'
import { corsHeaders } from '@/lib/auth/cors'
import { checkUidRateLimit } from '@/lib/auth/uidRateLimit'
import { getAdminDb } from '@/lib/firebase/admin'
import { RequestAuthError, requireVerifiedCustomer } from '@/lib/firebase/verifyRequestUser'
import { marketingOptInSource, setMarketingPreference } from '@/lib/newsletter/marketingPreference.server'

// POST { optIn: boolean, source?: 'onboarding' } (Bearer ID token): the marketing email switch in Settings, and the
// optional opt-in card in setup (source 'onboarding'), on the website and in the app. The record of when and where
// (marketingOptInAt, marketingOptInSource) is server-only (firestore.rules serverOnlyUserKeys).
export function OPTIONS(request: Request) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(request) })
}

export async function POST(request: Request) {
  const headers = corsHeaders(request)
  const reply = (body: Record<string, unknown>, status = 200) => NextResponse.json(body, { status, headers })
  let decoded
  try {
    decoded = await requireVerifiedCustomer(request)
  } catch (error) {
    if (error instanceof RequestAuthError) return reply({ error: error.message }, error.status)
    return reply({ error: 'Authorization service unavailable.' }, 503)
  }
  if (await checkUidRateLimit('sessions', decoded.uid)) return reply({ error: 'Too many requests.' }, 429)
  const body = (await request.json().catch(() => null)) as { optIn?: unknown; source?: unknown } | null
  const optIn = body?.optIn
  if (typeof optIn !== 'boolean') return reply({ error: 'invalid' }, 400)
  try {
    const saved = await setMarketingPreference(getAdminDb(), decoded.uid, decoded.email ?? '', optIn, FieldValue.serverTimestamp(), marketingOptInSource(body?.source))
    return saved ? reply({ ok: true, optIn }) : reply({ error: 'No profile.' }, 404)
  } catch (error) {
    console.error('marketing preference failed', error instanceof Error ? error.message : 'unknown error')
    return reply({ error: 'Service unavailable.' }, 503)
  }
}
