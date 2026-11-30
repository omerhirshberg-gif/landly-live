'use client'

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronLeft, ChevronRight, LayoutGrid, SlidersHorizontal, X } from 'lucide-react'
import { useLang } from '@/lib/i18n/useLang'
import { useBodyScrollLock } from '@/lib/useBodyScrollLock'
import { useSheetDrag } from '@/lib/useSheetDrag'
import { useIsSheet } from '@/lib/useIsSheet'
import type { RaayonitCategoryId } from '@/lib/offers/raayonitCategories'
import { REDEMPTION_MODE_FILTERS, REDEMPTION_MODE_LABEL_KEYS, type RedemptionModeFilter } from '@/lib/offers/raayonitRegions'

export interface RaayonitFilterValues {
  category: RaayonitCategoryId | 'all'
  /** Redemption mode: everything, redeemed in the branches, or online. */
  mode: RedemptionModeFilter
}
export const NO_RAAYONIT_FILTERS: RaayonitFilterValues = { category: 'all', mode: 'all' }
export const raayonitFilterCount = (v: RaayonitFilterValues): number => Number(v.category !== 'all') + Number(v.mode !== 'all')

// The Raayonit hub's "Filter" button beside the search field (native: landly-mobile/src/components/RaayonitFilterSheet.tsx): a count badge
// when filters are on, and one panel with two groups, Category and Region, as selectable tiles. From 768px it is a popover under the
// button's end edge; on phones the same panel rises as a bottom sheet. The picks are a draft until "Apply"; "Reset" clears the draft.

const POPOVER_WIDTH = 400
const EDGE = 12
interface PopoverBox { top?: number; bottom?: number; left: number; width: number; maxHeight: number; origin: string }

/** Where the desktop popover sits: under the button when there is room, over it when there is more room above, never past the window's edge, its height clamped to the room it has. */
function placePopover(trigger: HTMLElement): PopoverBox {
  const r = trigger.getBoundingClientRect()
  const vw = document.documentElement.clientWidth
  const vh = window.innerHeight
  const rtl = getComputedStyle(trigger).direction === 'rtl'
  const width = Math.min(POPOVER_WIDTH, vw - EDGE * 2)
  const left = Math.max(EDGE, Math.min(rtl ? r.left : r.right - width, vw - width - EDGE))
  const below = vh - r.bottom - 8 - EDGE
  const above = r.top - 8 - EDGE
  const down = below >= Math.min(420, above) || below >= above
  return down
    ? { top: r.bottom + 8, left, width, maxHeight: Math.max(below, 200), origin: rtl ? 'top left' : 'top right' }
    : { bottom: vh - r.top + 8, left, width, maxHeight: Math.max(above, 200), origin: rtl ? 'bottom left' : 'bottom right' }
}

export default function RaayonitFilterMenu({
  values,
  onApply,
  categories,
}: {
  values: RaayonitFilterValues
  onApply: (next: RaayonitFilterValues) => void
  categories: { id: RaayonitCategoryId; label: string }[]
}) {
  const { t } = useLang()
  const label = t('raayonit_filter_btn')
  const Icon = SlidersHorizontal
  const isSheet = useIsSheet()
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<RaayonitFilterValues>(values)
  // Progressive disclosure: the main view is Redemption mode plus one Categories row; the row drills into the full list.
  const [view, setView] = useState<'main' | 'categories'>('main')
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState<PopoverBox | null>(null)
  const panelId = useId()
  const titleId = useId()
  const count = Number(values.category !== 'all') + Number(values.mode !== 'all')

  const close = useCallback((returnFocus = true) => {
    setOpen(false)
    if (returnFocus) triggerRef.current?.focus()
  }, [])
  const openMenu = () => { setDraft(values); setView('main'); setOpen(true) }

  useEffect(() => {
    if (!open) return
    panelRef.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus()
  }, [open, isSheet, box !== null, view])

  useEffect(() => {
    if (!open || isSheet) return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (!panelRef.current?.contains(target) && !triggerRef.current?.contains(target)) close(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [open, isSheet, close])

  // The popover follows its button and re-clamps to the window while the page scrolls or resizes.
  useLayoutEffect(() => {
    if (!open || isSheet || !triggerRef.current) { setBox(null); return }
    const trigger = triggerRef.current
    const update = () => setBox(placePopover(trigger))
    update()
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => { window.removeEventListener('resize', update); window.removeEventListener('scroll', update, true) }
  }, [open, isSheet])

  useBodyScrollLock(open && isSheet)
  useSheetDrag(panelRef, open && isSheet, close)

  const categoryLabel = draft.category === 'all' ? t('raayonit_filter_all') : categories.find((c) => c.id === draft.category)?.label ?? t('raayonit_filter_all')
  const body = (
    <>
      <div className={isSheet ? 'max-h-[min(68dvh,560px)] overflow-y-auto pe-1' : 'min-h-0 flex-1 overflow-y-auto overscroll-contain pe-1'}>
        {view === 'main' ? (
          <>
            <div role="radiogroup" aria-label={t('raayonit_redemption_mode')} className="py-2">
              <div className="mb-2 text-sm font-bold text-ink">{t('raayonit_redemption_mode')}</div>
              <div className="flex gap-1 rounded-[14px] bg-slate-100 p-1">
                {REDEMPTION_MODE_FILTERS.map((m) => {
                  const on = draft.mode === m
                  return (
                    <button key={m} type="button" role="radio" aria-checked={on} onClick={() => setDraft((d) => ({ ...d, mode: m }))}
                      className={`min-h-11 min-w-0 flex-1 truncate rounded-[10px] px-2 text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${on ? 'bg-white font-bold text-brand shadow-sm' : 'font-semibold text-slate-600 [@media(hover:hover)]:hover:text-ink'}`}>
                      {t(REDEMPTION_MODE_LABEL_KEYS[m])}
                    </button>
                  )
                })}
              </div>
            </div>
            <button type="button" onClick={() => setView('categories')} aria-label={`${t('raayonit_categories')}: ${categoryLabel}`}
              className="mt-2 mb-1 flex min-h-12 w-full items-center gap-2.5 rounded-[14px] border border-slate-200 bg-white px-3.5 text-start transition-colors [@media(hover:hover)]:hover:border-slate-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
              <LayoutGrid aria-hidden="true" className="h-[18px] w-[18px] shrink-0 text-slate-500" strokeWidth={1.75} />
              <span className="min-w-0 flex-1 text-[15px] font-semibold text-ink">{t('raayonit_categories')}</span>
              <bdi dir="auto" className={`min-w-0 max-w-[50%] truncate text-sm ${draft.category === 'all' ? 'text-slate-500' : 'font-bold text-brand'}`}>{categoryLabel}</bdi>
              <ChevronRight aria-hidden="true" className="h-[18px] w-[18px] shrink-0 text-slate-500 rtl:-scale-x-100" strokeWidth={2} />
            </button>
          </>
        ) : (
          <div role="radiogroup" aria-label={t('raayonit_categories')}>
            <button type="button" onClick={() => setView('main')} className="-ms-1 flex min-h-12 items-center gap-1.5 rounded-xl pe-3 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand [@media(hover:hover)]:hover:bg-slate-50">
              <ChevronLeft aria-hidden="true" className="h-5 w-5 shrink-0 text-ink rtl:-scale-x-100" strokeWidth={2} />
              <span className="text-[17px] font-bold text-ink">{t('raayonit_categories')}</span>
            </button>
            {[{ id: 'all' as const, label: t('raayonit_filter_all') }, ...categories].map((c) => {
              const on = draft.category === c.id
              return (
                <button key={c.id} type="button" role="radio" aria-checked={on} onClick={() => { setDraft((d) => ({ ...d, category: c.id })); setView('main') }}
                  className={`flex min-h-[52px] w-full items-center justify-between gap-3 rounded-xl px-2 text-start text-base transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand [@media(hover:hover)]:hover:bg-slate-50 ${on ? 'font-bold text-brand' : 'font-medium text-ink'}`}>
                  <bdi dir="auto" className="min-w-0 flex-1 leading-snug">{c.label}</bdi>
                  {on && <Check aria-hidden="true" className="h-5 w-5 shrink-0" strokeWidth={2.4} />}
                </button>
              )
            })}
          </div>
        )}
      </div>
      <div className="mt-2 flex shrink-0 items-center justify-between gap-3 border-t border-slate-100 pt-3">
        <button type="button" onClick={() => setDraft((d) => ({ ...d, category: 'all', mode: 'all' }))} className="min-h-11 rounded-xl px-3 text-sm font-semibold text-slate-600 underline [@media(hover:hover)]:hover:bg-slate-100">
          {t('raayonit_filter_reset')}
        </button>
        <button type="button" onClick={() => { onApply(draft); close(false) }} className="min-h-11 flex-1 rounded-full bg-ink px-6 text-sm font-bold text-white transition-opacity [@media(hover:hover)]:hover:opacity-90 sm:flex-none">
          {t('raayonit_filter_apply')}
        </button>
      </div>
    </>
  )
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') { event.preventDefault(); close() }
  }

  return (
    <div className="relative flex-shrink-0">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={`${label}${count > 0 ? ` (${count})` : ''}`}
        onClick={() => (open ? close() : openMenu())}
        className={`inline-flex h-11 items-center gap-1.5 rounded-[14px] border bg-white px-3.5 text-sm font-semibold transition-colors [-webkit-tap-highlight-color:transparent] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${count > 0 ? 'border-brand text-brand' : 'border-slate-200 text-ink [@media(hover:hover)]:hover:bg-slate-50'}`}
      >
        <Icon aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
        <span>{label}</span>
        {count > 0 && <span aria-hidden="true" className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-brand px-1 text-[11px] font-bold leading-none text-white"><bdi dir="ltr">{count}</bdi></span>}
      </button>

      {open && !isSheet && box && createPortal(
        <div ref={panelRef} id={panelId} role="dialog" aria-labelledby={titleId} onKeyDown={onKeyDown}
          style={{ position: 'fixed', top: box.top, bottom: box.bottom, left: box.left, width: box.width, maxHeight: box.maxHeight, transformOrigin: box.origin }}
          className="perks-pop z-[70] flex flex-col rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_12px_36px_rgba(15,23,42,.14)]">
          <h2 id={titleId} className="sr-only">{label}</h2>
          {body}
        </div>,
        document.body
      )}

      {open && isSheet && createPortal(
        <div className="fixed inset-0 z-[70]">
          <div aria-hidden="true" onClick={() => close()} className="perks-scrim absolute inset-0 bg-ink/30" />
          <div ref={panelRef} id={panelId} role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onKeyDown}
            className="perks-sheet absolute inset-x-0 bottom-0 max-h-[88dvh] overflow-y-auto rounded-t-3xl bg-white px-4 pt-2 pb-[max(16px,env(safe-area-inset-bottom))]">
            <div aria-hidden="true" className="mx-auto mb-2 h-1 w-9 rounded-full bg-slate-300" />
            <div className="flex items-center justify-between pb-1">
              <h2 id={titleId} className="text-base font-bold text-ink">{label}</h2>
              <button type="button" onClick={() => close()} aria-label={t('avatar_cancel')} className="flex h-11 w-11 items-center justify-center rounded-full text-slate-500 [@media(hover:hover)]:hover:bg-slate-100">
                <X aria-hidden="true" className="h-5 w-5" strokeWidth={2} />
              </button>
            </div>
            {body}
          </div>
        </div>,
        document.body
      )}
    </div>
  )
}
