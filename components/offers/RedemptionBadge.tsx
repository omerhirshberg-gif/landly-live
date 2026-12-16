'use client'

import { useLang } from '@/lib/i18n/useLang'
import { redemptionTagKey, type HotelChannel, type RedemptionMethod, type RedemptionMode } from '@/lib/offers/redemption'

// How a perk is redeemed ("In store", "Online", "Book via Raayonit", ...), at the bottom-end corner of an offer page's hero picture:
// a small near-white label with a hairline border, placed by OfferHero.tsx. The offer page only; the directory cards keep their own footer line. Expo: RedemptionBadge.tsx.
export default function RedemptionBadge({ method, modes, bookingChannel }: { method: RedemptionMethod; modes?: RedemptionMode[]; bookingChannel?: HotelChannel }) {
  const { t } = useLang()
  return (
    <span className="max-w-60 truncate rounded-lg border border-slate-200/80 bg-white/95 px-2.5 py-1 text-xs font-semibold text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.08)] backdrop-blur-sm">
      {t(redemptionTagKey({ redemptionMethod: method, redemptionModes: modes, bookingChannel }))}
    </span>
  )
}
