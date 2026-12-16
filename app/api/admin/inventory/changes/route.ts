import { NextResponse } from 'next/server'
import type { Firestore } from 'firebase-admin/firestore'
import { requireAdminAuth } from '@/lib/admin/adminAuth'
import { writeAudit, type AuditEntry } from '@/lib/admin/auditLog'
import { revalidateGuestHome } from '@/lib/admin/revalidateHome'
import { getAdminDb } from '@/lib/firebase/admin'
import { revalidatePublicOffers } from '@/lib/firebase/offersCache.server'
import { isRaayonitDisplayEnabled } from '@/lib/flags/featureFlags.server'
import { approveBusinessChange, dismissBusinessChange, linkedFailure, reviewBusinessChanges, undoReviewedChanges, type LinkedFailure } from '@/lib/inventory/ledger/businessChangeApproval'
import { safeErrorText } from '@/lib/inventory/ledger/codes'
import { isTranslationEnabled, cloudTranslator } from '@/lib/translate/cloudTranslate'
import { PaymentError } from '@/lib/payments/paymentValidation'
import { mirrorDecided, mirrorInfo } from '@/lib/inventory/raayonitMirrorBridge'

// POST { action: 'review' | 'undo', ids }: marks "already applied" changes reviewed in bulk (or puts them back), never a change that needs a decision.
// POST { action: 'approve' | 'dismiss', id, alsoIds? }: the manual step between the 04:00 sync's recorded changes and the live storefront.
// Approving is refused while the Raayonit display flag is off.
//
// Once a decision is saved here it is never reported as a failure: the mirror to the other environment and the audit entry run afterwards and cannot
// throw into the response (a mirror problem comes back as `mirror: { ok: false, error }`). Linked changes (alsoIds) are decided one by one; the answer
// counts only those really decided and lists the others in `failed` (id, HTTP-like status, message) so the admin sees them on their own rows.

/** The audit entry of a saved decision; a failure to write it is logged, never turned into an error for a change that was applied. */
async function audit(db: Firestore, request: Request, entry: AuditEntry) {
  await writeAudit(db, request, entry).catch((error) => console.error('Business change audit failed', safeErrorText(error)))
}

export async function POST(request: Request) {
  const denied = await requireAdminAuth(request)
  if (denied) return denied
  const body = await request.json().catch(() => null)
  const idList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && /^[\w-]{1,200}$/.test(x)).slice(0, 500) : [])
  try {
    const db = getAdminDb()
    if (body?.action === 'review' || body?.action === 'undo') {
      const ids = idList(body.ids)
      if (ids.length === 0) return NextResponse.json({ error: 'Send the changes.' }, { status: 400 })
      const changed = body.action === 'review' ? await reviewBusinessChanges(db, ids, 'admin') : []
      const restored = body.action === 'undo' ? await undoReviewedChanges(db, ids, 'admin') : 0
      if (changed.length + restored > 0) await audit(db, request, { action: body.action === 'review' ? 'inventory.change.review' : 'inventory.change.undo', targetType: 'batch', targetId: 'raayonit', after: { changed: changed.length + restored } })
      const mirror = await mirrorDecided(db, body.action === 'review' ? changed : ids, 'content')
      return NextResponse.json({ ids: changed, changed: changed.length + restored, ...mirrorInfo(mirror) })
    }
    if (typeof body?.id !== 'string' || !body.id) return NextResponse.json({ error: 'Missing change.' }, { status: 400 })
    // "Also apply to linked businesses" sends the group's other change ids; each is decided the same way.
    const also = [...new Set(idList(body.alsoIds).filter((id) => id !== body.id))]
    const failed: LinkedFailure[] = []
    if (body.action === 'dismiss') {
      // The change the admin clicked decides the answer: its own failure is the response's error. A linked one that fails is listed instead.
      // The same business's older pending duplicates are closed with it and travel to the other environment too.
      const decided = [body.id, ...(await dismissBusinessChange(db, body.id, 'admin'))]
      await audit(db, request, { action: 'inventory.change.dismiss', targetType: 'businessChange', targetId: body.id })
      for (const id of also) {
        try {
          decided.push(id, ...(await dismissBusinessChange(db, id, 'admin')))
          await audit(db, request, { action: 'inventory.change.dismiss', targetType: 'businessChange', targetId: id })
        } catch (error) { failed.push(linkedFailure(id, error)) }
      }
      const mirror = await mirrorDecided(db, decided, 'content')
      return NextResponse.json({ ok: true, changed: decided.length, failed, ...mirrorInfo(mirror) })
    }
    if (body.action === 'approve') {
      const translateBatch = isTranslationEnabled() ? async (texts: string[], lang: string) => cloudTranslator.translate(texts, lang, 'he') : undefined
      const enabled = await isRaayonitDisplayEnabled()
      const deps = { origin: new URL(request.url).origin, translateBatch }
      const result = await approveBusinessChange(db, body.id, 'admin', enabled, deps)
      const decided = [body.id, ...(result.duplicates ?? [])]
      await audit(db, request, { action: 'inventory.change.approve', targetType: 'businessChange', targetId: body.id, after: result })
      for (const id of also) {
        try {
          const r = await approveBusinessChange(db, id, 'admin', enabled, deps)
          decided.push(id, ...(r.duplicates ?? []))
          await audit(db, request, { action: 'inventory.change.approve', targetType: 'businessChange', targetId: id, after: r })
        } catch (error) { failed.push(linkedFailure(id, error)) }
      }
      try { revalidatePublicOffers(); revalidateGuestHome() } catch (error) { console.error('Business change revalidate failed', safeErrorText(error)) }
      // An approval can create, publish, archive or edit a card: send the whole card.
      const mirror = await mirrorDecided(db, decided, 'upsert')
      return NextResponse.json({ ...result, changed: decided.length, failed, ...mirrorInfo(mirror) })
    }
    return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
  } catch (error) {
    if (error instanceof PaymentError) return NextResponse.json({ error: error.message }, { status: error.status })
    console.error('Business change failed', safeErrorText(error))
    return NextResponse.json({ error: 'Could not apply the change.' }, { status: 500 })
  }
}
