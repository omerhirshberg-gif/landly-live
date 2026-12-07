'use client'

import CategoryIcon from '@/components/ui/CategoryIcon'
import { CATEGORY_TILES } from '@/lib/categories'
import { useLang } from '@/lib/i18n/useLang'
import { redemptionTagKey, type HotelChannel, type RedemptionMethod, type RedemptionMode } from '@/lib/offers/redemption'

// What kind of perk this is and how it's redeemed, as one quiet line under the
// photo, on the card and the offer page alike (the app: OfferTags.tsx). A long
// category gives way to the method. `showCategory` is off in a list already
// scoped to one category, where every card would repeat it.
export default function OfferTags({ category, method, modes, bookingChannel, showCategory = true, showMethod = true, className = '', categoryName }: { /** Off on an offer page, whose hero picture carries the method as a corner badge (RedemptionBadge). */ showMethod?: boolean; /** A Raayonit hotel's booking channel; replaces the method's label. */ bookingChannel?: HotelChannel; /** A Raayonit venue's own category name, exactly as the hub's rows show it; replaces the GoLandly category. */ categoryName?: string; category: string; method: RedemptionMethod; modes?: RedemptionMode[]; showCategory?: boolean; className?: string }) {
  const { t } = useLang()
  const tile = categoryName ? undefined : CATEGORY_TILES.find((c) => c.category === category)
  return (
    <div className={`flex items-center gap-2 py-1 text-xs font-medium text-slate-600 ${className}`}>
      {showCategory && (
        <>
          <span className="inline-flex min-w-0 items-center gap-1.5">
            {tile && <CategoryIcon category={tile.category} className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />}
            <span className="truncate">{tile ? t(tile.labelKey) : <span dir="auto">{categoryName ?? category}</span>}</span>
          </span>
          {showMethod && <span aria-hidden="true" className="text-slate-400">·</span>}
        </>
      )}
      {showMethod && <span className="shrink-0">{t(redemptionTagKey({ redemptionMethod: method, redemptionModes: modes, bookingChannel }))}</span>}
    </div>
  )
}
