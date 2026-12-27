'use client'

import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Search } from 'lucide-react'
import { useAdminT } from '@/lib/admin/translations'
import { scrollRevealIntoView } from '@/lib/admin/scrollReveal'
import { isolateLtr } from '@/lib/home/superShowcase'
import { groupByRaayonitCategory, keepCategory } from '@/lib/inventory/raayonitCardGroups'
import { DIRECTORY_FILTERS, type DirectoryFilter } from '@/lib/inventory/raayonitCardTabs'
import RowActionsMenu, { type RowAction } from '@/components/admin/RowActionsMenu'
import StatusBadge from '@/components/admin/StatusBadge'
import { CardSkeletons } from '@/components/admin/Card'
import { ADMIN_INPUT, ADMIN_SELECT, DANGER_BUTTON, SECONDARY_BUTTON } from '@/components/admin/formStyles'
import CardInfo from '@/components/admin/inventory/CardInfo'
import type { Card, RaayonitCards } from '@/components/admin/inventory/useRaayonitCards'

// Every Raayonit business: one toolbar (search, category, status, collapse) over a list grouped by Raayonit's own categories. A row shows
// the business; what can be done to it sits in its one ⋯ menu, and a permanent delete still asks on the row first.
export default function BusinessesTab({ store }: { store: RaayonitCards }) {
  const { t, dir, locale } = useAdminT()
  const { cards, busy, directory } = store
  const [status, setStatus] = useState<DirectoryFilter>('active')
  const [category, setCategory] = useState('all')
  const [query, setQuery] = useState('')
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const firstPaint = useRef(true)
  // A filter changed what is shown below: bring it into view (not on the first paint).
  useEffect(() => {
    if (firstPaint.current) { firstPaint.current = false; return }
    scrollRevealIntoView(listRef.current, 'top')
  }, [status, category])

  if (cards === null) return <div className="space-y-4"><CardSkeletons count={3} /></div>

  const inStatus = directory[status]
  const grouped = groupByRaayonitCategory(inStatus, locale)
  const activeCategory = keepCategory(category, grouped.groups)
  const q = query.trim().toLowerCase()
  const matches = (c: Card) => !q || c.title.toLowerCase().includes(q) || c.brandName.toLowerCase().includes(q)
  const pinned = activeCategory === 'all' ? grouped.pinned.filter(matches) : []
  const groups = grouped.groups.filter((g) => activeCategory === 'all' || g.id === activeCategory).map((g) => ({ ...g, cards: g.cards.filter(matches) })).filter((g) => g.cards.length > 0)
  const allCollapsed = groups.length > 0 && groups.every((g) => collapsed.has(g.id))
  const found = pinned.length + groups.reduce((n, g) => n + g.cards.length, 0)

  const actionsOf = (card: Card): RowAction[] => {
    if (card.tab === 'active') return [{ label: t('inv.biz.remove'), icon: 'fa-box-archive', onSelect: () => void store.publish(false, [card.id]) }]
    if (card.tab === 'archive') return [
      { label: t('rc.restore'), icon: 'fa-rotate-left', onSelect: () => void store.restore(card.id) },
      ...(card.deletable ? [{ label: t('inv.biz.delete'), icon: 'fa-trash', danger: true, onSelect: () => setConfirmDelete(card.id) }] : []),
    ]
    return card.superseded ? [] : [{ label: t('inv.biz.publish'), icon: 'fa-arrow-up-from-bracket', onSelect: () => void store.publish(true, [card.id]) }]
  }

  const renderRow = (card: Card) => {
    const actions = actionsOf(card)
    return (
      <li key={card.id} className="px-4 py-2" data-testid="business-row">
        <div className="flex min-h-11 items-center gap-3">
          <CardInfo card={card} />
          {card.tab === 'hidden' && <StatusBadge tone="slate">{t(card.superseded ? 'rc.supersededBadge' : card.rejected ? 'rc.rejectedBadge' : 'rc.draftBadge')}</StatusBadge>}
          {actions.length > 0 && <fieldset disabled={busy !== null} className="shrink-0 disabled:opacity-50"><RowActionsMenu label={`${t('inv.biz.actions')}: ${card.brandName || card.title}`} actions={actions} /></fieldset>}
        </div>
        {confirmDelete === card.id && (
          <div role="alert" className="mb-2 mt-2 flex flex-col gap-3 rounded-xl border border-adm-danger-line bg-adm-danger-soft p-3 text-sm text-adm-danger">
            <p className="font-medium">{t('rc.deleteConfirm', { name: `\u2068${card.brandName || card.title}\u2069` })}</p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <button type="button" className={DANGER_BUTTON} disabled={busy !== null} onClick={() => { setConfirmDelete(null); void store.remove(card.id) }}>{t('rc.deleteYes')}</button>
              <button type="button" className={SECONDARY_BUTTON} disabled={busy !== null} onClick={() => setConfirmDelete(null)}>{t('rs.cancel')}</button>
            </div>
          </div>
        )}
      </li>
    )
  }

  return (
    <div>
      <div className="mb-4 grid gap-3 lg:grid-cols-[minmax(0,1fr)_16rem_auto_auto] lg:items-center" data-testid="business-toolbar">
        <div className="relative">
          <Search className="pointer-events-none absolute start-3.5 top-1/2 size-4 -translate-y-1/2 text-adm-muted" strokeWidth={1.75} aria-hidden="true" />
          <input type="search" dir="auto" className={`${ADMIN_INPUT} ps-10`} aria-label={t('inv.biz.search')} placeholder={t('inv.biz.search')} value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <div>
          <label className="sr-only" htmlFor="rc-category">{t('rc.categoryFilter')}</label>
          <select id="rc-category" className={ADMIN_SELECT} value={activeCategory} onChange={(e) => { setCategory(e.target.value); setConfirmDelete(null) }}>
            <option value="all">{t('inv.biz.allCategories')} ({isolateLtr(String(inStatus.length))})</option>
            {grouped.groups.map((g) => <option key={g.id} value={g.id} disabled={g.cards.length === 0}>{g.label} ({isolateLtr(String(g.cards.length))})</option>)}
          </select>
        </div>
        <div role="group" aria-label={t('rc.dir.filter')} className="grid grid-cols-3 gap-1 rounded-xl border border-adm-line bg-adm-sunken p-1">
          {DIRECTORY_FILTERS.map((f) => (
            <button key={f} type="button" aria-pressed={status === f} onClick={() => { setStatus(f); setConfirmDelete(null); setCollapsed(new Set()); setCategory('all') }}
              className={`flex min-h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-adm-accent ${status === f ? 'bg-adm-surface text-adm-text shadow-sm' : 'text-adm-muted hover:text-adm-text'}`}>
              {t(`inv.biz.${f}`)}
              <bdi dir="ltr" className="font-medium tabular-nums text-adm-muted">{directory[f].length}</bdi>
            </button>
          ))}
        </div>
        <button type="button" className={SECONDARY_BUTTON} disabled={groups.length === 0 || q !== ''} onClick={() => setCollapsed(allCollapsed ? new Set() : new Set(groups.map((g) => g.id)))}>
          {t(allCollapsed ? 'rc.expandAll' : 'rc.collapseAll')}
        </button>
      </div>

      <div ref={listRef} className="scroll-mt-24 lg:scroll-mt-20">
        {found === 0 ? (
          <p className="rounded-2xl border border-dashed border-adm-line px-4 py-8 text-center text-sm text-adm-muted">{t(q ? 'inv.biz.noMatch' : cards.length === 0 ? 'rc.empty' : `rc.empty.${status}`)}</p>
        ) : (
          <>
            {pinned.length > 0 && <ul className="mb-4 divide-y divide-adm-line overflow-hidden rounded-2xl border border-adm-line bg-adm-surface" aria-label={t('rc.pinned')}>{pinned.map(renderRow)}</ul>}
            {groups.map((g) => {
              // A search always shows what it found, whatever was collapsed before it.
              const open = q !== '' || !collapsed.has(g.id)
              const panelId = `rc-group-${g.id}`
              return (
                <section key={g.id} aria-label={g.label} className="mb-3">
                  <h3 className="sticky top-[72px] z-10 lg:top-16">
                    <button type="button" aria-expanded={open} aria-controls={panelId} onClick={(e) => { const sec = e.currentTarget.closest('section'); setCollapsed((c) => { const n = new Set(c); if (open) n.add(g.id); else n.delete(g.id); return n }); if (!open) scrollRevealIntoView(sec) }}
                      className={`flex min-h-11 w-full items-center gap-3 border border-adm-line bg-adm-surface px-4 text-start text-sm font-bold text-adm-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-adm-accent ${open ? 'rounded-t-2xl' : 'rounded-2xl'}`}>
                      <ChevronDown className={`size-4 shrink-0 text-adm-muted transition-transform motion-reduce:transition-none ${open ? '' : dir === 'rtl' ? 'rotate-90' : '-rotate-90'}`} strokeWidth={1.75} aria-hidden="true" />
                      <span className="min-w-0 flex-1">{g.label}</span>
                      <bdi dir="ltr" className="shrink-0 font-semibold tabular-nums text-adm-muted">{g.cards.length}</bdi>
                    </button>
                  </h3>
                  {open && <ul id={panelId} className="divide-y divide-adm-line overflow-hidden rounded-b-2xl border border-t-0 border-adm-line bg-adm-surface">{g.cards.map(renderRow)}</ul>}
                </section>
              )
            })}
          </>
        )}
      </div>
    </div>
  )
}
