'use client'

import { useState } from 'react'
import { adminFetch } from '@/lib/admin/adminSession'
import { shekels, type StockCard } from '@/lib/admin/stockCards'
import { useAdminT } from '@/lib/admin/translations'
import Alert from '@/components/admin/Alert'
import { SECONDARY_BUTTON } from '@/components/admin/formStyles'
import Rich from './Rich'
import type { StockAlertRow } from './useStock'

/** An open alert in words. The stored titles are English and technical, so the text is built from its kind and figures. */
function AlertText({ alert, cards }: { alert: StockAlertRow; cards: readonly StockCard[] }) {
  const { t } = useAdminT()
  const d = alert.detail ?? {}
  const face = Number(d.faceValueAgorot) || cards.find((c) => c.id === d.productId)?.faceValueAgorot
  const value = face ? `₪${shekels(face)}` : ''
  if (alert.kind === 'low_stock' && value) return <Rich text={t(Number(d.left) > 0 ? 'inv.alert.low' : 'inv.alert.out')} vars={{ value, n: Number(d.left) || 0 }} />
  if ((alert.kind === 'expiry_30' || alert.kind === 'expiry_7') && value) return <Rich text={t('inv.alert.expiry')} vars={{ value, n: Number(d.count) || 0, days: Number(d.days) || (alert.kind === 'expiry_7' ? 7 : 30) }} />
  if (alert.kind === 'balance_discrepancy') return <>{t('inv.alert.balance')} <bdi dir="ltr" className="font-mono text-xs">{String(d.voucherId ?? '').slice(0, 12)}</bdi></>
  if (alert.kind === 'sync_failures') return <Rich text={t('inv.alert.supplier')} vars={{ n: Number(d.failures) || 0, supplier: String(d.supplierId ?? '') }} />
  return <bdi dir="auto">{alert.message ?? alert.title ?? alert.kind}</bdi>
}

export default function StockAlerts({ alerts, cards, onChanged }: { alerts: readonly StockAlertRow[]; cards: readonly StockCard[]; onChanged: () => Promise<void> }) {
  const { t } = useAdminT()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const post = async (body: unknown) => {
    setBusy(true)
    setError(false)
    try {
      const res = await adminFetch('/api/admin/inventory/alerts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      if (!res.ok) throw new Error()
      await onChanged()
    } catch {
      setError(true)
    }
    setBusy(false)
  }
  return (
    <div className="space-y-3">
      {error && <Alert>{t('led.failed')}</Alert>}
      {alerts.length === 0 ? <p className="text-sm text-adm-muted">{t('led.alerts.none')}</p> : (
        <ul className="divide-y divide-adm-line overflow-hidden rounded-xl border border-adm-line">
          {alerts.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-3 px-4 py-2">
              <p className="min-w-0 text-sm text-adm-text"><AlertText alert={a} cards={cards} /></p>
              <button type="button" disabled={busy} className="min-h-11 shrink-0 rounded-lg px-3 text-sm font-semibold text-adm-accent hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-adm-accent disabled:opacity-50" onClick={() => void post({ action: 'resolve', id: a.id })}>{t('led.alerts.resolve')}</button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" disabled={busy} className={SECONDARY_BUTTON} onClick={() => void post({ action: 'run' })}>{t('led.alerts.run')}</button>
    </div>
  )
}
