import { NextResponse } from 'next/server'
import { corsHeaders } from '@/lib/auth/cors'
import { checkUidRateLimit } from '@/lib/auth/uidRateLimit'
import { getAdminDb } from '@/lib/firebase/admin'
import { RequestAuthError, requireCustomer, requireVerifiedCustomer } from '@/lib/firebase/verifyRequestUser'
import { isPushEnabled } from '@/lib/push/pushFlag.server'
import { isPushDeviceId, parsePushRegistration } from '@/lib/push/pushTokens'
import { registerPushToken, unregisterPushDevice } from '@/lib/push/pushTokens.server'

// Push registration for the website and the app (lib/push/pushClient.ts).
//   GET     { enabled }                        whether this deployment offers push at all (LANDLY_PUSH_ENABLED)
//   POST    { token, platform, deviceId, lang } this device gets the signed-in member's notifications
//   DELETE  { deviceId }                       and stops getting them: the switch, or signing out
// The member always comes from the verified ID token, never the body.
const METHODS = 'GET, POST, DELETE, OPTIONS'

export function OPTIONS(request: Request) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(request, METHODS) })
}

export function GET(request: Request) {
  return NextResponse.json({ enabled: isPushEnabled() }, { headers: { ...corsHeaders(request, METHODS), 'Cache-Control': 'no-store' } })
}

async function handle(request: Request, register: boolean) {
  const headers = corsHeaders(request, METHODS)
  const reply = (body: Record<string, unknown>, status = 200) => NextResponse.json(body, { status, headers })
  let uid: string
  try {
    // Turning push off needs no verified email: removing a device must never be harder than adding it.
    uid = (await (register ? requireVerifiedCustomer(request) : requireCustomer(request))).uid
  } catch (error) {
    if (error instanceof RequestAuthError) return reply({ error: error.message }, error.status)
    return reply({ error: 'Authorization service unavailable.' }, 503)
  }
  if (register && !isPushEnabled()) return reply({ error: 'push_disabled' }, 403)
  if (await checkUidRateLimit('push', uid)) return reply({ error: 'Too many requests.' }, 429)
  const body: unknown = await request.json().catch(() => null)
  try {
    if (register) {
      const registration = parsePushRegistration(body)
      if (!registration) return reply({ error: 'invalid' }, 400)
      await registerPushToken(getAdminDb(), uid, registration)
    } else {
      const deviceId = (body as { deviceId?: unknown } | null)?.deviceId
      if (!isPushDeviceId(deviceId)) return reply({ error: 'invalid' }, 400)
      await unregisterPushDevice(getAdminDb(), uid, deviceId)
    }
  } catch (error) {
    console.error('Push token change failed', error instanceof Error ? error.message : 'unknown error')
    return reply({ error: 'Service unavailable.' }, 503)
  }
  return reply({ ok: true })
}

export function POST(request: Request) {
  return handle(request, true)
}

export function DELETE(request: Request) {
  return handle(request, false)
}
