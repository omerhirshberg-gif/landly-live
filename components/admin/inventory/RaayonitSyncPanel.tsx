'use client'

import { useCallback, useEffect, useState } from 'react'
import { adminFetch } from '@/lib/admin/adminSession'
import { formatIsraeliDateTime } from '@/lib/admin/formatDate'
import { useAdminT } from '@/lib/admin/translations'
import { isolateLtr } from '@/lib/home/superShowcase'
import Alert from '@/components/admin/Alert'
import StatusBadge, { type StatusTone } from '@/components/admin/StatusBadge'
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from '@/components/admin/formStyles'
import { ArrowLeftRight, RefreshCw } from 'lucide-react'

interface Counts { rows: number; liveBrands: number; existing: number; added: number; addedKnown: number; pendingReview: number; reactivated: number; archived: number; unchanged: number; autoApplied?: number; needsApproval?: number }
interface Report {
  date: string
  status: 'ok' | 'aborted_guard' | 'error' | 'skipped'
  dry: boolean
  abortReason?: string
  finishedAt?: string | null
  counts: Counts | null
  added: { key: string; nameHe: string; kind: 'known' | 'unknown' }[]
  reactivated: { key: string; nameHe: string; kind: 'known' | 'unknown' }[]
  archived: { id: string; nameHe: string }[]
}

interface MirrorState { configured: boolean; peerHost: string | null; origin: 'dev' | 'prod'; at: string | null; ok: boolean | null; error: string | null; queued: number }

const STATUS_TONE: Record<Report['status'], StatusTone> = { ok: 'emerald', aborted_guard: 'amber', error: 'rose', skipped: 'slate' }

// The daily Raayonit sync at a glance (the run the 04:00 cron did, from raayonit_sync_logs) and the manual path: preview the
// difference first (nothing is written), then confirm to apply it. New partners no rule knows yet wait in "Pending review".
export default function RaayonitSyncPanel({ approval, onChanged }: { /** Changes and new businesses waiting for an admin's decision right now. */ approval: number; onChanged: () => void }) {
  const { t } = useAdminT()
  const [last, setLast] = useState<Report | null | undefined>(undefined)
  const [preview, setPreview] = useState<Report | null>(null)
  const [busy, setBusy] = useState<'preview' | 'apply' | null>(null)
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null)
  const [mirror, setMirror] = useState<MirrorState | null>(null)
  const [mirrorBusy, setMirrorBusy] = useState<'reconcile' | 'retry' | null>(null)
  const [mirrorNote, setMirrorNote] = useState<{ tone: 'success' | 'error'; text: string } | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await adminFetch('/api/admin/raayonit/review')
      if (!res.ok) throw new Error()
      const data = await res.json()
      setLast(data.lastRun ? { ...data.lastRun, counts: data.lastRun.counts, reactivated: [] } : null)
    } catch {
      setLast(null)
    }
  }, [])
  useEffect(() => { void load() }, [load])
  const loadMirror = useCallback(async () => {
    try {
      const res = await adminFetch('/api/admin/raayonit/mirror')
      if (res.ok) setMirror(await res.json())
    } catch { /* the bar just stays hidden */ }
  }, [])
  useEffect(() => { void loadMirror() }, [loadMirror])
  const mirrorAction = async (action: 'reconcile' | 'retry') => {
    setMirrorBusy(action)
    setMirrorNote(null)
    try {
      const res = await adminFetch('/api/admin/raayonit/mirror/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) })
      const data = await res.json().catch(() => ({}))
      if (data.status) setMirror(data.status)
      if (action === 'retry') setMirrorNote({ tone: data.failed ? 'error' : 'success', text: data.failed ? t('rs.mirror.failed') : t('rs.mirror.retried', { n: data.sent ?? 0 }) })
      else if (!res.ok) throw new Error(data.error)
      else { setMirrorNote({ tone: 'success', text: t('rs.mirror.reconciled', { pushed: data.summary?.pushed ?? 0, pulled: data.summary?.pulled ?? 0 }) }); onChanged() }
    } catch (err) {
      setMirrorNote({ tone: 'error', text: (err as Error).message || t('rs.mirror.failed') })
    } finally {
      setMirrorBusy(null)
    }
  }

  const run = async (apply: boolean, force = false) => {
    setBusy(apply ? 'apply' : 'preview')
    setMessage(null)
    try {
      const res = await adminFetch('/api/admin/raayonit/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'diff', apply, force }) })
      const data = (await res.json().catch(() => ({}))) as Report & { error?: string }
      if (!res.ok) throw new Error(data.error)
      if (apply) {
        setPreview(null)
        setMessage(data.status === 'ok' ? { tone: 'success', text: t('rs.applied') } : { tone: 'error', text: t('rs.stopped', { reason: data.abortReason ?? data.status }) })
        await load()
        onChanged()
      } else {
        setPreview(data)
      }
    } catch (err) {
      setMessage({ tone: 'error', text: (err as Error).message || t('rs.failed') })
    } finally {
      setBusy(null)
    }
  }

  const counts = last?.counts
  const changes = preview ? preview.added.length + preview.reactivated.length + preview.archived.length : 0

  return (
    <section aria-labelledby="raayonit-sync" className="mb-8 rounded-2xl border border-adm-line bg-adm-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="raayonit-sync" className="text-base font-bold tracking-tight text-adm-text">{t('rs.title')}</h2>
          <p className="mt-1 text-sm text-adm-muted">{t('rs.subtitle')}</p>
        </div>
        {last && <StatusBadge tone={STATUS_TONE[last.status]} icon={last.status === 'ok' ? 'fa-circle-check' : 'fa-triangle-exclamation'}>{t(`rs.status.${last.status}` as 'rs.status.ok')}</StatusBadge>}
      </div>

      <p className="mt-3 text-sm text-adm-text-2">
        {last === undefined ? t('rs.loading') : last ? t('rs.summary', { date: isolateLtr(formatIsraeliDateTime(last.finishedAt)), applied: isolateLtr(String(last.counts?.autoApplied ?? 0)), approval: isolateLtr(String(approval)), unchanged: isolateLtr(String(last.counts?.unchanged ?? 0)) }) : t('rs.summaryNone')}
      </p>
      {last?.abortReason && <Alert tone="warning" className="mt-3">{t('rs.stopped', { reason: last.abortReason })}</Alert>}

      {mirror && (
        <div className="mt-4 rounded-xl border border-adm-line bg-adm-sunken p-3.5" data-testid="mirror-bar">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <p className="flex min-w-0 flex-1 basis-56 items-center gap-2 text-sm font-semibold text-adm-text">
              <RefreshCw className="size-4 shrink-0 text-adm-muted" strokeWidth={1.75} aria-hidden="true" />
              {mirror.configured ? t('rs.mirror.title') : t('rs.mirror.titleOff')}
              {mirror.configured && (
                <bdi dir="ltr" className="inline-flex items-center gap-1.5 rounded-md bg-adm-raised px-2 py-0.5 text-xs font-bold tracking-wide text-adm-text-2">
                  DEV<ArrowLeftRight className="size-3.5" strokeWidth={1.75} aria-hidden="true" />PROD
                </bdi>
              )}
            </p>
            {mirror.configured && (
              <>
                <StatusBadge tone={mirror.ok === false ? 'amber' : mirror.ok ? 'emerald' : 'slate'}>{mirror.ok === false ? t('rs.mirror.failed') : mirror.ok ? t('rs.mirror.ok') : t('rs.mirror.never')}</StatusBadge>
                {mirror.queued > 0 && <StatusBadge tone="amber"><bdi dir="ltr" className="tabular-nums">{mirror.queued}</bdi>{t('rs.mirror.queued', { n: '' }).trim()}</StatusBadge>}
              </>
            )}
          </div>
          {mirror.configured ? (
            <>
              <p className="mt-1.5 text-xs text-adm-muted">
                {t('rs.mirror.peer', { host: isolateLtr(mirror.peerHost ?? '') })}
                {mirror.at ? <> {'·'} {t('rs.mirror.last', { date: isolateLtr(formatIsraeliDateTime(mirror.at)) })}</> : null}
              </p>
              {mirror.ok === false && mirror.error ? <p className="mt-1 text-xs text-adm-danger"><bdi dir="ltr">{mirror.error}</bdi></p> : null}
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <button type="button" className={`${PRIMARY_BUTTON} w-full sm:w-auto`} onClick={() => void mirrorAction('reconcile')} disabled={mirrorBusy !== null}>
                  <RefreshCw className={`size-4 ${mirrorBusy === 'reconcile' ? 'animate-spin motion-reduce:animate-none' : ''}`} strokeWidth={1.75} aria-hidden="true" />
                  {mirrorBusy === 'reconcile' ? t('rs.mirror.reconciling') : t('rs.mirror.reconcile')}
                </button>
                {mirror.queued > 0 && <button type="button" className={`${SECONDARY_BUTTON} w-full sm:w-auto`} onClick={() => void mirrorAction('retry')} disabled={mirrorBusy !== null}>{t('rs.mirror.retry')}</button>}
              </div>
            </>
          ) : (
            <p className="mt-1.5 text-xs text-adm-muted">{t('rs.mirror.off')}</p>
          )}
          {mirrorNote && <Alert tone={mirrorNote.tone === 'success' ? 'success' : undefined} className="mt-3">{mirrorNote.text}</Alert>}
        </div>
      )}

      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <button type="button" className={`${SECONDARY_BUTTON} w-full sm:w-auto`} onClick={() => void run(false)} disabled={busy !== null}>
          <i className="fa-solid fa-magnifying-glass text-xs" aria-hidden="true" />
          {busy === 'preview' ? t('rc.syncing') : t('rs.runNow')}
        </button>
      </div>
      {message && <Alert tone={message.tone === 'success' ? 'success' : undefined} className="mt-4">{message.text}</Alert>}

      {preview && (
        <div className="mt-4 rounded-xl border border-adm-line-strong bg-adm-sunken p-4" aria-live="polite">
          <h3 className="text-sm font-bold text-adm-text">{t('rs.previewTitle')}</h3>
          {preview.status !== 'ok' ? (
            <Alert tone="warning" className="mt-3">{t('rs.stopped', { reason: preview.abortReason ?? preview.status })}</Alert>
          ) : changes === 0 ? (
            <p className="mt-2 text-sm text-adm-muted">{t('rs.noChanges', { n: preview.counts?.unchanged ?? 0 })}</p>
          ) : (
            <div className="mt-3 space-y-3 text-sm">
              <NameList title={t('rs.added')} tone="emerald" items={preview.added.map((a) => ({ id: a.key, name: a.nameHe, note: a.kind === 'known' ? t('rs.kind.known') : t('rs.kind.unknown') }))} />
              <NameList title={t('rs.reactivated')} tone="blue" items={preview.reactivated.map((a) => ({ id: a.key, name: a.nameHe, note: a.kind === 'known' ? t('rs.kind.known') : t('rs.kind.unknown') }))} />
              <NameList title={t('rs.archived')} tone="amber" items={preview.archived.map((a) => ({ id: a.id, name: a.nameHe, note: '' }))} />
            </div>
          )}
          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            {preview.status === 'ok' && changes > 0 && (
              <button type="button" className={`${PRIMARY_BUTTON} w-full sm:w-auto`} onClick={() => void run(true)} disabled={busy !== null}>
                <i className="fa-solid fa-check text-xs" aria-hidden="true" />
                {busy === 'apply' ? t('rc.syncing') : t('rs.confirm')}
              </button>
            )}
            {preview.status === 'aborted_guard' && preview.counts && (
              <button type="button" className={`${SECONDARY_BUTTON} w-full sm:w-auto`} onClick={() => void run(true, true)} disabled={busy !== null}>
                {busy === 'apply' ? t('rc.syncing') : t('rs.override')}
              </button>
            )}
            <button type="button" className={`${SECONDARY_BUTTON} w-full sm:w-auto`} onClick={() => setPreview(null)} disabled={busy !== null}>{t('rs.cancel')}</button>
          </div>
        </div>
      )}
    </section>
  )
}

function NameList({ title, tone, items }: { title: string; tone: StatusTone; items: { id: string; name: string; note: string }[] }) {
  if (items.length === 0) return null
  return (
    <div>
      <p className="mb-1.5 flex items-center gap-2 font-semibold text-adm-text">
        <StatusBadge tone={tone}><bdi dir="ltr" className="tabular-nums">{items.length}</bdi></StatusBadge>
        {title}
      </p>
      <ul className="divide-y divide-adm-line overflow-hidden rounded-lg border border-adm-line bg-adm-surface">
        {items.map((i) => (
          <li key={i.id} className="flex items-center justify-between gap-3 px-3 py-2">
            <span dir="auto" className="min-w-0 truncate text-adm-text">{i.name}</span>
            {i.note && <span className="shrink-0 text-xs text-adm-muted">{i.note}</span>}
          </li>
        ))}
      </ul>
    </div>
  )
}
