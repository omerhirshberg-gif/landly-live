'use client'

import { Info } from 'lucide-react'
import { useLang } from '@/lib/i18n/useLang'

// The line under the Raayonit voucher values saying today's prices are launch prices (app: landly-mobile/src/components/LaunchPriceNote.tsx).
// The info icon leads from the start edge and sits with the first line when the text wraps.
export default function LaunchPriceNote() {
  const { t } = useLang()
  return (
    <p className="mt-2 flex flex-row items-start justify-center gap-1.5 text-xs text-slate-500 lg:justify-start">
      <Info aria-hidden="true" className="mt-[1px] h-[14px] w-[14px] shrink-0 text-[#64748B]" strokeWidth={1.75} />
      <span className="min-w-0">{t('raayonit_launch_prices_note')}</span>
    </p>
  )
}
