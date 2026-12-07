'use client'

import { useLang } from '@/lib/i18n/useLang'
import { redemptionTagKey, type HotelChannel, type RedemptionMethod, type RedemptionMode } from '@/lib/offers/redemption'

// How a perk is redeemed ("In store", "Online", "Book via Raayonit", ...), pinned to the top-start corner of an offer page's hero picture:
// a small near-white label with a hairline border, the left corner in English and the right one in Hebrew. The offer page only; the directory
// cards keep their own footer line. `className` places it (a page with a back button in that corner moves it clear). Expo: RedemptionBadge.tsx.
export default function RedemptionBadge({ method, modes, bookingChannel, className = 'start-3 top-3' }: { method: RedemptionMethod; modes?: RedemptionMode[]; bookingChannel?: HotelChannel; className?: string }) {
  const { t } = useLang()
  return (
    <span className={`absolute z-10 max-w-[calc(100%-1.5rem)] truncate rounded-lg border border-slate-200/80 bg-white/95 px-2.5 py-1 text-xs font-semibold text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.08)] backdrop-blur-sm ${className}`}>
      {t(redemptionTagKey({ redemptionMethod: method, redemptionModes: modes, bookingChannel }))}
    </span>
  )
}
