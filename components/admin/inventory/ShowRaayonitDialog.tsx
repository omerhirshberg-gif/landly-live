'use client'

import { useState } from 'react'
import { adminFetch } from '@/lib/admin/adminSession'
import { useAdminT } from '@/lib/admin/translations'
import Alert from '@/components/admin/Alert'
import { DANGER_BUTTON, PRIMARY_BUTTON, SECONDARY_BUTTON } from '@/components/admin/formStyles'
import PoolSheet from './PoolSheet'

/** Showing or hiding Raayonit on the whole site: always asked here first, in both directions, with what customers will see. */
export default function ShowRaayonitDialog({ on, onClose, onDone }: { /** The switch now. */ on: boolean; onClose: () => void; onDone: (message: string) => void }) {
  const { t } = useAdminT()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const apply = async () => {
    setBusy(true)
    setError(null)
    try {
      const res = await adminFetch('/api/admin/inventory/flags', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ raayonitDisplay: !on }) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || t('led.failed'))
      // A value pinned in the server's environment wins over this switch.
      if (data.raayonitDisplay !== !on) throw new Error(t('inv.show.pinned'))
      onDone(t(on ? 'inv.show.hidden' : 'inv.show.shown'))
    } catch (err) {
      setError((err as Error).message || t('led.failed'))
      setBusy(false)
    }
  }
  return (
    <PoolSheet title={t(on ? 'inv.show.offTitle' : 'inv.show.onTitle')} onClose={() => { if (!busy) onClose() }}>
      {error && <Alert className="mb-4">{error}</Alert>}
      <p className="text-[15px] leading-relaxed text-adm-text-2">{t(on ? 'inv.show.offBody' : 'inv.show.onBody')}</p>
      <div className="mt-6 flex flex-col gap-3 sm:flex-row-reverse sm:justify-start">
        <button type="button" className={on ? DANGER_BUTTON : PRIMARY_BUTTON} disabled={busy} onClick={() => void apply()}>{t(on ? 'inv.show.offConfirm' : 'inv.show.onConfirm')}</button>
        <button type="button" autoFocus className={SECONDARY_BUTTON} disabled={busy} onClick={onClose}>{t('common.cancel')}</button>
      </div>
    </PoolSheet>
  )
}
