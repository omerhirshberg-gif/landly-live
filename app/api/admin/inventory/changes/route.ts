import { NextResponse } from 'next/server'
import { requireAdminAuth } from '@/lib/admin/adminAuth'
import { writeAudit } from '@/lib/admin/auditLog'
import { revalidateGuestHome } from '@/lib/admin/revalidateHome'
import { getAdminDb } from '@/lib/firebase/admin'
import { revalidatePublicOffers } from '@/lib/firebase/offersCache.server'
import { isRaayonitDisplayEnabled } from '@/lib/flags/featureFlags.server'
import { approveBusinessChange, dismissBusinessChange, reviewBusinessChanges, undoReviewedChanges } from '@/lib/inventory/ledger/businessChangeApproval'
import { safeErrorText } from '@/lib/inventory/ledger/codes'
import { isTranslationEnabled, cloudTranslator } from '@/lib/translate/cloudTranslate'
import { PaymentError } from '@/lib/payments/paymentValidation'
import { cardIdsForChanges, mirrorCards, mirrorChanges, mirrorInfo } from '@/lib/inventory/raayonitMirrorBridge'

// POST { action: 'review' | 'undo', ids }: marks "already applied" changes reviewed in bulk (or puts them back), never a change that needs a decision.
// POST { action: 'approve' | 'dismiss', id, alsoIds? }: the manual step between the 04:00 sync's recorded changes and the live storefront.
// Approving is refused while the Raayonit display flag is off.
export async function POST(request: Request) {
  const denied = requireAdminAuth(request)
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
      if (changed.length + restored > 0) await writeAudit(db, request, { action: body.action === 'review' ? 'inventory.change.review' : 'inventory.change.undo', targetType: 'batch', targetId: 'raayonit', after: { changed: changed.length + restored } })
      const ids2 = body.action === 'review' ? changed : ids
      const mirror = await mirrorChanges(db, ids2)
      await mirrorCards(db, await cardIdsForChanges(db, ids2), 'content')
      return NextResponse.json({ ids: changed, changed: changed.length + restored, ...mirrorInfo(mirror) })
    }
    if (typeof body?.id !== 'string' || !body.id) return NextResponse.json({ error: 'Missing change.' }, { status: 400 })
    // "Also apply to linked businesses" sends the group's other change ids; each is decided the same way.
    const also = idList(body.alsoIds).filter((id) => id !== body.id)
    if (body.action === 'dismiss') {
      for (const id of [body.id, ...also]) {
        await dismissBusinessChange(db, id, 'admin').catch((e) => { if (id === body.id) throw e })
        await writeAudit(db, request, { action: 'inventory.change.dismiss', targetType: 'businessChange', targetId: id })
      }
      const decided = [body.id, ...also]
      const mirror = await mirrorChanges(db, decided)
      await mirrorCards(db, await cardIdsForChanges(db, decided), 'content')
      return NextResponse.json({ ok: true, changed: 1 + also.length, ...mirrorInfo(mirror) })
    }
    if (body.action === 'approve') {
      const translateBatch = isTranslationEnabled() ? async (texts: string[], lang: string) => cloudTranslator.translate(texts, lang, 'he') : undefined
      const enabled = await isRaayonitDisplayEnabled()
      const result = await approveBusinessChange(db, body.id, 'admin', enabled, { origin: new URL(request.url).origin, translateBatch })
      await writeAudit(db, request, { action: 'inventory.change.approve', targetType: 'businessChange', targetId: body.id, after: result })
      for (const id of also) {
        const r = await approveBusinessChange(db, id, 'admin', enabled, { origin: new URL(request.url).origin, translateBatch }).catch(() => null)
        if (r) await writeAudit(db, request, { action: 'inventory.change.approve', targetType: 'businessChange', targetId: id, after: r })
      }
      revalidatePublicOffers()
      revalidateGuestHome()
      const decided = [body.id, ...also]
      const mirror = await mirrorChanges(db, decided)
      // An approval can create, publish, archive or edit a card: send the whole card.
      await mirrorCards(db, await cardIdsForChanges(db, decided), 'upsert')
      return NextResponse.json({ ...result, changed: 1 + also.length, ...mirrorInfo(mirror) })
    }
    return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
  } catch (error) {
    if (error instanceof PaymentError) return NextResponse.json({ error: error.message }, { status: error.status })
    console.error('Business change failed', safeErrorText(error))
    return NextResponse.json({ error: 'Could not apply the change.' }, { status: 500 })
  }
}
