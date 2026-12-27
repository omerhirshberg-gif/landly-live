'use client'

import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronRight, X } from 'lucide-react'
import { useLang } from '@/lib/i18n/useLang'
import { useBodyScrollLock } from '@/lib/useBodyScrollLock'
import { useDropdownPlacement } from '@/lib/useDropdownPlacement'
import { useIsSheet } from '@/lib/useIsSheet'
import { useSheetDrag } from '@/lib/useSheetDrag'

export type Option = { value: string; label: string }

// Tall enough for eight 44px rows and the list's padding, so the popover only scrolls when the window is short.
const LIST_HEIGHT = 368
// The site's fixed header (--header-height in app/globals.css), which an upward popover must stay under.
const HEADER_HEIGHT = 65

// Edit profile's one-line selector (customer type, region in Israel; the app's
// twin: components/OptionSheet.tsx). Under 768px it opens a bottom sheet; from
// 768px a popover on the field, opening upward when there's no room below.
// A listbox either way: ↑/↓, Home and End move, Enter or a click chooses and
// closes, Esc closes, and focus returns to the field.
export default function SelectField({
  id,
  labelId,
  label,
  placeholder,
  options,
  value,
  onChange,
}: {
  id: string
  /** The visible heading that names the field. */
  labelId: string
  label: string
  placeholder: string
  options: readonly Option[]
  value: string
  onChange: (value: string) => void
}) {
  const { t } = useLang()
  const isSheet = useIsSheet()
  const [open, setOpen] = useState(false)
  const titleId = useId()
  const listId = useId()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const chosen = options.find((o) => o.value === value)
  const { up, maxHeight } = useDropdownPlacement(triggerRef, open && !isSheet, LIST_HEIGHT, { ceiling: HEADER_HEIGHT, flipBelow: LIST_HEIGHT })

  const close = useCallback((returnFocus = true) => {
    setOpen(false)
    if (returnFocus) triggerRef.current?.focus({ preventScroll: true })
  }, [])

  useBodyScrollLock(open && isSheet)
  useSheetDrag(panelRef, open && isSheet, close)

  // The chosen option (else the first) takes the focus on open.
  useEffect(() => {
    if (!open) return
    const panel = panelRef.current
    ;(panel?.querySelector<HTMLElement>('[aria-selected="true"]') ?? panel?.querySelector<HTMLElement>('[role="option"]'))?.focus({ preventScroll: true })
  }, [open, isSheet])

  // Popover: a press anywhere outside closes it, without stealing the focus back.
  useEffect(() => {
    if (!open || isSheet) return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (!panelRef.current?.contains(target) && !triggerRef.current?.contains(target)) close(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [open, isSheet, close])

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      close()
      return
    }
    if (e.key === 'Tab') {
      // The popover closes and Tab carries on from the field; the modal sheet keeps the focus inside.
      if (!isSheet) {
        close()
        return
      }
      e.preventDefault()
      const stops = Array.from(panelRef.current?.querySelectorAll<HTMLElement>('button:not([tabindex="-1"])') ?? [])
      const next = stops.indexOf(document.activeElement as HTMLElement) + (e.shiftKey ? -1 : 1)
      stops[(next + stops.length) % stops.length]?.focus()
      return
    }
    const items = Array.from(panelRef.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])
    const index = items.indexOf(document.activeElement as HTMLElement)
    const next =
      e.key === 'ArrowDown' ? (index + 1) % items.length :
      e.key === 'ArrowUp' ? (index <= 0 ? items.length - 1 : index - 1) :
      e.key === 'Home' ? 0 :
      e.key === 'End' ? items.length - 1 : null
    if (next === null) return
    e.preventDefault()
    items[next]?.focus()
  }

  // One tab stop in the list: the chosen option, else the first.
  const tabStop = chosen?.value ?? options[0]?.value
  const list = options.map((option) => {
    const selected = option.value === value
    return (
      <button
        key={option.value}
        type="button"
        role="option"
        aria-selected={selected}
        tabIndex={option.value === tabStop ? 0 : -1}
        onClick={() => {
          onChange(option.value)
          close()
        }}
        className={`tap-target flex w-full items-center gap-3 rounded-[10px] px-3 py-2 text-start transition-colors focus-visible:outline-none focus-visible:bg-slate-100 [@media(hover:hover)]:hover:bg-slate-50 ${isSheet ? 'min-h-[52px] text-base' : 'min-h-11 text-sm'} ${selected ? 'font-bold text-brand' : 'text-ink'}`}
      >
        <span className="min-w-0 flex-1 break-words">{option.label}</span>
        {selected && <Check aria-hidden="true" className="h-[18px] w-[18px] flex-shrink-0" strokeWidth={2.25} />}
      </button>
    )
  })

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-labelledby={`${labelId} ${id}`}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-[50px] w-full items-center gap-3 rounded-[12px] border-[1.5px] border-slate-200 bg-slate-50 px-3.5 text-start transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:border-brand focus-visible:bg-white focus-visible:ring-4 focus-visible:ring-brand/20 [@media(hover:hover)]:hover:border-slate-300"
      >
        <span className={`min-w-0 flex-1 truncate text-base ${chosen ? 'text-ink' : 'text-slate-500'}`}>{chosen?.label ?? placeholder}</span>
        <ChevronRight aria-hidden="true" className="h-[18px] w-[18px] flex-shrink-0 text-slate-500 rtl:-scale-x-100" strokeWidth={2} />
      </button>

      {open && !isSheet && (
        <div
          ref={panelRef}
          id={listId}
          role="listbox"
          aria-labelledby={labelId}
          onKeyDown={onKeyDown}
          style={{ maxHeight }}
          className={`perks-pop absolute inset-x-0 z-30 overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white p-1.5 shadow-[0_12px_36px_rgba(15,23,42,.14)] ${up ? 'bottom-[calc(100%+8px)]' : 'top-[calc(100%+8px)]'}`}
        >
          {list}
        </div>
      )}

      {open &&
        isSheet &&
        createPortal(
          <div className="fixed inset-0 z-[70]">
            <div aria-hidden="true" onClick={() => close()} className="perks-scrim absolute inset-0 bg-ink/30" />
            <div
              ref={panelRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby={titleId}
              onKeyDown={onKeyDown}
              className="perks-sheet absolute inset-x-0 bottom-0 flex max-h-[85dvh] flex-col rounded-t-[28px] bg-white px-4 pt-2 pb-[max(16px,env(safe-area-inset-bottom))] shadow-2xl"
            >
              <div aria-hidden="true" className="mx-auto mb-2 h-1 w-9 rounded-full bg-slate-300" />
              <div className="flex items-center justify-between gap-3 pb-2">
                <h2 id={titleId} className="text-base font-bold text-ink">{label}</h2>
                <button
                  type="button"
                  onClick={() => close()}
                  aria-label={t('onb_close')}
                  className="-me-2 flex h-11 w-11 items-center justify-center rounded-full text-slate-500 [@media(hover:hover)]:hover:bg-slate-100"
                >
                  <X aria-hidden="true" className="h-5 w-5" strokeWidth={2} />
                </button>
              </div>
              <div role="listbox" aria-labelledby={titleId} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                {list}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  )
}
