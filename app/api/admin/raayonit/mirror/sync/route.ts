import { NextResponse } from 'next/server'
import { requireAdminAuth } from '@/lib/admin/adminAuth'
import { writeAudit } from '@/lib/admin/auditLog'
import { revalidateGuestHome } from '@/lib/admin/revalidateHome'
import { getAdminDb } from '@/lib/firebase/admin'
import { drainOutbox, mirrorStatus, reconcileWithPeer } from '@/lib/inventory/raayonitMirrorBridge'

export const maxDuration = 300

// POST { action: 'reconcile' }  "Sync full catalog with peer now": compares every Raayonit card and change with the other environment and brings both in line.
// POST { action: 'retry' }      resends what could not be delivered earlier.
export async function POST(request: Request) {
  const authError = await requireAdminAuth(request)
  if (authError) return authError
  const body = await request.json().catch(() => null)
  const db = getAdminDb()
  if (body?.action === 'retry') {
    const r = await drainOutbox(db)
    return NextResponse.json({ ...r, status: await mirrorStatus(db) })
  }
  if (body?.action !== 'reconcile') return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
  const result = await reconcileWithPeer(db)
  if (result.summary && (result.summary.pulled > 0 || result.summary.changesPulled > 0)) revalidateGuestHome()
  await writeAudit(db, request, { action: 'raayonit.mirror.reconcile', targetType: 'batch', targetId: 'raayonit', after: { ok: result.ok, ...(result.summary ?? {}) } })
  return NextResponse.json({ ...result, status: await mirrorStatus(db) }, { status: result.ok || result.error === 'not configured' ? 200 : 502 })
}
