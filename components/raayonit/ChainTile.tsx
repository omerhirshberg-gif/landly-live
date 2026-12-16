'use client'

import BrandMedia from '@/components/ui/BrandMedia'
import { memo, useState } from 'react'
import Link from 'next/link'
import { ChevronRight, CreditCard, MapPin } from 'lucide-react'
import type { OfferDocument } from '@/lib/firebase/offers'
import { localizedBusinessName } from '@/lib/business/businessText'
import { useLang } from '@/lib/i18n/useLang'
import { raayonitCategoryCardName } from '@/lib/offers/raayonitCategories'
import { redemptionCardLabelKey } from '@/lib/offers/raayonitRegions'
import { webOfferPath } from '@/lib/offers/offerRoutes'
import { RAAYONIT_LOGO_PATH } from '@/lib/payments/issuer'
import { KashrutLine } from '@/components/offers/KashrutStatus'

// A venue as a framed white card: the picture edge to edge on top, then fixed slots, so every card of one width is exactly as tall as the
// next (Expo: landly-mobile/src/components/ChainTile.tsx): two lines for the name, one for the category, one for kashrut (empty when no
// branch is kosher) and one footer line with the redemption label and "Details". Slots are in rem, so they follow the browser's text size.
// The distance and "via" lines are a list's: `placeSlot` holds the distance line for a card with none, so its neighbours stay level.
export default memo(function ChainTile({ offer, onOpen, place, placeSlot = false, via = false, footerWidth = 0 }: { /** The list's longest redemption label (cardFooterWidth), so its cards agree on "Details". */ footerWidth?: number; offer: OfferDocument; /** The list shows distances: keep the line even without one. */ placeSlot?: boolean; /** Home search: a line saying the offer is honoured through the Raayonit Card. */ via?: boolean; /** Under a position filter: the closest branch's city and distance. */ place?: { city: string; distance: string } | null; /** Called as the card is tapped, before the page opens (the "Show all" list leaves a ticket to come back to). */ onOpen?: () => void }) {
  const { t, lang } = useLang()
  const [failed, setFailed] = useState(false)
  const label = localizedBusinessName(offer, lang).text
  const src = failed || !offer.imageUrl ? RAAYONIT_LOGO_PATH : offer.imageUrl
  const cover = !failed && !!offer.imageUrl && offer.logoKind === 'photo'
  return (
    <Link href={webOfferPath(offer.id)} onClick={onOpen} className="group flex h-full flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_2px_8px_rgba(15,23,42,0.05)] transition-all duration-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand [@media(hover:hover)]:hover:-translate-y-0.5 [@media(hover:hover)]:hover:shadow-card-hover">
      <span className="relative block aspect-[16/10] w-full overflow-hidden bg-[#EEF2F7]">
        <BrandMedia src={src} cover={cover} onError={() => setFailed(true)} />
      </span>
      <span className="flex flex-1 flex-col px-3 py-2.5">
        <span className="block h-10 overflow-hidden">
          <bdi dir="auto" className="line-clamp-2 break-words text-start text-[15px] font-semibold leading-5 tracking-tight text-ink">{label}</bdi>
        </span>
        <span className="mt-1 block h-4">
          {offer.raayonitCategory && <bdi dir="auto" className="block truncate text-start text-xs leading-4 text-slate-500">{raayonitCategoryCardName(offer.raayonitCategory, lang)}</bdi>}
        </span>
        <KashrutLine offer={offer} reserve />
        {(place || placeSlot) && (
          <span className="mt-1 flex h-4 items-center gap-1 text-xs font-semibold leading-4 text-brand">
            {place && <MapPin aria-hidden="true" className="h-3 w-3 shrink-0" strokeWidth={1.75} />}
            {place && <span className="min-w-0 truncate">{place.city && <><bdi dir="auto">{place.city}</bdi> · </>}<bdi dir="ltr">{place.distance}</bdi></span>}
          </span>
        )}
        {via && (
          <span className="mt-1 flex h-4 items-center gap-1 text-xs font-medium leading-4 text-slate-500">
            <CreditCard aria-hidden="true" className="h-3 w-3 shrink-0" strokeWidth={1.75} />
            <span className="min-w-0 truncate">{t('home_via_raayonit')}</span>
          </span>
        )}
        <span className="mt-auto flex items-center gap-2 pt-2 text-xs leading-4">
          <span className="flex min-w-0 flex-col">
            <span aria-hidden="true" className="block h-0" style={{ width: `${footerWidth / 16}rem` }} />
            <span className="truncate text-slate-600">{t(redemptionCardLabelKey(offer))}</span>
          </span>
          <span className="flex min-w-3.5 flex-1 items-center justify-end gap-0.5 font-bold text-brand">
            {/* The word wraps out of this one-line box, and is clipped, when it does not fit whole beside the label: the chevron stays. */}
            <span className="flex h-4 min-w-0 flex-1 flex-wrap justify-end overflow-hidden">
              <span aria-hidden="true" className="h-4 w-px" />
              <span className="whitespace-nowrap">{t('raayonit_details_link')}</span>
            </span>
            <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 shrink-0 rtl:-scale-x-100" strokeWidth={2} />
          </span>
        </span>
      </span>
    </Link>
  )
})
