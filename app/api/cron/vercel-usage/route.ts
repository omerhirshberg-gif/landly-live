import { NextResponse } from 'next/server'
import { cronAuthError } from '@/lib/inventory/ledger/cronAuth'
import { refreshVercelSnapshot } from '@/lib/usage/vercelUsage.server'

// Vercel Cron (vercel.json: 0 3 * * *, 03:00 UTC daily) stores the billing cycle's usage for /admin/system/costs.
// Authorization: Bearer $CRON_SECRET, compared in constant time; 503 while the secret is unset.
export const maxDuration = 30

export async function GET(request: Request) {
  const denied = cronAuthError(request, 'vercel-usage')
  if (denied) return denied
  const headers = { 'Cache-Control': 'no-store' }
  if (!process.env.VERCEL_BILLING_TOKEN?.trim()) return NextResponse.json({ ok: true, skipped: 'not-configured' }, { headers })
  try {
    return NextResponse.json({ ok: true, ...(await refreshVercelSnapshot()) }, { headers })
  } catch (error) {
    console.error('[vercel-usage] cron refresh failed:', error instanceof Error ? error.message : 'unknown error')
    return NextResponse.json({ error: 'The Vercel usage could not be read.' }, { status: 502 })
  }
}
