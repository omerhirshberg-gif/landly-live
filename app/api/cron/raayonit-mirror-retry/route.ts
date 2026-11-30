import { NextResponse } from 'next/server'
import { getAdminDb } from '@/lib/firebase/admin'
import { cronAuthError } from '@/lib/inventory/ledger/cronAuth'
import { drainOutbox } from '@/lib/inventory/raayonitMirrorBridge'

export const maxDuration = 120

// Vercel Cron: resends the Raayonit mirror calls the peer could not take earlier (raayonit_mirror_outbox). Nothing to do when the bridge is not configured.
export async function GET(request: Request) {
  const denied = cronAuthError(request, 'raayonit-mirror-retry')
  if (denied) return denied
  return NextResponse.json(await drainOutbox(getAdminDb()), { headers: { 'Cache-Control': 'no-store' } })
}
