'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { adminFetch } from '@/lib/admin/adminSession'
import { announceRaayonitReview } from '@/lib/admin/raayonitReviewCount'
import { useAdminT } from '@/lib/admin/translations'
import { workflowOf, type CardTab, type DirectoryFilter } from '@/lib/inventory/raayonitCardTabs'
import { brandsSheetTemplate } from '@/lib/inventory/raayonitCatalog'
import { isDecisionState, linkedFailures, rowErrorKey, type ChangedRow } from '@/lib/inventory/raayonitChangedList'
import { isSheetFile, MAX_SHEET_BYTES, readCodeSheetFile } from '@/lib/inventory/readCodeSheetFile'
import type { RowError } from '@/components/admin/inventory/changeLines'

export interface Card {
  id: string; title: string; brandName: string; perkScope: 'multi_chain' | 'single_business'; published: boolean; pending: boolean; tab: CardTab
  archivedAt: string | null; rejected: boolean; superseded: boolean; deletable: boolean; category: string; raayonitCategories: string[]; chainsCount: number; originalPrice: number; offerPrice: number
}

export type PanelMessage = { tone: 'success' | 'error' | 'warning'; text: string }

// The Raayonit cards and the changes the sync recorded, with every action on them. One copy for the whole page: Pending review decides,
// Businesses manages, and the header counts, all from the same lists.
export function useRaayonitCards(onChanged: () => void) {
  const { t, tn, locale } = useAdminT()
  const [cards, setCards] = useState<Card[] | null>(null)
  const [changes, setChanges] = useState<ChangedRow[] | null>(null)
  const [busy, setBusy] = useState<'sheet' | 'publish' | null>(null)
  const [message, setMessage] = useState<PanelMessage | null>(null)
  // A failed action on one change shows inside that change's row, under the button that was clicked (not in the banner at the top).
  const [rowErrors, setRowErrors] = useState<Record<string, RowError>>({})
  const clearRowError = (id: string) => setRowErrors((all) => { const next = { ...all }; delete next[id]; return next })

  const load = useCallback(async () => {
    try {
      const res = await adminFetch('/api/admin/raayonit/offers')
      if (!res.ok) throw new Error()
      setCards((await res.json()).offers ?? [])
      const log = await adminFetch('/api/admin/raayonit/offers?view=changes')
      // A list that failed to load must never read as "nothing to review".
      if (!log.ok) throw new Error()
      setChanges((await log.json()).changes ?? [])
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

  // The result of an admin action: success, or a non-blocking warning when the other environment did not receive it (it is queued and retried).
  const done = (text: string, data: { mirror?: { ok?: boolean } }) => (data.mirror?.ok === false ? { tone: 'warning' as const, text: `${text} ${t('rs.mirror.warn')}` } : { tone: 'success' as const, text })
  const act = async (body: Record<string, unknown>, success: (data: Record<string, number>) => string) => {
    setBusy('publish')
    setMessage(null)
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

  // Approve or keep a change that needs a decision (a new business, a closure, removed branches), for the business and, when ticked, its linked ones.
  const decide = async (row: ChangedRow, action: 'approve' | 'dismiss', alsoIds: string[]) => {
    setBusy('publish')
    setMessage(null)
    clearRowError(row.id)
    let status: number | null = null
    try {
      const res = await adminFetch('/api/admin/inventory/changes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, id: row.id, alsoIds }) })
      status = res.status
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error)
      // The row leaves the table the moment the server confirms, before the list reloads.
      const gone = new Set<string>([row.id, ...(Array.isArray(data.ids) ? (data.ids as string[]) : [])])
      setChanges((all) => all?.map((c) => (gone.has(c.id) ? { ...c, status: action === 'approve' ? 'approved' as const : 'dismissed' as const, state: 'reviewed' as const } : c)) ?? all)
      const name = locale === 'he' || !row.nameEn ? row.nameHe : row.nameEn
      const result = done(data.applied === 'card_missing' ? t('rc.rv.cardMissing') : t(action === 'approve' ? 'rc.tbl.approved' : 'rc.tbl.ignored', { name }), data)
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

  // A business not on the site yet (staged by the sync, or a draft): Approve publishes it, Ignore keeps it off the site. Same pair as the review table.
  const review = async (action: 'approve' | 'reject', card: Card) => {
    setBusy('publish')
    setMessage(null)
    try {
      const res = await adminFetch('/api/admin/raayonit/review', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ids: [card.id] }) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error)
      setMessage(done(t(action === 'approve' ? 'rc.tbl.approved' : 'rc.tbl.ignored', { name: card.brandName || card.title }), data))
      await load()
      onChanged()
    } catch (err) {
      setMessage({ tone: 'error', text: (err as Error).message || t('rs.reviewFailed') })
    } finally {
      setBusy(null)
    }
  }

  // The table: what needs a decision. The log: routine updates (phones, kosher flags, new branches, redemption method), pending or already applied.
  const lists = useMemo(() => {
    const isRoutine = (r: ChangedRow) => r.kind === 'updated' || r.kind === 'method_changed'
    const directory: Record<DirectoryFilter, Card[]> = { active: [], archive: [], hidden: [] }
    // Cards staged or drafted before Approve published in one step: they wait in Pending review until approved or ignored.
    const newCards: Card[] = []
    for (const c of cards ?? []) { const w = workflowOf(c); if (w.filter) directory[w.filter].push(c); else newCards.push(c) }
    return {
      directory, newCards,
      reviewRows: changes?.filter((r) => r.status === 'pending' && isDecisionState(r.state)) ?? [],
      autoLog: changes?.filter(isRoutine) ?? [],
      historyRows: changes?.filter((r) => r.status !== 'pending' && !isRoutine(r)) ?? [],
    }
  }, [cards, changes])

  return {
    cards, changes, busy, message, setMessage, rowErrors, clearRowError, load, readSheet, downloadTemplate, publish, restore, remove, decide, review,
    ...lists, pendingCount: lists.reviewRows.length + lists.newCards.length,
  }
}
export type RaayonitCards = ReturnType<typeof useRaayonitCards>
