'use client'

import { useEffect, useId, useRef, useState } from 'react'
import Link from '@/components/admin/AdminLink'

export interface RowAction {
  label: string
  icon: string
  href?: string
  onSelect?: () => void
  /** Destructive: drawn in red, after a divider. */
  danger?: boolean
}

const MENU_ITEM_BUTTON = 'flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-start text-sm font-semibold transition-colors focus-visible:outline-none'

// One ⋯ button per row (or page) instead of a cluster of competing buttons:
// a small menu of its actions, the destructive ones last and in red. Opens
// below the button's end edge; Escape, a click outside or choosing an item
// closes it, and focus goes back to the button. Every item is a 44px target.
// `trigger` with `triggerClassName` replaces the bare ⋯ with a page's own labelled button.
export default function RowActionsMenu({ label, actions, className = '', trigger, triggerClassName }: { label: string; actions: readonly RowAction[]; className?: string; trigger?: React.ReactNode; triggerClassName?: string }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const [place, setPlace] = useState<React.CSSProperties>({})

  useEffect(() => {
    if (!open) return
    const close = (refocus: boolean) => {
      setOpen(false)
      if (refocus) buttonRef.current?.focus()
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close(true)
    }
    // Fixed to the viewport, measured from the button: a table's sideways-scroll frame would clip an absolute menu.
    const position = () => {
      const button = buttonRef.current
      if (!button) return
      const rect = button.getBoundingClientRect()
      const rtl = getComputedStyle(button).direction === 'rtl'
      const below = window.innerHeight - rect.bottom - 12
      const flip = below < 220 && rect.top > below
      setPlace({
        ...(rtl ? { left: Math.max(8, rect.left) } : { right: Math.max(8, window.innerWidth - rect.right) }),
        ...(flip ? { bottom: window.innerHeight - rect.top + 4, maxHeight: rect.top - 12 } : { top: rect.bottom + 4, maxHeight: Math.max(160, below) }),
      })
    }
    position()
    const onScroll = () => close(false)
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onScroll)
    rootRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onScroll)
    }
  }, [open])

  const choose = (action: RowAction) => {
    setOpen(false)
    action.onSelect?.()
  }
  const tone = (danger?: boolean) =>
    danger ? 'text-adm-danger hover:bg-adm-danger-soft focus-visible:bg-adm-danger-soft' : 'text-adm-text hover:bg-adm-raised focus-visible:bg-adm-accent-soft'
  const safe = actions.filter((action) => !action.danger)
  const danger = actions.filter((action) => action.danger)

  return (
    <div ref={rootRef} className={`relative ${className}`} onClick={(event) => event.stopPropagation()}>
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((was) => !was)}
        className={triggerClassName ?? 'flex h-11 w-11 items-center justify-center rounded-xl text-adm-text-2 transition-colors hover:bg-adm-raised hover:text-adm-text active:bg-adm-line focus-visible:outline focus-visible:outline-2 focus-visible:outline-adm-accent [-webkit-tap-highlight-color:transparent]'}
      >
        {trigger ?? <i className="fa-solid fa-ellipsis" aria-hidden="true" />}
      </button>
      {open && (
        <div
          id={id}
          role="menu"
          aria-label={label}
          style={place}
          className={`fixed z-50 ${trigger ? 'w-72 max-w-[calc(100vw-1rem)]' : 'w-56'} overflow-y-auto rounded-xl border border-adm-line bg-adm-surface p-1 shadow-lg shadow-slate-900/10`}
        >
          {[safe, danger].map(
            (group, i) =>
              group.length > 0 && (
                <div key={i} className={i > 0 && safe.length > 0 ? 'mt-1 border-t border-adm-line pt-1' : undefined}>
                  {group.map((action) =>
                    action.href ? (
                      <Link key={action.label} href={action.href} role="menuitem" className={`${MENU_ITEM_BUTTON} ${tone(action.danger)}`} onClick={() => setOpen(false)}>
                        <i className={`fa-solid ${action.icon} w-4 text-center text-xs`} aria-hidden="true" />
                        {action.label}
                      </Link>
                    ) : (
                      <button key={action.label} type="button" role="menuitem" className={`${MENU_ITEM_BUTTON} ${tone(action.danger)}`} onClick={() => choose(action)}>
                        <i className={`fa-solid ${action.icon} w-4 text-center text-xs`} aria-hidden="true" />
                        {action.label}
                      </button>
                    )
                  )}
                </div>
              )
          )}
        </div>
      )}
    </div>
  )
}
