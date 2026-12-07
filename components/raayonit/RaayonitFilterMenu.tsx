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
import { KASHRUT_FILTERS, kashrutOffered, type KashrutFilter } from '@/lib/offers/kosher'
import { toggleRaayonitCategory } from '@/lib/offers/discoverTab'

export interface RaayonitFilterValues {
  /** The picked categories: a venue in any of them is listed (OR); [] is every category. */
  categories: RaayonitCategoryId[]
  /** Redemption mode: everything, redeemed in the branches, or online. */
  mode: RedemptionModeFilter
  /** Kashrut: everything, any kosher branch (mehadrin and partial chains included), or any mehadrin branch. */
  kashrut: KashrutFilter
}
export const NO_RAAYONIT_FILTERS: RaayonitFilterValues = { categories: [], mode: 'all', kashrut: 'all' }
/** The Filter button's badge: each picked category counts, then Redemption mode and Kashrut. */
export const raayonitFilterCount = (v: RaayonitFilterValues): number => v.categories.length + Number(v.mode !== 'all') + Number(v.kashrut !== 'all')
/** The ids Kashrut is decided for: the picked categories, or the whole directory. */
export const kashrutSubjects = (categories: readonly RaayonitCategoryId[]): (RaayonitCategoryId | 'all')[] => (categories.length > 0 ? [...categories] : ['all'])
/** Each kashrut option's label; "Kosher" carries a second line saying it includes mehadrin (native: RaayonitFilterSheet.tsx). */
export const KASHRUT_FILTER_LABEL_KEYS = { all: 'filter_kashrut_all', kosher: 'branch_kosher', mehadrin: 'branch_kosher_mehadrin' } as const

// The Raayonit hub's "Filter" button beside the search field (native: landly-mobile/src/components/RaayonitFilterSheet.tsx): a count badge
// when filters are on (each picked category counts), and one panel: Redemption mode, Kashrut and a Categories row that drills into the
// multi-select list (a back header with Done, divided rows with checkboxes; "Show all" clears the picks). The panel keeps one height in both
// views, its header and footer fixed and only the middle scrolling. From 768px it is a popover under the button's end edge; on phones the
// same panel rises as a bottom sheet. The picks are a draft until "Apply"; "Reset" clears the draft.

const POPOVER_WIDTH = 400
/** One height for the main view and the category list, so drilling in never moves the footer (clamped to the room under or over the button). */
const POPOVER_HEIGHT = 520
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
  kashrutScopes,
}: {
  values: RaayonitFilterValues
  onApply: (next: RaayonitFilterValues) => void
  categories: { id: RaayonitCategoryId; label: string }[]
  /** The categories (and 'all') that have a kosher venue: Kashrut shows only for them. Omitted, it always shows. */
  kashrutScopes?: ReadonlySet<RaayonitCategoryId | 'all'>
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
  const count = raayonitFilterCount(values)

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

  // Kashrut only where a drafted category has a kosher venue (food, not hotels or spas); while it is hidden, Apply sends "All".
  const kashrutShown = !kashrutScopes || kashrutOffered(kashrutScopes, kashrutSubjects(draft.categories))
  const picked = draft.categories.map((id) => categories.find((c) => c.id === id)?.label).filter((l): l is string => !!l)
  const categoryLabel = picked.length === 0 ? t('raayonit_filter_all') : picked.length === 1 ? picked[0] : `${picked[0]} +${picked.length - 1}`
  const body = (
    <>
      {view === 'categories' && (
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-100 pb-1">
          <button type="button" onClick={() => setView('main')} className="-ms-1 flex min-h-12 items-center gap-1.5 rounded-xl pe-3 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand [@media(hover:hover)]:hover:bg-slate-50">
            <ChevronLeft aria-hidden="true" className="h-5 w-5 shrink-0 text-ink rtl:-scale-x-100" strokeWidth={2} />
            <span className="text-[17px] font-bold text-ink">{t('raayonit_categories')}</span>
          </button>
          <button type="button" onClick={() => setView('main')} className="min-h-11 rounded-xl px-2 text-[15px] font-bold text-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand [@media(hover:hover)]:hover:bg-brandTint">
            {t('raayonit_filter_done')}
          </button>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pe-1">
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
            {kashrutShown && <div role="radiogroup" aria-label={t('filter_kashrut')} className="py-2">
              <div className="mb-2 text-sm font-bold text-ink">{t('filter_kashrut')}</div>
              <div className="flex gap-1 rounded-[14px] bg-slate-100 p-1">
                {KASHRUT_FILTERS.map((k) => {
                  const on = draft.kashrut === k
                  return (
                    <button key={k} type="button" role="radio" aria-checked={on} onClick={() => setDraft((d) => ({ ...d, kashrut: k }))}
                      className={`flex min-h-[52px] min-w-0 flex-1 flex-col items-center justify-center rounded-[10px] px-1.5 py-1.5 text-center text-sm leading-[18px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${on ? 'bg-white font-bold text-brand shadow-sm' : 'font-semibold text-slate-600 [@media(hover:hover)]:hover:text-ink'}`}>
                      <span>{t(KASHRUT_FILTER_LABEL_KEYS[k])}</span>
                      {k === 'kosher' && <span className={`text-[11px] font-medium leading-[14px] ${on ? 'text-brand' : 'text-slate-500'}`}>{t('filter_kashrut_kosher_hint')}</span>}
                    </button>
                  )
                })}
              </div>
            </div>}
            <button type="button" onClick={() => setView('categories')} aria-label={`${t('raayonit_categories')}: ${picked.length > 0 ? picked.join(', ') : categoryLabel}`}
              className="mt-2 mb-1 flex min-h-12 w-full items-center gap-2.5 rounded-[14px] border border-slate-200 bg-white px-3.5 text-start transition-colors [@media(hover:hover)]:hover:border-slate-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
              <LayoutGrid aria-hidden="true" className="h-[18px] w-[18px] shrink-0 text-slate-500" strokeWidth={1.75} />
              <span className="min-w-0 flex-1 text-[15px] font-semibold text-ink">{t('raayonit_categories')}</span>
              <bdi dir="auto" className={`min-w-0 max-w-[50%] truncate text-sm ${picked.length === 0 ? 'text-slate-500' : 'font-bold text-brand'}`}>{categoryLabel}</bdi>
              <ChevronRight aria-hidden="true" className="h-[18px] w-[18px] shrink-0 text-slate-500 rtl:-scale-x-100" strokeWidth={2} />
            </button>
          </>
        ) : (
          <div role="group" aria-label={t('raayonit_categories')}>
            {[{ id: 'all' as const, label: t('raayonit_filter_all') }, ...categories].map((c) => {
              const on = c.id === 'all' ? draft.categories.length === 0 : draft.categories.includes(c.id)
              return (
                <button key={c.id} type="button" role="checkbox" aria-checked={on} onClick={() => setDraft((d) => ({ ...d, categories: c.id === 'all' ? [] : toggleRaayonitCategory(d.categories, c.id) }))}
                  className={`flex min-h-[52px] w-full items-center justify-between gap-3 border-b border-slate-100 px-2 py-3.5 text-start text-base transition-colors last:border-b-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand [@media(hover:hover)]:hover:bg-slate-50 ${on ? 'font-bold text-brand' : 'font-medium text-ink'}`}>
                  <bdi dir="auto" className="min-w-0 flex-1 leading-snug">{c.label}</bdi>
                  <span aria-hidden="true" className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-md border-[1.5px] transition-colors ${on ? 'border-brand bg-brand text-white' : 'border-slate-300 bg-white'}`}>
                    {on && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                  </span>
                </button>
              )
            })}
          </div>
        )}
      </div>
      {/* Two balanced actions: the outlined Reset and the primary Apply (the accessibility button steps aside while this is open, app/globals.css). */}
      <div className={`mt-2 flex shrink-0 items-center gap-3 border-t border-slate-100 pt-3 ${isSheet ? 'pb-1' : ''}`}>
        <button type="button" onClick={() => setDraft(NO_RAAYONIT_FILTERS)} className="min-h-11 flex-1 rounded-full border border-slate-300 bg-white px-4 text-sm font-semibold text-ink transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand [@media(hover:hover)]:hover:bg-slate-50">
          {t('raayonit_filter_reset')}
        </button>
        <button type="button" onClick={() => { onApply(kashrutShown ? draft : { ...draft, kashrut: 'all' }); close(false) }} className="min-h-11 flex-[2] rounded-full bg-ink px-6 text-sm font-bold text-white transition-opacity focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand [@media(hover:hover)]:hover:opacity-90">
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
          style={{ position: 'fixed', top: box.top, bottom: box.bottom, left: box.left, width: box.width, height: Math.min(box.maxHeight, POPOVER_HEIGHT), transformOrigin: box.origin }}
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
            className="perks-sheet absolute inset-x-0 bottom-0 flex h-[min(78dvh,680px)] flex-col rounded-t-3xl bg-white px-4 pt-2 pb-[max(20px,calc(env(safe-area-inset-bottom)+12px))]">
            <div aria-hidden="true" className="mx-auto mb-2 h-1 w-9 shrink-0 rounded-full bg-slate-300" />
            <div className="flex shrink-0 items-center justify-between pb-1">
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
