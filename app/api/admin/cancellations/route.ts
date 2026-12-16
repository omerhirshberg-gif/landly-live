import { NextResponse } from 'next/server'
import { requireAdminAuth } from '@/lib/admin/adminAuth'
import { getAdminDb } from '@/lib/firebase/admin'
import { listPendingCancellations } from '@/lib/vouchers/adminRefund.server'

// GET: the members' cancellation requests waiting for the team.
export async function GET(request: Request) {
  const denied = await requireAdminAuth(request)
  if (denied) return denied
  try {
    return NextResponse.json({ requests: await listPendingCancellations(getAdminDb()) }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    console.error('List cancellations failed', error instanceof Error ? error.message : 'unknown error')
    return NextResponse.json({ error: 'Could not load the requests.' }, { status: 500 })
  }
}
