'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { formatIsraeliDateTime } from '@/lib/admin/formatDate'
import { DIRECTORY_FILTERS, WORKFLOW_TABS, workflowOf, type CardTab, type DirectoryFilter, type WorkflowTab } from '@/lib/inventory/raayonitCardTabs'
import { filterOfState, isDecisionState, linkedFailures, REVIEW_FILTERS, rowErrorKey, type ChangedRow, type ReviewFilter } from '@/lib/inventory/raayonitChangedList'
import type { RowError } from '@/components/admin/inventory/ChangedCard'
import { Check, CheckCheck, Info } from 'lucide-react'
import { adminCategoryOf, groupByRaayonitCategory, keepCategory } from '@/lib/inventory/raayonitCardGroups'
import { isRaayonitCategoryId, raayonitCategoryName } from '@/lib/offers/raayonitCategories'
import { isolateLtr } from '@/lib/home/superShowcase'
import { adminFetch } from '@/lib/admin/adminSession'
import { useAdminT } from '@/lib/admin/translations'
import { brandsSheetTemplate } from '@/lib/inventory/raayonitCatalog'
import { isSheetFile, MAX_SHEET_BYTES, readCodeSheetFile } from '@/lib/inventory/readCodeSheetFile'
import Alert from '@/components/admin/Alert'
import RaayonitSyncPanel from '@/components/admin/inventory/RaayonitSyncPanel'
import ChangedCard from '@/components/admin/inventory/ChangedCard'
import { announceRaayonitReview } from '@/lib/admin/raayonitReviewCount'
import { scrollRevealIntoView } from '@/lib/admin/scrollReveal'
import StatusBadge from '@/components/admin/StatusBadge'
import { BUSINESS_CATEGORIES } from '@/lib/categories'
import { ADMIN_SELECT, PRIMARY_BUTTON, SECONDARY_BUTTON } from '@/components/admin/formStyles'

type PanelTab = WorkflowTab
const PANEL_TABS: readonly PanelTab[] = WORKFLOW_TABS

interface Card {
  id: string; title: string; brandName: string; perkScope: 'multi_chain' | 'single_business'; published: boolean; pending: boolean; tab: CardTab
  archivedAt: string | null; rejected: boolean; superseded: boolean; deletable: boolean; category: string; raayonitCategories: string[]; chainsCount: number; originalPrice: number; offerPrice: number
}

// The generated Raayonit cards in three places: "Needs your review" (what the sync found: already applied, or waiting for a decision), "New businesses"
// (not on the site yet) and the Directory (live, archived, hidden), with the one-line daily sync summary above. Every action says what it does: publish business on site, remove from site
// (archive), restore to site, delete business permanently (archived cards with no orders or vouchers only).
export default function RaayonitCardsPanel({ onChanged }: { onChanged: () => void }) {
  const { t, tn, dir, locale } = useAdminT()
  const fileRef = useRef<HTMLInputElement>(null)
  const [cards, setCards] = useState<Card[] | null>(null)
  const [busy, setBusy] = useState<'sheet' | 'publish' | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [message, setMessage] = useState<{ tone: 'success' | 'error' | 'warning'; text: string } | null>(null)
  const [tab, setTab] = useState<PanelTab>('review')
  const [dirFilter, setDirFilter] = useState<DirectoryFilter>('active')
  const [changes, setChanges] = useState<ChangedRow[] | null>(null)
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('all')
  const [undo, setUndo] = useState<{ ids: string[]; text: string } | null>(null)
  // A failed action on one change shows inside that change's card, under the button that was clicked (not in the banner at the top).
  const [rowErrors, setRowErrors] = useState<Record<string, RowError>>({})
  const clearRowError = (id: string) => setRowErrors((all) => { const next = { ...all }; delete next[id]; return next })
  const panelRef = useRef<HTMLDivElement>(null)
  const firstPaint = useRef(true)
  // A tab or filter changed what is shown below: bring it into view (not on the first paint).
  useEffect(() => {
    if (firstPaint.current) { firstPaint.current = false; return }
    scrollRevealIntoView(panelRef.current, 'top')
  }, [tab, dirFilter, reviewFilter])
  const [category, setCategory] = useState('all')
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [categories, setCategories] = useState<Record<string, string>>({})

  const load = useCallback(async () => {
    try {
      const res = await adminFetch('/api/admin/raayonit/offers')
      if (!res.ok) throw new Error()
      setCards((await res.json()).offers ?? [])
      const log = await adminFetch('/api/admin/raayonit/offers?view=changes')
      setChanges(log.ok ? ((await log.json()).changes ?? []) : [])
      announceRaayonitReview()
    } catch {
      setMessage({ tone: 'error', text: t('rc.loadFailed') })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => { void load() }, [load])

  const sync = async (source: 'sheet', matrix?: unknown[][]) => {
    setBusy('sheet')
    setMessage(null)
    try {
      const res = await adminFetch('/api/admin/raayonit/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ source, matrix }) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error)
      setMessage({ tone: 'success', text: t('rc.synced', { created: data.created, updated: data.updated, brands: data.brands }) })
      await load()
      onChanged()
    } catch (err) {
      setMessage({ tone: 'error', text: (err as Error).message || t('rc.syncFailed') })
    } finally {
      setBusy(null)
    }
  }

  const readSheet = async (file: File | undefined) => {
    if (!file) return
    if (!isSheetFile(file) || file.size > MAX_SHEET_BYTES) return setMessage({ tone: 'error', text: t('rc.badFile') })
    try {
      await sync('sheet', await readCodeSheetFile(file))
    } catch {
      setMessage({ tone: 'error', text: t('rc.badFile') })
    }
  }

  const downloadTemplate = async () => {
    const XLSX = await import('xlsx')
    const sheet = XLSX.utils.aoa_to_sheet(brandsSheetTemplate())
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, sheet, 'Brands')
    XLSX.writeFile(book, 'raayonit-brands-and-branches.xlsx')
  }

  // Raayonit's own category names (admin language only: he or en).
  // The first is the group the row sits in; the rest are the other categories Raayonit also lists the business under (Chains included).
  const categoryNames = (card: Card) => {
    const own = adminCategoryOf(card.raayonitCategories)
    return [own, ...card.raayonitCategories.filter((id) => id !== own)].filter(isRaayonitCategoryId).map((id) => raayonitCategoryName(id, locale))
  }

  // The result of an admin action: success, or a non-blocking warning when the other environment did not receive it (it is queued and retried).
  const done = (text: string, data: { mirror?: { ok?: boolean } }) => (data.mirror?.ok === false ? { tone: 'warning' as const, text: `${text} ${t('rs.mirror.warn')}` } : { tone: 'success' as const, text })
  const act = async (body: Record<string, unknown>, success: (data: Record<string, number>) => string) => {
    setBusy('publish')
    setMessage(null)
    setConfirmDelete(null)
    try {
      const res = await adminFetch('/api/admin/raayonit/offers', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error)
      setMessage(done(success(data), data))
      await load()
      onChanged()
    } catch (err) {
      setMessage({ tone: 'error', text: (err as Error).message || t('rc.publishFailed') })
    } finally {
      setBusy(null)
    }
  }
  const publish = (published: boolean, ids?: string[]) => act(ids ? { published, ids } : { published, all: true }, (d) => t(published ? 'rc.published' : 'rc.unpublished', { n: d.changed ?? 0 }))
  const restore = (id: string) => act({ action: 'restore', ids: [id] }, (d) => t('rc.restored', { n: d.changed ?? 0 }))
  const remove = (id: string) => act({ action: 'delete', ids: [id] }, (d) => ((d.deleted ?? 0) > 0 ? t('rc.deleted', { n: d.deleted }) : t('rc.deleteRefused')))

  // Marks "already applied" changes reviewed (one, or the whole visible list) and offers an undo.
  // `rowId`: clicked on one card, so a failure shows on that card; without it (Clear all) it shows in the banner.
  const markReviewed = async (ids: string[], rowId?: string) => {
    setBusy('publish')
    setMessage(null)
    setUndo(null)
    if (rowId) clearRowError(rowId)
    let status: number | null = null
    try {
      const res = await adminFetch('/api/admin/inventory/changes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'review', ids }) })
      status = res.status
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error)
      if (data.changed > 0) setUndo({ ids: data.ids ?? [], text: t('rc.rv.cleared', { n: data.changed }) })
      if (data.mirror?.ok === false) setMessage({ tone: 'warning', text: t('rs.mirror.warn') })
      await load()
    } catch (err) {
      if (rowId) setRowErrors((all) => ({ ...all, [rowId]: { text: t(rowErrorKey(status, (err as Error).message)), retry: () => void markReviewed(ids, rowId) } }))
      else setMessage({ tone: 'error', text: (err as Error).message || t('rs.reviewFailed') })
    } finally {
      setBusy(null)
    }
  }
  const undoReview = async () => {
    if (!undo) return
    setBusy('publish')
    try {
      const res = await adminFetch('/api/admin/inventory/changes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'undo', ids: undo.ids }) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error)
      setUndo(null)
      setMessage({ tone: 'success', text: t('rc.rv.undone', { n: data.changed ?? 0 }) })
      await load()
    } catch (err) {
      setMessage({ tone: 'error', text: (err as Error).message || t('rs.reviewFailed') })
    } finally {
      setBusy(null)
    }
  }
  // Approve or keep a change that needs a decision (a new business, a closure, removed branches), for the business and, when ticked, its linked ones.
  const decide = async (row: ChangedRow, action: 'approve' | 'dismiss', alsoIds: string[]) => {
    setBusy('publish')
    setMessage(null)
    setUndo(null)
    clearRowError(row.id)
    let status: number | null = null
    try {
      const res = await adminFetch('/api/admin/inventory/changes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, id: row.id, alsoIds }) })
      status = res.status
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error)
      const result = done(data.applied === 'card_missing' ? t('rc.rv.cardMissing') : tn('rc.rv.decided', typeof data.changed === 'number' ? data.changed : 1), data)
      // Linked changes that could not be decided: a warning here, and the reason inline on each of their own rows (with a retry for that row alone).
      const failed = linkedFailures(data.failed)
      setMessage(failed.length ? { tone: 'warning', text: `${result.text} ${tn('rc.rv.linkedFailed', failed.length)}` } : result)
      if (failed.length) {
        const known = new Map((changes ?? []).map((c) => [c.id, c]))
        setRowErrors((all) => ({
          ...all,
          ...Object.fromEntries(failed.map((f) => [f.id, { text: t(rowErrorKey(f.status, f.error)), retry: () => { const r = known.get(f.id); if (r) void decide(r, action, []) } }])),
        }))
      }
      await load()
      onChanged()
    } catch (err) {
      setRowErrors((all) => ({ ...all, [row.id]: { text: t(rowErrorKey(status, (err as Error).message)), retry: () => void decide(row, action, alsoIds) } }))
    } finally {
      setBusy(null)
    }
  }

  const review = async (action: 'approve' | 'reject', id: string, category?: string) => {
    setBusy('publish')
    setMessage(null)
    try {
      const res = await adminFetch('/api/admin/raayonit/review', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ids: [id], ...(category ? { category } : {}) }) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error)
      setMessage(done(t(action === 'approve' ? 'rs.approved' : 'rs.rejected', { n: data.changed }), data))
      await load()
      onChanged()
    } catch (err) {
      setMessage({ tone: 'error', text: (err as Error).message || t('rs.reviewFailed') })
    } finally {
      setBusy(null)
    }
  }

  const renderRow = (card: Card) => (
    <li key={card.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
      <div className="min-w-0 flex-1 basis-48">
        <p dir="auto" className="line-clamp-2 text-sm font-semibold text-adm-text">{card.title}</p>
        <p className="mt-0.5 text-xs text-adm-muted">
          {card.perkScope === 'multi_chain' ? t('rc.general') : t('rc.brand')}
          {card.chainsCount > 0 ? <> · <bdi dir="ltr" className="tabular-nums">{card.chainsCount}</bdi> {card.perkScope === 'multi_chain' ? t('rc.chains') : t('rc.branches')}</> : null}
        </p>
        {card.perkScope !== 'multi_chain' && categoryNames(card).length > 0 && (
          <p dir="auto" className="mt-0.5 text-xs text-adm-muted">
            {t('rc.categoryLabel')}: {categoryNames(card)[0]}
            {categoryNames(card).length > 1 ? <> · {t('rc.alsoIn')} {categoryNames(card).slice(1).join(', ')}</> : null}
          </p>
        )}
        {card.tab === 'archive' && (
          <p className="mt-0.5 text-xs text-adm-muted">{t('rc.archivedReason')} · {t('rc.removedOn')} <bdi dir="ltr" className="tabular-nums">{formatIsraeliDateTime(card.archivedAt)}</bdi></p>
        )}
      </div>

      {card.tab === 'active' && (
        <>
          <StatusBadge tone="emerald" icon="fa-circle-check">{t('rc.live')}</StatusBadge>
          <button type="button" className={SECONDARY_BUTTON} disabled={busy !== null} onClick={() => publish(false, [card.id])}>{t('rc.unpublish')}</button>
        </>
      )}

      {card.tab === 'pending' && (
        <>
          <StatusBadge tone="blue" icon="fa-hourglass-half">{t('rs.pendingBadge')}</StatusBadge>
          <label className="sr-only" htmlFor={`cat-${card.id}`}>{t('rs.category')}</label>
          <select id={`cat-${card.id}`} dir="ltr" className={`${ADMIN_SELECT} w-full sm:w-56`} value={categories[card.id] ?? card.category} onChange={(e) => setCategories((c) => ({ ...c, [card.id]: e.target.value }))} disabled={busy !== null}>
            {[...new Set([card.category, ...BUSINESS_CATEGORIES].filter(Boolean))].map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <button type="button" className={PRIMARY_BUTTON} disabled={busy !== null} onClick={() => review('approve', card.id, categories[card.id] ?? card.category)}>{t('rs.approve')}</button>
          <button type="button" className={SECONDARY_BUTTON} disabled={busy !== null} onClick={() => review('reject', card.id)}>{t('rs.reject')}</button>
        </>
      )}

      {card.tab === 'archive' && (
        confirmDelete === card.id ? (
          <div className="flex w-full flex-col gap-2 rounded-xl border border-adm-danger-line bg-adm-danger-soft p-3 text-sm text-adm-danger">
            <p dir="auto" className="font-medium">{t('rc.deleteConfirm', { name: card.brandName || card.title })}</p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <button type="button" className={SECONDARY_BUTTON} disabled={busy !== null} onClick={() => remove(card.id)}>{t('rc.deleteYes')}</button>
              <button type="button" className={SECONDARY_BUTTON} disabled={busy !== null} onClick={() => setConfirmDelete(null)}>{t('rs.cancel')}</button>
            </div>
          </div>
        ) : (
          <>
            <StatusBadge tone="slate" icon="fa-box-archive">{t('rc.archivedBadge')}</StatusBadge>
            <button type="button" className={PRIMARY_BUTTON} disabled={busy !== null} onClick={() => restore(card.id)}>{t('rc.restore')}</button>
            {card.deletable && <button type="button" className={SECONDARY_BUTTON} disabled={busy !== null} onClick={() => setConfirmDelete(card.id)}>{t('rc.deleteForever')}</button>}
          </>
        )
      )}

      {card.tab === 'hidden' && (
        <>
          {card.superseded ? <StatusBadge tone="slate" icon="fa-clone">{t('rc.supersededBadge')}</StatusBadge>
            : card.rejected ? <StatusBadge tone="amber" icon="fa-ban">{t('rc.rejectedBadge')}</StatusBadge>
            : <StatusBadge tone="amber" icon="fa-pen-ruler">{t('rc.draftBadge')}</StatusBadge>}
          {!card.superseded && <button type="button" className={PRIMARY_BUTTON} disabled={busy !== null} onClick={() => publish(true, [card.id])}>{t('rc.publish')}</button>}
        </>
      )}
    </li>
  )

  const workflow = (c: Card) => workflowOf(c)
  const pendingChanges = changes?.filter((r) => r.status === 'pending') ?? []
  const decisionPending = pendingChanges.filter((r) => isDecisionState(r.state)).length
  const filterCounts = Object.fromEntries(REVIEW_FILTERS.map((f) => [f, f === 'all' ? pendingChanges.length : pendingChanges.filter((r) => filterOfState(r.state) === f).length])) as Record<ReviewFilter, number>
  const reviewRows = pendingChanges.filter((r) => reviewFilter === 'all' || filterOfState(r.state) === reviewFilter)
  const reviewable = reviewRows.filter((r) => !isDecisionState(r.state))
  const historyRows = changes?.filter((r) => r.status !== 'pending') ?? []
  const newCards = cards?.filter((c) => workflow(c).tab === 'new') ?? []
  const dirCards = (f: DirectoryFilter) => cards?.filter((c) => workflow(c).filter === f) ?? []
  const count = (which: PanelTab) => (which === 'review' ? pendingChanges.length : which === 'new' ? newCards.length : DIRECTORY_FILTERS.reduce((n, f) => n + dirCards(f).length, 0))
  const inTab = tab === 'new' ? newCards : tab === 'directory' ? dirCards(dirFilter) : []
  const shown = cards === null ? null : inTab
  const grouped = groupByRaayonitCategory(inTab, locale)
  const activeCategory = keepCategory(category, grouped.groups)
  const pinned = grouped.pinned
  const groups = grouped.groups.filter((g) => (activeCategory === 'all' ? g.cards.length > 0 : g.id === activeCategory))
  const allCollapsed = groups.length > 0 && groups.every((g) => collapsed.has(g.id))
  const drafts = cards?.filter((c) => c.tab === 'hidden' && !c.rejected && !c.superseded).length ?? 0
  const moveTab = (e: React.KeyboardEvent, i: number) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const next = PANEL_TABS[(i + (dir === 'rtl' ? -step : step) + PANEL_TABS.length) % PANEL_TABS.length]!
    setTab(next)
    document.getElementById(`rc-tab-${next}`)?.focus()
  }

  const tabLabel = (id: PanelTab) => t(`rc.wf.${id}` as 'rc.wf.review')

  return (
    <>
    <RaayonitSyncPanel approval={decisionPending + newCards.length} onChanged={() => { void load(); onChanged() }} />
    <section aria-labelledby="raayonit-cards" className="mb-8">
      <h2 id="raayonit-cards" className="text-base font-bold tracking-tight text-adm-text">{t('rc.title')}</h2>
      <p className="mb-4 mt-1 text-sm text-adm-muted">{t('rc.subtitle')}</p>
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <button type="button" className={`${SECONDARY_BUTTON} w-full sm:w-auto`} onClick={() => fileRef.current?.click()} disabled={busy !== null}>
          <i className="fa-solid fa-file-excel text-xs" aria-hidden="true" />
          {busy === 'sheet' ? t('rc.syncing') : t('rc.uploadSheet')}
        </button>
        <button type="button" className={`${SECONDARY_BUTTON} w-full sm:w-auto`} onClick={() => void downloadTemplate()}>
          <i className="fa-solid fa-download text-xs" aria-hidden="true" />
          {t('rc.template')}
        </button>
        <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { void readSheet(e.target.files?.[0]); e.target.value = '' }} />
      </div>
      {message && <Alert tone={message.tone === 'success' ? 'success' : message.tone === 'warning' ? 'warning' : undefined} className="mb-4">{message.text}</Alert>}
      {undo && (
        <div role="status" className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-adm-ok-line bg-adm-ok-soft px-4 py-3 text-sm font-medium text-adm-ok">
          <CheckCheck className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span className="min-w-0 flex-1">{undo.text}</span>
          <button type="button" className={`${SECONDARY_BUTTON} min-h-11`} onClick={() => void undoReview()} disabled={busy !== null}>{t('rc.rv.undo')}</button>
        </div>
      )}

      <div role="tablist" aria-label={t('rc.wf.tabs')} className="-mx-1 mb-3 flex snap-x gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
        {PANEL_TABS.map((id, i) => (
          <button key={id} id={`rc-tab-${id}`} type="button" role="tab" aria-selected={tab === id} aria-controls="rc-panel" tabIndex={tab === id ? 0 : -1}
            onClick={() => { setTab(id); setConfirmDelete(null); setCollapsed(new Set()); setCategory('all') }} onKeyDown={(e) => moveTab(e, i)}
            className={`inline-flex min-h-11 shrink-0 snap-start items-center gap-2 whitespace-nowrap rounded-full border px-4 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-adm-accent ${tab === id ? 'border-adm-accent bg-adm-accent/10 text-adm-text' : 'border-adm-line bg-adm-surface text-adm-text-2'}`}>
            {tabLabel(id)}
            <bdi dir="ltr" className={`inline-flex min-w-6 items-center justify-center rounded-full px-1.5 py-0.5 text-xs leading-4 tabular-nums ${id === 'review' && count(id) > 0 && tab !== id ? 'bg-adm-accent text-white' : 'bg-adm-raised text-adm-muted'}`}>{cards === null || changes === null ? '–' : count(id)}</bdi>
          </button>
        ))}
      </div>

      <p className="mb-3 flex items-start gap-2 text-sm text-adm-muted" data-testid="rc-tab-hint">
        <Info className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        <span className="min-w-0">{t(`rc.wf.hint.${tab}` as 'rc.wf.hint.review')}</span>
      </p>
      <div id="rc-panel" ref={panelRef} role="tabpanel" aria-labelledby={`rc-tab-${tab}`} className="scroll-mt-24 lg:scroll-mt-20">
        {tab === 'review' ? (
          <ReviewList rows={changes === null ? null : reviewRows} counts={filterCounts} filter={reviewFilter} onFilter={setReviewFilter} history={historyRows}
            reviewable={reviewable} busy={busy !== null} onClear={(ids) => void markReviewed(ids)} onDecide={(r, a, also) => void decide(r, a, also)} onReview={(ids, rowId) => void markReviewed(ids, rowId)}
            errors={rowErrors} onDismissError={clearRowError} />
        ) : shown === null ? null : (
          <>
            {tab === 'new' && (
              <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                <button type="button" className={`${PRIMARY_BUTTON} w-full sm:ms-auto sm:w-auto`} onClick={() => publish(true)} disabled={busy !== null || drafts === 0}>
                  <i className="fa-solid fa-rocket text-xs" aria-hidden="true" />
                  {t('rc.publishNew')}{drafts > 0 ? <bdi dir="ltr" className="tabular-nums"> ({drafts})</bdi> : null}
                </button>
              </div>
            )}
            {tab === 'directory' && (
              <div role="group" aria-label={t('rc.dir.filter')} className="mb-3 flex flex-wrap gap-2">
                {DIRECTORY_FILTERS.map((f) => (
                  <button key={f} type="button" aria-pressed={dirFilter === f} onClick={() => { setDirFilter(f); setConfirmDelete(null); setCollapsed(new Set()); setCategory('all') }}
                    className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-3.5 text-[13px] font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-adm-accent ${dirFilter === f ? 'border-adm-accent bg-adm-accent/10 text-adm-text' : 'border-adm-line bg-adm-surface text-adm-muted'}`}>
                    {t(`rc.tab.${f}` as 'rc.tab.active')}
                    <bdi dir="ltr" className="inline-flex min-w-6 items-center justify-center rounded-full px-1.5 py-0.5 text-xs leading-4 tabular-nums bg-adm-raised text-adm-muted">{dirCards(f).length}</bdi>
                  </button>
                ))}
              </div>
            )}
            {shown.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-adm-line px-4 py-6 text-center text-sm text-adm-muted">{t(cards?.length === 0 ? 'rc.empty' : tab === 'new' ? 'rc.empty.pending' : (`rc.empty.${dirFilter}` as 'rc.empty.active'))}</p>
            ) : (
              <>
                <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                  <label className="sr-only" htmlFor="rc-category">{t('rc.categoryFilter')}</label>
                  <select id="rc-category" className={`${ADMIN_SELECT} w-full sm:w-72`} value={activeCategory} onChange={(e) => setCategory(e.target.value)}>
                    <option value="all">{t('rc.showAll')} ({isolateLtr(String(inTab.length))})</option>
                    {grouped.groups.map((g) => <option key={g.id} value={g.id} disabled={g.cards.length === 0}>{g.label} ({isolateLtr(String(g.cards.length))})</option>)}
                  </select>
                  {groups.length > 0 && (
                    <button type="button" className={`${SECONDARY_BUTTON} w-full sm:ms-auto sm:w-auto`} onClick={() => setCollapsed(allCollapsed ? new Set() : new Set(groups.map((g) => g.id)))}>
                      <i className={`fa-solid ${allCollapsed ? 'fa-angles-down' : 'fa-angles-up'} text-xs`} aria-hidden="true" />
                      {t(allCollapsed ? 'rc.expandAll' : 'rc.collapseAll')}
                    </button>
                  )}
                </div>
                {pinned.length > 0 && (
                  <section aria-label={t('rc.pinned')} className="mb-4">
                    <h3 className="mb-1.5 px-1 text-xs font-bold uppercase tracking-wide text-adm-muted">{t('rc.pinned')}</h3>
                    <ul className="divide-y divide-adm-line overflow-hidden rounded-2xl border border-adm-line bg-adm-surface">{pinned.map(renderRow)}</ul>
                  </section>
                )}
                {groups.map((g) => {
                  const open = !collapsed.has(g.id)
                  const panelId = `rc-group-${g.id}`
                  return (
                    <section key={g.id} aria-label={g.label} className="mb-4">
                      <h3 className="sticky top-[72px] z-10 lg:top-16">
                        <button type="button" aria-expanded={open} aria-controls={panelId} onClick={(e) => { const sec = e.currentTarget.closest('section'); setCollapsed((c) => { const n = new Set(c); if (open) n.add(g.id); else n.delete(g.id); return n }); if (!open) scrollRevealIntoView(sec) }}
                          className={`flex min-h-11 w-full items-center gap-3 border border-adm-line bg-adm-surface px-4 text-start text-sm font-bold text-adm-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-adm-accent ${open ? 'rounded-t-2xl' : 'rounded-2xl'}`}>
                          <i className={`fa-solid fa-chevron-down text-[10px] text-adm-muted transition-transform ${open ? '' : dir === 'rtl' ? 'rotate-90' : '-rotate-90'}`} aria-hidden="true" />
                          <span className="min-w-0 flex-1 truncate">{g.label}</span>
                          <bdi dir="ltr" className="shrink-0 tabular-nums font-semibold text-adm-muted">{g.cards.length}</bdi>
                        </button>
                      </h3>
                      {open && <ul id={panelId} className="divide-y divide-adm-line overflow-hidden rounded-b-2xl border border-t-0 border-adm-line bg-adm-surface">{g.cards.map(renderRow)}</ul>}
                    </section>
                  )
                })}
              </>
            )}
          </>
        )}
      </div>
    </section>
    </>
  )
}

// Needs your review: the changes the sync recorded and nobody has settled. A sticky filter bar with counts, one badge and its action(s) per business,
// "Clear all" for what the sync already applied (with an undo), and what was already reviewed folded away below.
function ReviewList({ rows, counts, filter, onFilter, history, reviewable, busy, onClear, onDecide, onReview, errors, onDismissError }: {
  rows: ChangedRow[] | null; counts: Record<ReviewFilter, number>; filter: ReviewFilter; onFilter: (f: ReviewFilter) => void; history: ChangedRow[]
  reviewable: ChangedRow[]; busy: boolean; onClear: (ids: string[]) => void; onDecide: (r: ChangedRow, a: 'approve' | 'dismiss', also: string[]) => void; onReview: (ids: string[], rowId?: string) => void
  errors: Record<string, RowError>; onDismissError: (id: string) => void
}) {
  const { t, locale } = useAdminT()
  if (rows === null) return null
  const actions = { busy, onReview, onDecide, onDismissError }
  return (
    <div>
      <div className="sticky top-[72px] z-10 -mx-1 mb-3 flex flex-col gap-2 bg-adm-canvas px-1 py-2 sm:flex-row sm:items-center lg:top-16">
        <div role="group" aria-label={t('rc.rv.filter')} className="flex min-w-0 flex-1 gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none]">
          {REVIEW_FILTERS.map((f) => (
            <button key={f} type="button" aria-pressed={filter === f} onClick={() => onFilter(f)}
              className={`inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-3.5 text-[13px] font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-adm-accent ${filter === f ? 'border-adm-accent bg-adm-accent/10 text-adm-text' : 'border-adm-line bg-adm-surface text-adm-muted'}`}>
              {t(`rc.rv.f.${f}` as 'rc.rv.f.all')}
              <bdi dir="ltr" className="inline-flex min-w-6 items-center justify-center rounded-full px-1.5 py-0.5 text-xs leading-4 tabular-nums bg-adm-raised text-adm-muted">{counts[f]}</bdi>
            </button>
          ))}
        </div>
        <button type="button" className={`${PRIMARY_BUTTON} w-full shrink-0 sm:w-auto`} disabled={busy || reviewable.length === 0} onClick={() => onClear(reviewable.map((r) => r.id))}>
          <CheckCheck className="size-4" strokeWidth={1.75} aria-hidden="true" />
          {t('rc.rv.clearAll')}{reviewable.length > 0 ? <bdi dir="ltr" className="tabular-nums"> ({reviewable.length})</bdi> : null}
        </button>
      </div>
      {rows.length === 0 ? (
        <p className="flex items-center justify-center gap-2 rounded-2xl border border-dashed border-adm-line px-4 py-6 text-center text-sm text-adm-muted"><Check className="size-4" strokeWidth={1.75} aria-hidden="true" />{t('rc.rv.empty')}</p>
      ) : (
        <ul className="divide-y divide-adm-line overflow-hidden rounded-2xl border border-adm-line bg-adm-surface">
          {rows.map((r) => <ChangedCard key={r.id} row={r} t={t} locale={locale} actions={actions} error={errors[r.id]} />)}
        </ul>
      )}
      {history.length > 0 && (
        <details className="mt-4 scroll-mb-6 rounded-2xl border border-adm-line bg-adm-surface" onToggle={(e) => { if (e.currentTarget.open) scrollRevealIntoView(e.currentTarget) }}>
          <summary className="flex min-h-11 cursor-pointer items-center gap-1.5 px-4 text-sm font-semibold text-adm-text-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-adm-accent">{t('rc.rv.history')}<bdi dir="ltr" className="tabular-nums text-adm-muted">{history.length}</bdi></summary>
          <ul className="divide-y divide-adm-line border-t border-adm-line">
            {history.map((r) => <ChangedCard key={r.id} row={r} t={t} locale={locale} />)}
          </ul>
        </details>
      )}
    </div>
  )
}
