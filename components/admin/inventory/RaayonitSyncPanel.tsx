'use client'

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { adminFetch } from '@/lib/admin/adminSession'
import { formatIsraeliDateTime } from '@/lib/admin/formatDate'
import { useAdminT } from '@/lib/admin/translations'
import Alert from '@/components/admin/Alert'
import StatusBadge, { type StatusTone } from '@/components/admin/StatusBadge'
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from '@/components/admin/formStyles'
import { ArrowLeftRight } from 'lucide-react'
import Rich from '@/components/admin/inventory/Rich'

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

/** The last nightly check and the DEV / PROD connection: read once for the page, so the header's status line and the Sync tab agree. */
export function useSyncStatus() {
  const [last, setLast] = useState<Report | null | undefined>(undefined)
  const [lastFailed, setLastFailed] = useState(false)
  const [mirror, setMirror] = useState<MirrorState | null>(null)
  const loadLast = useCallback(async () => {
    try {
      const res = await adminFetch('/api/admin/raayonit/review')
      if (!res.ok) throw new Error()
      const data = await res.json()
      setLast(data.lastRun ? { ...data.lastRun, reactivated: [] } : null)
      setLastFailed(false)
    } catch {
      setLast(null)
      setLastFailed(true)
    }
  }, [])
  const loadMirror = useCallback(async () => {
    try {
      const res = await adminFetch('/api/admin/raayonit/mirror')
      if (res.ok) setMirror(await res.json())
    } catch { /* the card says it is not available */ }
  }, [])
  useEffect(() => { void loadLast(); void loadMirror() }, [loadLast, loadMirror])
  const health: 'loading' | 'never' | 'ok' | 'problem' = last === undefined ? 'loading'
    : lastFailed || last?.status === 'error' || last?.status === 'aborted_guard' || (mirror?.configured && mirror.ok === false) ? 'problem' : last === null ? 'never' : 'ok'
  return { last, lastFailed, mirror, setMirror, loadLast, health }
}
export type SyncStatus = ReturnType<typeof useSyncStatus>

// Two syncs that are easy to confuse, one card each, in plain words: checking Raayonit's website for new changes, and keeping the
// development and live sites in line. Checking always previews first (nothing is written) and applies only after a confirmation.
export default function RaayonitSyncPanel({ sync, approval, onChanged }: { sync: SyncStatus; /** Changes and new businesses waiting for an admin's decision right now. */ approval: number; onChanged: () => void }) {
  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
      <WebsiteCard sync={sync} approval={approval} onChanged={onChanged} />
      <EnvironmentsCard sync={sync} onChanged={onChanged} />
    </div>
  )
}

function SyncCard({ id, title, note, badge, children }: { id: string; title: ReactNode; note: string; badge: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="rounded-2xl border border-adm-line bg-adm-surface p-5 shadow-sm sm:p-6" data-testid={id}>
      <div className="flex items-start justify-between gap-3">
        <h2 id={id} className="text-lg font-bold tracking-tight text-adm-text">{title}</h2>
        <span className="shrink-0">{badge}</span>
      </div>
      <p className="mt-1.5 text-sm leading-relaxed text-adm-text-2">{note}</p>
      {children}
    </section>
  )
}

function WebsiteCard({ sync, approval, onChanged }: { sync: SyncStatus; approval: number; onChanged: () => void }) {
  const { t } = useAdminT()
  const { last, lastFailed, loadLast } = sync
  const [preview, setPreview] = useState<Report | null>(null)
  const [busy, setBusy] = useState<'preview' | 'apply' | null>(null)
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null)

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
        await loadLast()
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
  const found = preview ? preview.added.length + preview.reactivated.length + preview.archived.length : 0

  return (
    <SyncCard id="sync-website" title={t('rs.title')} note={t('rs.subtitle')} badge={last ? <StatusBadge tone={STATUS_TONE[last.status] ?? 'slate'}>{t(`rs.status.${last.status}` as 'rs.status.ok')}</StatusBadge> : null}>
      <p className="mt-4 text-sm text-adm-muted">
        {last === undefined ? t('rs.loading') : lastFailed ? t('rs.lastFailed') : last === null ? t('rs.summaryNone')
          : <Rich text={t('rs.summary')} vars={{ date: formatIsraeliDateTime(last.finishedAt), applied: last.counts?.autoApplied ?? 0, approval }} />}
      </p>
      {last?.abortReason && <Alert tone="warning" className="mt-3">{t('rs.stopped', { reason: last.abortReason })}</Alert>}
      <button type="button" className={`${PRIMARY_BUTTON} mt-5 w-full sm:w-auto`} onClick={() => void run(false)} disabled={busy !== null}>{busy === 'preview' ? t('rs.checking') : t('rs.runNow')}</button>
      {message && <Alert tone={message.tone} className="mt-4">{message.text}</Alert>}

      {preview && (
        <div className="mt-4 rounded-xl border border-adm-line-strong bg-adm-sunken p-4" aria-live="polite">
          <h3 className="text-sm font-bold text-adm-text">{t('rs.previewTitle')}</h3>
          {preview.status !== 'ok' ? (
            <Alert tone="warning" className="mt-3">{t('rs.stopped', { reason: preview.abortReason ?? preview.status })}</Alert>
          ) : found === 0 ? (
            <p className="mt-2 text-sm text-adm-muted"><Rich text={t('rs.noChanges')} vars={{ n: preview.counts?.unchanged ?? 0 }} /></p>
          ) : (
            <div className="mt-3 space-y-3 text-sm">
              <NameList title={t('rs.added')} items={preview.added.map((a) => ({ id: a.key, name: a.nameHe, note: a.kind === 'known' ? t('rs.kind.known') : t('rs.kind.unknown') }))} />
              <NameList title={t('rs.reactivated')} items={preview.reactivated.map((a) => ({ id: a.key, name: a.nameHe, note: a.kind === 'known' ? t('rs.kind.known') : t('rs.kind.unknown') }))} />
              <NameList title={t('rs.archived')} items={preview.archived.map((a) => ({ id: a.id, name: a.nameHe, note: '' }))} />
            </div>
          )}
          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            {preview.status === 'ok' && found > 0 && <button type="button" className={`${PRIMARY_BUTTON} w-full sm:w-auto`} onClick={() => void run(true)} disabled={busy !== null}>{busy === 'apply' ? t('rc.syncing') : t('rs.confirm')}</button>}
            {preview.status === 'aborted_guard' && preview.counts && <button type="button" className={`${SECONDARY_BUTTON} w-full sm:w-auto`} onClick={() => void run(true, true)} disabled={busy !== null}>{busy === 'apply' ? t('rc.syncing') : t('rs.override')}</button>}
            <button type="button" className={`${SECONDARY_BUTTON} w-full sm:w-auto`} onClick={() => setPreview(null)} disabled={busy !== null}>{t(found > 0 ? 'rs.cancel' : 'common.close')}</button>
          </div>
        </div>
      )}
    </SyncCard>
  )
}

function EnvironmentsCard({ sync, onChanged }: { sync: SyncStatus; onChanged: () => void }) {
  const { t, locale } = useAdminT()
  const { mirror, setMirror } = sync
  const [busy, setBusy] = useState<'reconcile' | 'retry' | null>(null)
  const [note, setNote] = useState<{ tone: 'success' | 'error'; text: string } | null>(null)

  const act = async (action: 'reconcile' | 'retry') => {
    setBusy(action)
    setNote(null)
    try {
      const res = await adminFetch('/api/admin/raayonit/mirror/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) })
      const data = await res.json().catch(() => ({}))
      if (data.status) setMirror(data.status)
      if (!res.ok) throw new Error(data.error)
      if (action === 'retry') setNote(data.failed ? { tone: 'error', text: t('rs.mirror.actionFailed') } : { tone: 'success', text: t('rs.mirror.retried', { n: data.sent ?? 0 }) })
      else { setNote({ tone: 'success', text: t('rs.mirror.reconciled', { pushed: data.summary?.pushed ?? 0, pulled: data.summary?.pulled ?? 0 }) }); onChanged() }
    } catch (err) {
      setNote({ tone: 'error', text: (err as Error).message || t('rs.mirror.actionFailed') })
    } finally {
      setBusy(null)
    }
  }

  const connected = mirror?.configured === true
  const badge = !connected ? null : mirror.ok === false ? <StatusBadge tone="amber">{t('rs.mirror.failed')}</StatusBadge> : mirror.ok ? <StatusBadge tone="emerald">{t('rs.status.ok')}</StatusBadge> : null
  return (
    <SyncCard id="sync-environments" title={<Rich text={t('rs.mirror.title')} vars={{ dev: 'DEV', prod: locale === 'he' ? 'PROD' : <><ArrowLeftRight className="me-1.5 inline size-4 align-[-2px]" strokeWidth={2} aria-hidden="true" />PROD</> }} />} note={t('rs.mirror.note')} badge={badge}>
      {!connected ? <p className="mt-4 text-sm text-adm-muted">{t(mirror ? 'rs.mirror.off' : 'rs.loading')}</p> : (
        <>
          <p className="mt-4 text-sm text-adm-muted">
            <Rich text={t('rs.mirror.peer')} vars={{ host: mirror.peerHost ?? '' }} /> · {mirror.at ? <Rich text={t('rs.mirror.last')} vars={{ date: formatIsraeliDateTime(mirror.at) }} /> : t('rs.mirror.never')}
          </p>
          {mirror.ok === false && mirror.error ? <p className="mt-1 text-xs text-adm-danger"><bdi dir="ltr">{mirror.error}</bdi></p> : null}
          <button type="button" className={`${PRIMARY_BUTTON} mt-5 w-full sm:w-auto`} onClick={() => void act('reconcile')} disabled={busy !== null}>{busy === 'reconcile' ? t('rs.mirror.reconciling') : t(mirror.origin === 'prod' ? 'rs.mirror.withDev' : 'rs.mirror.withLive')}</button>
          {mirror.queued > 0 && (
            <div className="mt-4 flex flex-col gap-2 border-t border-adm-line pt-4 text-sm text-adm-text-2 sm:flex-row sm:items-center sm:justify-between">
              <p><Rich text={t('rs.mirror.queued')} vars={{ n: mirror.queued }} /></p>
              <button type="button" className={SECONDARY_BUTTON} onClick={() => void act('retry')} disabled={busy !== null}>{t('rs.mirror.retry')}</button>
            </div>
          )}
        </>
      )}
      {note && <Alert tone={note.tone} className="mt-4">{note.text}</Alert>}
    </SyncCard>
  )
}

function NameList({ title, items }: { title: string; items: { id: string; name: string; note: string }[] }) {
  if (items.length === 0) return null
  return (
    <div>
      <p className="mb-1.5 flex items-center gap-1.5 font-semibold text-adm-text">{title}<bdi dir="ltr" className="tabular-nums text-adm-muted">{items.length}</bdi></p>
      <ul className="divide-y divide-adm-line overflow-hidden rounded-lg border border-adm-line bg-adm-surface">
        {items.map((i) => (
          <li key={i.id} className="flex items-center justify-between gap-3 px-3 py-2">
            <span className="min-w-0 break-words text-adm-text"><bdi dir="auto">{i.name}</bdi></span>
            {i.note && <span className="shrink-0 text-xs text-adm-muted">{i.note}</span>}
          </li>
        ))}
      </ul>
    </div>
  )
}
