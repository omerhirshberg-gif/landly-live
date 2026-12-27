'use client'

import type { RefObject } from 'react'
import { Search, X } from 'lucide-react'
import { useLang } from '@/lib/i18n/useLang'
import { isTouchFirst } from '@/lib/useSearchFocusScroll'

// The business search on the Raayonit hub and in its "Show all" list (native: landly-mobile/src/components/RaayonitSearchField.tsx): filters as you
// type, the keyboard's Search key only closes the keyboard, and an X at the end edge clears the text. 16px text on touch devices, or iOS Safari
// zooms the page on focus.
export default function RaayonitSearchField({ value, onChange, inputRef, onFocus, onBlur, className = '' }: { value: string; onChange: (value: string) => void; inputRef: RefObject<HTMLInputElement | null>; onFocus?: () => void; onBlur?: () => void; className?: string }) {
  const { t } = useLang()
  return (
    <form role="search" data-focus-ring onSubmit={(e) => { e.preventDefault(); if (isTouchFirst()) inputRef.current?.blur() }}
      className={`flex h-11 min-w-0 items-center rounded-[14px] bg-slate-100 focus-within:ring-2 focus-within:ring-brand/40 ${className}`}>
      <label className={`flex h-full min-w-0 flex-1 cursor-text items-center gap-2 ps-3.5 ${value ? '' : 'pe-3.5'}`}>
        <Search aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-500" strokeWidth={2} />
        <input ref={inputRef} type="text" inputMode="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" value={value} onChange={(e) => onChange(e.target.value)} onFocus={onFocus} onBlur={onBlur}
          placeholder={t('raayonit_search_business')} aria-label={t('raayonit_search_business')}
          className="h-full min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-slate-500 [@media(pointer:coarse)]:text-base" />
      </label>
      {value && (
        // Pressing it never takes the focus from the field, so an open keyboard stays open; with a mouse or a key the field is focused for the next search.
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { onChange(''); if (!isTouchFirst()) inputRef.current?.focus() }} aria-label={t('raayonit_clear_search')}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] text-slate-500 [-webkit-tap-highlight-color:transparent] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-brand [@media(hover:hover)]:hover:text-ink">
          <X aria-hidden="true" className="h-4 w-4" strokeWidth={2} />
        </button>
      )}
    </form>
  )
}
