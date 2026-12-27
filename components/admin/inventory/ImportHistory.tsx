'use client'

import { useState } from 'react'
import { formatIsraeliDateTime } from '@/lib/admin/formatDate'
import { approveImport, downloadRejectedRows, rejectImport } from '@/lib/admin/importBatches'
import { shekels } from '@/lib/admin/stockCards'
import { useAdminT, type AdminKey } from '@/lib/admin/translations'
import Alert from '@/components/admin/Alert'
import StatusBadge from '@/components/admin/StatusBadge'
import { ADMIN_INPUT, ADMIN_LABEL, DANGER_BUTTON, PRIMARY_BUTTON, SECONDARY_BUTTON } from '@/components/admin/formStyles'
import Rich from './Rich'
import type { ImportBatchRow } from './useStock'

const TONE = { approved: 'emerald', rejected: 'slate', pending_approval: 'amber' } as const

// Every imported file, newest first. One still waiting (the upload dialog was closed before approving) is approved or rejected here; a
// rejection, or a total that differs from the invoice, needs a written reason.
export default function ImportHistory({ batches, onChanged }: { batches: readonly ImportBatchRow[]; onChanged: () => Promise<void> }) {
  const { t } = useAdminT()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null)
  const [asking, setAsking] = useState<{ id: string; action: 'approve' | 'reject' } | null>(null)
  const [reason, setReason] = useState('')

  const run = async (action: () => Promise<string>) => {
    setBusy(true)
    setMessage(null)
    try {
      const text = await action()
      setAsking(null)
      setReason('')
      if (text) setMessage({ tone: 'success', text })
      await onChanged()
    } catch (err) {
      setMessage({ tone: 'error', text: (err as Error).message || t('led.failed') })
    }
    setBusy(false)
  }
  const approve = (b: ImportBatchRow, why?: string) => run(async () => {
    const res = await approveImport(b.id, why)
    if (!res.complete) throw new Error(t('upload.approvePartial'))
    return t('upload.onSale', { n: b.rowsOk })
  })
  const reject = (b: ImportBatchRow, why: string) => run(async () => { await rejectImport(b.id, why); return t('inv.history.rejected') })
  const ask = (id: string, action: 'approve' | 'reject') => { setAsking({ id, action }); setReason('') }

  return (
    <div className="space-y-3">
      {message && <Alert tone={message.tone}>{message.text}</Alert>}
      {batches.length === 0 ? <p className="text-sm text-adm-muted">{t('inv.history.none')}</p> : (
        <ul className="divide-y divide-adm-line overflow-hidden rounded-xl border border-adm-line">
          {batches.map((b) => {
            const matches = b.invoiceTotalExpectedAgorot === b.invoiceTotalActualAgorot
            const open = asking?.id === b.id ? asking.action : null
            return (
              <li key={b.id} className="px-4 py-3" data-testid="import-batch">
                <div className="flex items-start justify-between gap-3">
                  <p className="min-w-0 [overflow-wrap:anywhere] text-sm font-semibold text-adm-text"><bdi dir="auto">{b.fileName}</bdi></p>
                  <StatusBadge tone={TONE[b.status]} className="shrink-0">{t(`led.batch.status.${b.status}` as AdminKey)}</StatusBadge>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-adm-muted">
                  <bdi dir="ltr" className="tabular-nums">{formatIsraeliDateTime(b.importedAt)}</bdi> · <Rich text={t('led.batch.rows')} vars={{ ok: b.rowsOk, total: b.rowsTotal }} /> · <Rich text={t('led.batch.total')} vars={{ expected: `₪${shekels(b.invoiceTotalExpectedAgorot)}`, actual: `₪${shekels(b.invoiceTotalActualAgorot)}` }} />
                </p>
                {open ? (
                  <form className="mt-3 rounded-xl border border-adm-line bg-adm-sunken p-3" onSubmit={(e) => { e.preventDefault(); void (open === 'approve' ? approve(b, reason.trim()) : reject(b, reason.trim())) }}>
                    <label htmlFor={`batch-reason-${b.id}`} className={ADMIN_LABEL}>{t(open === 'approve' ? 'led.batch.mismatch' : 'led.batch.reason')}</label>
                    <input id={`batch-reason-${b.id}`} autoFocus dir="auto" className={ADMIN_INPUT} value={reason} onChange={(e) => setReason(e.target.value)} />
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button type="submit" className={open === 'approve' ? PRIMARY_BUTTON : DANGER_BUTTON} disabled={busy || !reason.trim()}>{t(open === 'approve' ? 'upload.approve' : 'led.batch.reject')}</button>
                      <button type="button" className={SECONDARY_BUTTON} disabled={busy} onClick={() => setAsking(null)}>{t('common.cancel')}</button>
                    </div>
                  </form>
                ) : (b.status === 'pending_approval' || b.rowsRejected > 0) && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {b.status === 'pending_approval' && <button type="button" disabled={busy} className={PRIMARY_BUTTON} onClick={() => (matches ? void approve(b) : ask(b.id, 'approve'))}>{t('upload.approve')}</button>}
                    {b.status === 'pending_approval' && <button type="button" disabled={busy} className={SECONDARY_BUTTON} onClick={() => ask(b.id, 'reject')}>{t('led.batch.reject')}</button>}
                    {b.rowsRejected > 0 && <button type="button" className={SECONDARY_BUTTON} onClick={() => void downloadRejectedRows(b.id).catch(() => setMessage({ tone: 'error', text: t('led.failed') }))}>{t('led.batch.report')} <bdi dir="ltr" className="tabular-nums">{b.rowsRejected}</bdi></button>}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
