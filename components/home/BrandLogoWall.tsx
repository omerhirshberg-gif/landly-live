'use client'

import BrandMedia from '@/components/ui/BrandMedia'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import type { OfferDocument } from '@/lib/firebase/offers'
import { localizedBusinessName } from '@/lib/business/businessText'
import { isolateLtr } from '@/lib/home/superShowcase'
import { useLang } from '@/lib/i18n/useLang'
import { logoWallOffers } from '@/lib/home/logoWall'
import { RAAYONIT_HUB, webOfferPath } from '@/lib/offers/offerRoutes'
import { roundedCount } from '@/lib/offers/raayonitPreview'
import { RAAYONIT_LOGO_PATH } from '@/lib/payments/issuer'

// Tiles are flat white (BrandMedia `flat`): one crisp logo per tile, no blurred backdrop copy. 48 filtered, GPU-promoted layers inside a masked,
// drifting rail exhausted iOS Safari's compositor and left grey, unpainted tiles. They also load eagerly (a lazy <img> inside the drifting,
// overflow-hidden rail can fail to load on WebKit webviews, which report no intersection), and a logo that fails falls back to the Raayonit mark.
// Home's "Where your card works" (native: landly-mobile/src/components/BrandLogoWall.tsx): a strip of real chain logos on white tiles, as a
// gift-card shop shows where its card is accepted. A tile opens that chain's page; the header's link opens the hub. Nothing renders without logos.
function LogoTile({ offer, name, hidden = false }: { offer: OfferDocument; name: string; hidden?: boolean }) {
  const [failed, setFailed] = useState(false)
  return (
    <Link href={webOfferPath(offer.id)} tabIndex={hidden ? -1 : undefined} aria-label={name} className="relative block h-[72px] w-[104px] overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_2px_8px_rgba(15,23,42,0.05)] transition-all duration-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand sm:h-20 sm:w-[132px] [@media(hover:hover)]:hover:-translate-y-0.5">
      <BrandMedia src={failed ? RAAYONIT_LOGO_PATH : offer.imageUrl} inset="p-3" eager flat onError={() => setFailed(true)} />
    </Link>
  )
}

export default memo(function BrandLogoWall({ offers, rail = false, title, byBranches = false }: { offers: OfferDocument[]; rail?: boolean; title?: string; byBranches?: boolean }) {
  const { t, lang } = useLang()
  const tiles = useMemo(() => logoWallOffers(offers, byBranches), [offers, byBranches])
  // The drift stops while the rail is off-screen (no compositor work for what nobody sees) and resumes on return.
  const railRef = useRef<HTMLDivElement>(null)
  const [onScreen, setOnScreen] = useState(true)
  useEffect(() => {
    const el = railRef.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) => setOnScreen(entry?.isIntersecting ?? true))
    observer.observe(el)
    return () => observer.disconnect()
  }, [rail, tiles.length])
  if (tiles.length < 4) return null
  return (
    <section aria-labelledby="logo-wall-title" className={`mx-auto w-full ${rail ? '' : 'max-w-6xl'}`}>
      <div className="flex items-center justify-between gap-3">
        <h2 id="logo-wall-title" className="min-w-0 text-lg font-extrabold tracking-tight text-ink sm:text-xl">{title ?? t('home_logo_wall_title')}</h2>
        {!rail && (
          <Link href={RAAYONIT_HUB} className="-me-1 flex min-h-11 shrink-0 items-center gap-0.5 rounded-lg px-1 text-sm font-semibold text-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand [@media(hover:hover)]:hover:underline">
            <span>{t('businesses_see_all').replace('{count}+', isolateLtr(`${roundedCount(offers.length)}+`))}</span>
            <ChevronRight aria-hidden="true" className="h-4 w-4 rtl:-scale-x-100" strokeWidth={2} />
          </Link>
        )}
      </div>
      {rail ? (
        // A drifting rail of the brands across the whole box: two identical copies slide by half the track, so the loop has no seam.
        // It pauses on hover and is a plain scrollable row under Reduce Motion (globals.css .logo-rail); the second copy is for show only.
        <div ref={railRef} className={`logo-rail -mx-4 mt-2 py-1 sm:-mx-8${onScreen ? '' : ' is-offscreen'}`}>
          <div className="logo-rail-track">
            {[false, true].map((copy) => (
              <ul key={String(copy)} aria-hidden={copy || undefined} className="logo-rail-copy">
              {tiles.map((o) => (
                <li key={o.id} className="shrink-0">
                  <LogoTile offer={o} name={localizedBusinessName(o, lang).text} hidden={copy} />
                </li>
              ))}
              </ul>
            ))}
          </div>
        </div>
      ) : (
      <ul className="-mx-4 mt-2 flex gap-2.5 overflow-x-auto px-4 pb-2 pt-1 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
          {tiles.map((o) => (
            <li key={o.id} className="shrink-0">
              <LogoTile offer={o} name={localizedBusinessName(o, lang).text} />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
})
