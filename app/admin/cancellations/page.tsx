'use client'

import { useCallback, useEffect, useState } from 'react'
import { adminFetch } from '@/lib/admin/adminSession'
import { formatIsraeliDate } from '@/lib/admin/formatDate'
import { useAdminT, type AdminKey } from '@/lib/admin/translations'
import { formatShekel as money } from '@/lib/finance/format'
import type { PendingCancellation } from '@/lib/vouchers/adminRefund.server'
import Alert from '@/components/admin/Alert'
import BidiText from '@/components/admin/BidiText'
import Card from '@/components/admin/Card'
import PageHeader from '@/components/admin/PageHeader'
import StatusBadge from '@/components/admin/StatusBadge'
import { ADMIN_HINT, ADMIN_INPUT, ADMIN_LABEL, PRIMARY_BUTTON, SECONDARY_BUTTON, SECTION_HEADING } from '@/components/admin/formStyles'

const WINDOW_KEY: Record<string, AdminKey> = { standard: 'cx.windowStandard', extended: 'cx.windowExtended' }

// Members' cancellation requests. The money is returned by hand in Tranzila; approving here records it: the voucher and
// order become refunded and the code leaves circulation (lib/vouchers/adminRefund.server.ts).
export default function CancellationsPage() {
  const { t } = useAdminT()
  const [requests, setRequests] = useState<PendingCancellation[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<AdminKey | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await adminFetch('/api/admin/cancellations')
      if (!res.ok) throw new Error()
      setRequests((await res.json()).requests)
    } catch {
      setError(t('cx.loadFailed'))
    }
  }, [t])

  useEffect(() => { void load() }, [load])

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <PageHeader title={t('cx.title')} />
      <p className={ADMIN_HINT}>{t('cx.intro')}</p>
      {error && <Alert>{error}</Alert>}
      {done && <p role="status" className="rounded-xl border border-adm-line p-3 text-sm font-semibold">{t(done)}</p>}
      {requests === null ? (
        !error && <p className={ADMIN_HINT}>{t('cx.loading')}</p>
      ) : requests.length === 0 ? (
        <Card className="p-6"><p className={ADMIN_HINT}>{t('cx.empty')}</p></Card>
      ) : (
        requests.map((request) => (
          <RequestCard
            key={request.voucherId}
            request={request}
            onStart={() => { setError(null); setDone(null) }}
            onError={setError}
            onDone={(key) => { setDone(key); void load() }}
          />
        ))
      )}
    </div>
  )
}

function RequestCard({ request, onStart, onError, onDone }: { request: PendingCancellation; onStart: () => void; onError: (message: string) => void; onDone: (key: AdminKey) => void }) {
  const { t } = useAdminT()
  const [reference, setReference] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const pooled = request.type === 'raayonit_pool'
  const date = (value: string | null) => (value ? formatIsraeliDate(value) : '—')

  const act = async (action: 'approve' | 'reject') => {
    onStart()
    if (action === 'approve' && !reference.trim()) return onError(t('cx.referenceRequired'))
    if (action === 'reject' && !note.trim()) return onError(t('cx.noteRequired'))
    setBusy(true)
    try {
      const res = await adminFetch(`/api/admin/cancellations/${encodeURIComponent(request.voucherId)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, reference, note }),
      })
      if (res.ok) return onDone(action === 'approve' ? 'cx.approved' : 'cx.rejected')
      onError((await res.json().catch(() => null))?.error ?? t('cx.actionFailed'))
    } catch {
      onError(t('cx.actionFailed'))
    } finally {
      setBusy(false)
    }
  }

  const rows: [AdminKey, React.ReactNode][] = [
    ['cx.order', <bdi key="o" dir="ltr">{request.orderNumber ?? request.voucherId}</bdi>],
    ['cx.member', <a key="m" dir="ltr" className="underline break-all" href={`mailto:${request.memberEmail}`}>{request.memberEmail}</a>],
    ['cx.paid', <bdi key="p" dir="ltr">{request.amountAgorot === null ? '—' : money(request.amountAgorot)}</bdi>],
    ['cx.purchased', <bdi key="b" dir="ltr">{date(request.purchasedAt)}</bdi>],
    ['cx.requested', <bdi key="r" dir="ltr">{date(request.requestedAt)}</bdi>],
  ]

  return (
    <Card className="p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className={SECTION_HEADING}><BidiText>{request.businessName}</BidiText></h2>
        <div className="flex flex-wrap gap-2">
          <StatusBadge tone={pooled ? 'blue' : 'slate'}>{t(pooled ? 'cx.typePooled' : 'cx.typeDirect')}</StatusBadge>
          <StatusBadge tone={request.window === 'standard' ? 'emerald' : 'amber'}>{t(WINDOW_KEY[request.window ?? ''] ?? 'cx.windowNone')}</StatusBadge>
        </div>
      </div>
      <p className={ADMIN_HINT}><BidiText>{request.offerTitle}</BidiText></p>
      <dl className="mt-3 grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
        {rows.map(([label, value]) => (
          <div key={label} className="flex flex-wrap justify-between gap-2">
            <dt className="text-adm-muted">{t(label)}</dt>
            <dd className="font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {request.reason && <p className="mt-3 text-sm"><span className="text-adm-muted">{t('cx.reason')}: </span><BidiText>{request.reason}</BidiText></p>}
      <p className="mt-3 text-sm font-semibold">{t(pooled ? 'cx.checkPooled' : 'cx.checkDirect')}</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className={ADMIN_LABEL}>{t('cx.reference')}</span>
          <input className={ADMIN_INPUT} dir="ltr" maxLength={100} value={reference} onChange={(e) => setReference(e.target.value)} disabled={busy} />
        </label>
        <label className="block">
          <span className={ADMIN_LABEL}>{t('cx.note')}</span>
          <input className={ADMIN_INPUT} dir="auto" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} disabled={busy} />
        </label>
      </div>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <button type="button" className={PRIMARY_BUTTON} disabled={busy} onClick={() => void act('approve')}>{t('cx.approve')}</button>
        <button type="button" className={SECONDARY_BUTTON} disabled={busy} onClick={() => void act('reject')}>{t('cx.reject')}</button>
      </div>
      <p className={`mt-2 ${ADMIN_HINT}`}>{t('cx.replyHint')}</p>
    </Card>
  )
}
