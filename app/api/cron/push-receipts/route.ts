import { NextResponse } from 'next/server'
import { getAdminDb } from '@/lib/firebase/admin'
import { cronAuthError } from '@/lib/inventory/ledger/cronAuth'
import { checkPushReceipts } from '@/lib/push/dispatch.server'
import { isPushEnabled } from '@/lib/push/pushFlag.server'

// Every 30 minutes (vercel.json): asks Expo how the iOS pushes sent since the last run ended up, and removes the tokens
// APNs no longer knows. Does nothing while LANDLY_PUSH_ENABLED is off.
export async function GET(request: Request) {
  const denied = cronAuthError(request, 'push-receipts')
  if (denied) return denied
  const headers = { 'Cache-Control': 'no-store' }
  if (!isPushEnabled()) return NextResponse.json({ ok: true, skipped: 'disabled' }, { headers })
  try {
    return NextResponse.json({ ok: true, ...(await checkPushReceipts(getAdminDb())) }, { headers })
  } catch (error) {
    console.error('[push-receipts] failed', error instanceof Error ? error.message : 'unknown error')
    return NextResponse.json({ error: 'Receipt check failed.' }, { status: 502, headers })
  }
}
