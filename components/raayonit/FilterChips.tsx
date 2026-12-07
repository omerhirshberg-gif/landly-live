'use client'

import { X } from 'lucide-react'
import { useLang } from '@/lib/i18n/useLang'

export interface FilterChip { key: string; label: string; onRemove: () => void }

// The active filters under the Raayonit hub's toolbar (native: landly-mobile/src/components/FilterChips.tsx): a low-profile wrapping strip of
// 28px pills, one per filter, each in full and removable with its ×, side by side (never one truncated line, never a tall stack), then an
// inline "Clear all".
export default function FilterChips({ chips, onClearAll, className = '' }: { chips: FilterChip[]; onClearAll: () => void; className?: string }) {
  const { t } = useLang()
  return (
    <ul className={`flex flex-row flex-wrap items-center gap-1.5 ${className}`}>
      {chips.map((chip) => (
        <li key={chip.key} className="max-w-full">
          <button type="button" onClick={chip.onRemove} aria-label={t('raayonit_filter_remove').replace('{label}', chip.label)}
            className="inline-flex min-h-7 max-w-full items-center gap-1 rounded-md border border-slate-200 bg-slate-50/90 py-1 ps-2.5 pe-2 text-start text-xs font-medium leading-4 text-slate-700 transition-colors [-webkit-tap-highlight-color:transparent] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand [@media(hover:hover)]:hover:border-slate-300 [@media(hover:hover)]:hover:bg-slate-100">
            <bdi dir="auto" className="min-w-0 break-words">{chip.label}</bdi>
            <X aria-hidden="true" className="h-3 w-3 shrink-0 text-slate-500" strokeWidth={2.25} />
          </button>
        </li>
      ))}
      <li>
        <button type="button" onClick={onClearAll} className="min-h-7 rounded-md px-1.5 text-xs font-semibold text-blue-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand [@media(hover:hover)]:hover:underline">
          {t('raayonit_filter_clear_all')}
        </button>
      </li>
    </ul>
  )
}
