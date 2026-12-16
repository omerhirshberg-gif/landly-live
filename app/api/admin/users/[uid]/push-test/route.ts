import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { requireAdminAuth } from '@/lib/admin/adminAuth'
import { writeAudit } from '@/lib/admin/auditLog'
import { getAdminDb } from '@/lib/firebase/admin'
import { sendPushToUser } from '@/lib/push/dispatch.server'

// POST: a test notification to one member's registered devices, for checking a deployment's push setup end to end.
export async function POST(request: Request, { params }: { params: Promise<{ uid: string }> }) {
  const authError = await requireAdminAuth(request)
  if (authError) return authError
  const { uid } = await params
  if (!/^[A-Za-z0-9_-]{6,128}$/.test(uid)) return NextResponse.json({ error: 'Invalid member.' }, { status: 400 })
  const db = getAdminDb()
  const result = await sendPushToUser(db, uid, { key: `test_${randomUUID()}`, event: 'test', path: '/member' })
  await writeAudit(db, request, { action: 'user.push_test', targetType: 'user', targetId: uid, after: result })
  return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } })
}
