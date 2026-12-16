import { NextResponse } from 'next/server'
import { requireAdminAuth } from '@/lib/admin/adminAuth'
import { writeAudit } from '@/lib/admin/auditLog'
import { getAdminDb } from '@/lib/firebase/admin'
import { PaymentError } from '@/lib/payments/paymentValidation'
import { REFUND_NOTE_MAX, REFUND_REFERENCE_MAX, refundVoucher, rejectCancellation } from '@/lib/vouchers/adminRefund.server'
import { isVoucherId } from '@/lib/wallet/passVoucher'

// POST { action: 'approve', reference, note } records a refund already made in Tranzila; { action: 'reject', note }
// closes the request and unlocks the voucher.
export async function POST(request: Request, { params }: { params: Promise<{ voucherId: string }> }) {
  const denied = await requireAdminAuth(request)
  if (denied) return denied
  const { voucherId } = await params
  const body = await request.json().catch(() => null)
  const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
  const reference = text(body?.reference)
  const note = text(body?.note)
  if (!isVoucherId(voucherId)) return NextResponse.json({ error: 'Voucher not found.' }, { status: 404 })
  if (body?.action !== 'approve' && body?.action !== 'reject') return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
  if (body.action === 'approve' && !reference) return NextResponse.json({ error: 'Enter the Tranzila refund reference.' }, { status: 400 })
  if (body.action === 'reject' && !note) return NextResponse.json({ error: 'Give a reason.' }, { status: 400 })
  if (reference.length > REFUND_REFERENCE_MAX || note.length > REFUND_NOTE_MAX) return NextResponse.json({ error: 'The text is too long.' }, { status: 400 })
  try {
    const db = getAdminDb()
    if (body.action === 'approve') await refundVoucher(db, { voucherId, reference, note, actor: 'admin' })
    else await rejectCancellation(db, { voucherId, note, actor: 'admin' })
    await writeAudit(db, request, { action: `cancellation.${body.action}`, targetType: 'voucher', targetId: voucherId, note: [reference, note].filter(Boolean).join(' · ') })
    return NextResponse.json({ ok: true })
  } catch (error) {
    if (error instanceof PaymentError) return NextResponse.json({ error: error.message }, { status: error.status })
    console.error('Cancellation action failed', error instanceof Error ? error.message : 'unknown error')
    return NextResponse.json({ error: 'Could not complete the action.' }, { status: 500 })
  }
}
