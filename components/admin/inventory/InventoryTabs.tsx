'use client'

import { useEffect, useRef } from 'react'
import { useAdminT, type AdminKey } from '@/lib/admin/translations'

export const INVENTORY_TABS = ['stock', 'review', 'businesses', 'sync'] as const
export type InventoryTab = (typeof INVENTORY_TABS)[number]
export const parseInventoryTab = (value: string | null): InventoryTab => INVENTORY_TABS.find((t) => t === value) ?? 'stock'

/** The page's four tabs: an underlined row that scrolls sideways on a phone. Arrow keys follow the reading direction; Home and End jump. */
export default function InventoryTabs({ tab, counts, onSelect }: { tab: InventoryTab; counts: Partial<Record<InventoryTab, number>>; onSelect: (tab: InventoryTab) => void }) {
  const { t, dir } = useAdminT()
  const rowRef = useRef<HTMLDivElement>(null)
  // The open tab is always on screen: only the row scrolls, never the page.
  useEffect(() => {
    const row = rowRef.current
    const el = document.getElementById(`inv-tab-${tab}`)
    if (!row || !el) return
    const a = row.getBoundingClientRect(), b = el.getBoundingClientRect()
    if (b.left < a.left) row.scrollBy({ left: b.left - a.left - 16 })
    else if (b.right > a.right) row.scrollBy({ left: b.right - a.right + 16 })
  }, [tab, counts.review, counts.businesses])
  const move = (e: React.KeyboardEvent, i: number) => {
    const forward = dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight'
    const back = dir === 'rtl' ? 'ArrowRight' : 'ArrowLeft'
    const n = INVENTORY_TABS.length
    const to = e.key === forward ? (i + 1) % n : e.key === back ? (i - 1 + n) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1
    if (to < 0) return
    e.preventDefault()
    const next = INVENTORY_TABS[to]!
    onSelect(next)
    document.getElementById(`inv-tab-${next}`)?.focus({ preventScroll: true })
  }
  return (
    <div className="mb-6 border-b border-adm-line">
      <div ref={rowRef} role="tablist" aria-label={t('inv.tabs')} className="-mb-px flex justify-between overflow-x-auto sm:justify-start [scrollbar-width:none]">
        {INVENTORY_TABS.map((id, i) => {
          const count = counts[id]
          const urgent = id === 'review' && !!count
          return (
            <button key={id} id={`inv-tab-${id}`} type="button" role="tab" aria-selected={tab === id} aria-controls="inv-panel" tabIndex={tab === id ? 0 : -1} onClick={() => onSelect(id)} onKeyDown={(e) => move(e, i)}
              className={`flex min-h-12 shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-1.5 text-[13px] font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-adm-accent sm:gap-2 sm:px-4 sm:text-[15px] ${tab === id ? 'border-adm-accent text-adm-text' : 'border-transparent text-adm-muted hover:text-adm-text'}`}>
              {t(`inv.tab.${id}` as AdminKey)}
              {count !== undefined && <bdi dir="ltr" className={`text-[13px] tabular-nums ${urgent ? 'rounded-md bg-adm-accent px-1.5 text-adm-on-accent' : 'hidden font-medium text-adm-muted sm:inline'}`}>{count}</bdi>}
            </button>
          )
        })}
      </div>
    </div>
  )
}
