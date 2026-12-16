'use client'

import { useMemo } from 'react'
import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import OfferCard from '@/components/discover/OfferCard'
import ChainTile from '@/components/raayonit/ChainTile'
import { cardFooterWidth } from '@/lib/offers/cardFooter'
import type { OfferDocument } from '@/lib/firebase/offers'
import { useLang } from '@/lib/i18n/useLang'
import { RAAYONIT_HUB } from '@/lib/offers/offerRoutes'
import { searchHome } from '@/lib/perks/homeSearch'
import { badgeKm, nearestBranchLabel, type LocationFilter } from '@/lib/perks/locationFilter'

// What a search typed on Home shows (Expo: landly-mobile/src/components/HomeSearchResults.tsx): GoLandly's own perks first, then the Raayonit Card
// businesses ("Via Raayonit Card"), nearest branch first under a location filter, the unmapped nationwide chains apart, and a link to the hub.
export default function HomeSearchResults({ offers, query, filter, only = false }: { offers: readonly OfferDocument[]; query: string; filter: LocationFilter | null; /** /categories: GoLandly's perks are listed by the page itself, so only the Raayonit Card businesses show. */ only?: boolean }) {
  const { t, lang } = useLang()
  const result = useMemo(() => searchHome(offers, query, filter, t as never, lang), [offers, query, filter, t, lang])
  if (!result) return null
  const { raayonit, nationwide } = result
  const direct = only ? [] : result.direct
  const none = direct.length + raayonit.length + nationwide.length === 0
  const grid = 'mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5'
  return (
    <div className={`mx-auto w-full max-w-[1200px] space-y-8 ${only ? 'mt-8' : 'px-4 sm:px-0'}`} aria-live="polite">
      {none && !only && <p className="py-10 text-center text-base text-body">{t('home_search_empty').replace('{q}', query.trim())}</p>}
      {direct.length > 0 && (
        <section>
          <h2 className="text-lg font-bold tracking-tight text-ink">{t('home_search_direct_title')}</h2>
          <ul className={grid}>{direct.map((o) => <li key={o.id}><OfferCard offer={o} layout="grid" showCategoryBadge distanceKm={badgeKm(o, filter)} /></li>)}</ul>
        </section>
      )}
      {raayonit.length > 0 && (
        <section>
          <h2 className="text-lg font-bold tracking-tight text-ink">{t('home_search_raayonit_title')}</h2>
          <ul className={grid}>{raayonit.map((o) => <li key={o.id}><ChainTile offer={o} via footerWidth={cardFooterWidth(raayonit, lang)} place={nearestBranchLabel(o, filter, lang)} placeSlot={!!filter} /></li>)}</ul>
        </section>
      )}
      {nationwide.length > 0 && (
        <section>
          <h2 className="text-lg font-bold tracking-tight text-ink">{t('home_search_nationwide_title')}</h2>
          <ul className={grid}>{nationwide.map((o) => <li key={o.id}><ChainTile offer={o} via footerWidth={cardFooterWidth(nationwide, lang)} /></li>)}</ul>
        </section>
      )}
      {(!only || raayonit.length + nationwide.length > 0) && <Link href={`${RAAYONIT_HUB}?q=${encodeURIComponent(query.trim())}`} className="flex min-h-11 items-center justify-center gap-1 text-sm font-bold text-brand hover:underline">
        {t('home_search_browse_all')}
        <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 rtl:-scale-x-100" strokeWidth={2} />
      </Link>}
    </div>
  )
}
