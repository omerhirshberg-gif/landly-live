'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import MerchantBadge from '@/components/discover/MerchantBadge'
import OfferHeroControls from './OfferHeroControls'
import { useRaayonitDisplay } from '@/lib/flags/raayonitDisplayStore'
import { heroBadgeLogo, heroMedia, type HeroMedia, type HeroOffer } from '@/lib/offers/heroMedia'
import { RAAYONIT_LOGO_PATH } from '@/lib/payments/issuer'

// An offer's own page, both kinds (app/offers/[offerId]/page.tsx and ChainOfferView.tsx; Expo: landly-mobile/src/components/OfferHero.tsx).
// Below 1024px: the hero runs edge to edge (4:3 on a phone, 360px tall from 600px), the content rises over its foot as a white sheet
// and the action sticks to the foot of the screen. From 1024px: the hero and the details (with the action) stand side by side, 1.15fr
// to 1fr, and everything else spans the full width under them. What the hero shows is lib/offers/heroMedia.ts.

type Size = { width: number; height: number }

/** The offer's hero media, with what the pictures report back: their size once loaded, or that they failed. */
export function useHeroMedia(offer: HeroOffer) {
  const [sizes, setSizes] = useState<Record<string, Size>>({})
  const [failed, setFailed] = useState<string[]>([])
  const display = useRaayonitDisplay()
  const image = (offer.imageUrl ?? '').trim()
  const decided = heroMedia(offer, sizes[image] ?? null, failed)
  const media: HeroMedia = decided.kind === 'issuer' && !display ? { kind: 'name' } : decided
  const src = media.kind === 'issuer' ? RAAYONIT_LOGO_PATH : media.kind === 'name' ? '' : media.src
  const onLoad = useCallback((width: number, height: number) => {
    if (src && width && height) setSizes((all) => (all[src]?.width === width && all[src]?.height === height ? all : { ...all, [src]: { width, height } }))
  }, [src])
  const onError = useCallback(() => {
    if (src) setFailed((all) => (all.includes(src) ? all : [...all, src]))
  }, [src])
  return { media, src, size: sizes[src] ?? null, badgeLogo: heroBadgeLogo(offer, media), onLoad, onError }
}

type HeroState = ReturnType<typeof useHeroMedia>

/** The picture itself, filling its `relative overflow-hidden` frame. `sheet`: the frame's foot is under the rising sheet below 1024px. */
export function HeroMediaView({ state, name, sheet = false, small = false }: { state: HeroState; name: string; sheet?: boolean; small?: boolean }) {
  const { media, src, size, onLoad, onError } = state
  const ref = useRef<HTMLImageElement>(null)
  // A picture from the cache can finish before React attaches its handlers.
  useEffect(() => {
    const img = ref.current
    if (img?.complete && img.naturalWidth) onLoad(img.naturalWidth, img.naturalHeight)
  }, [src, onLoad])
  const room = sheet ? 'bottom-6 lg:bottom-0' : 'bottom-0'

  if (media.kind === 'name') {
    return (
      <div className={`absolute inset-0 flex items-center justify-center bg-gradient-to-br from-slate-50 to-[#E9EEF5] px-8 ${sheet ? 'pb-6 lg:pb-0' : ''}`}>
        <bdi dir="auto" className={`line-clamp-3 break-words text-center font-extrabold tracking-tight text-ink ${small ? 'text-xl' : 'text-3xl lg:text-4xl'}`}>{name}</bdi>
      </div>
    )
  }
  const img = (className: string) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img ref={ref} src={src} alt={name} decoding="async" referrerPolicy="no-referrer" draggable={false} onLoad={(e) => onLoad(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)} onError={onError} className={className} />
  )
  if (media.kind === 'photo' && media.fit === 'cover') return img('absolute inset-0 h-full w-full object-cover')

  const photo = media.kind === 'photo'
  const ratio = Math.min(1.8, Math.max(0.75, size ? size.width / size.height : 1))
  return (
    <>
      <div aria-hidden="true" className="absolute inset-0 flex items-center justify-center overflow-hidden bg-[#EEF2F7]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt="" decoding="async" referrerPolicy="no-referrer" className={`h-[12.5%] w-[12.5%] flex-shrink-0 scale-[8.8] transform-gpu object-cover blur-[3px] ${photo ? 'opacity-[0.55]' : 'opacity-[0.15]'}`} />
      </div>
      <div aria-hidden="true" className={`absolute inset-0 ${photo ? 'bg-[#F4F6F9]/35' : 'bg-[#F4F6F9]/55'}`} />
      {photo ? (
        <div className={`absolute inset-x-0 top-0 ${room}`}>{img('absolute inset-0 h-full w-full object-contain')}</div>
      ) : (
        <div className={`absolute inset-x-0 top-0 flex items-center justify-center ${room}`}>
          <div
            style={{ aspectRatio: ratio }}
            className={`relative max-w-[80%] overflow-hidden rounded-[20px] bg-white shadow-[0_8px_30px_rgba(15,23,42,0.1)] ${small ? 'h-24' : 'h-[176px] min-[400px]:h-[200px] lg:h-[240px] xl:h-[280px]'}`}
          >
            {img('absolute inset-0 h-full w-full object-contain')}
          </div>
        </div>
      )}
    </>
  )
}

export default function OfferPageLayout({
  offer,
  offerId,
  name,
  top,
  badges,
  details,
  rest,
  action,
  endPadding = 'pb-[22px]',
}: {
  offer: HeroOffer
  offerId: string
  name: string
  /** Above the split, from 1024px only: the search row and the labelled back. */
  top: ReactNode
  /** Stacked at the hero's bottom end: how it is redeemed, a discount. */
  badges: ReactNode
  /** The header block: beside the hero when wide, at the top of the sheet otherwise. */
  details: ReactNode
  /** Everything under it, full width. */
  rest: ReactNode
  /** The primary action: stuck to the foot of the screen, or the last row of the details when wide. */
  action: ReactNode
  /** The space under the last row, above the stuck action (below 1024px). A page ending in a 44px text link passes less: the link brings its own. */
  endPadding?: string
}) {
  const state = useHeroMedia(offer)
  // Below 1024px the hero stretches when the page is pulled down past the top and trails the scroll going up; never under Reduce Motion.
  const heroRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = heroRef.current
    if (!el) return
    const still = window.matchMedia('(prefers-reduced-motion: reduce)')
    const wide = window.matchMedia('(min-width: 1024px)')
    let frame = 0
    const apply = () => {
      frame = 0
      if (still.matches || wide.matches) { el.style.transform = ''; return }
      const y = window.scrollY
      const h = el.offsetHeight || 1
      if (y < 0) { el.style.transformOrigin = 'bottom'; el.style.transform = `scale(${1 + Math.min(-y, h) / h})` }
      else { el.style.transformOrigin = ''; el.style.transform = y > 0 ? `translate3d(0, ${Math.round(y * 0.35)}px, 0)` : '' }
    }
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(apply) }
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); if (frame) cancelAnimationFrame(frame); el.style.transform = '' }
  }, [])

  return (
    <main className="member-canvas below-header">
      <div className="mx-auto w-full overflow-x-clip bg-white lg:max-w-7xl lg:overflow-x-visible lg:bg-transparent lg:px-10 lg:pb-14">
        <div className="hidden lg:block lg:pt-12">{top}</div>
        <div className="lg:grid lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:items-start lg:gap-10">
          <div data-offer-hero={state.media.kind} className="relative lg:sticky lg:top-[calc(var(--header-offset)+1rem)]">
            <div ref={heroRef} className="relative aspect-[4/3] w-full will-change-transform fold:aspect-auto fold:h-[360px] lg:aspect-[4/3] lg:h-auto lg:will-change-auto">
              <div className="absolute inset-0 overflow-hidden bg-[#EEF2F7] lg:rounded-3xl">
                <HeroMediaView state={state} name={name} sheet />
              </div>
              <div className="absolute bottom-9 end-3 z-10 flex max-w-[calc(100%-1.5rem)] flex-col items-end gap-1.5 lg:bottom-3">{badges}</div>
            </div>
            <OfferHeroControls offerId={offerId} name={name} />
            {state.badgeLogo && (
              <div className="absolute bottom-4 start-4 z-10 hidden lg:block"><MerchantBadge size="lg" logoUrl={state.badgeLogo} /></div>
            )}
          </div>
          <div className={`relative z-10 -mt-6 min-w-0 rounded-t-3xl bg-white px-5 fold:px-8 lg:mt-0 lg:rounded-3xl lg:border lg:border-slate-200/80 lg:p-7 lg:shadow-[0_8px_30px_rgb(0,0,0,0.04)] ${state.badgeLogo ? 'pt-11' : 'pt-6'}`}>
            {state.badgeLogo && (
              <div className="absolute -top-9 start-5 lg:hidden"><MerchantBadge size="lg" logoUrl={state.badgeLogo} /></div>
            )}
            <div className="mx-auto w-full max-w-3xl lg:max-w-none">
              {details}
              {action && <div className="mt-6 hidden lg:block">{action}</div>}
            </div>
          </div>
        </div>
        <div className={`relative z-10 bg-white px-5 pt-6 fold:px-8 lg:mt-8 lg:bg-transparent lg:p-0 ${endPadding}`}>
          <div className="mx-auto w-full max-w-3xl lg:max-w-none">{rest}</div>
        </div>
      </div>
      {action && (
        <div data-floating-clearance="" className="sticky bottom-0 z-20 border-t border-slate-100 bg-white/95 px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-md fold:px-8 lg:hidden">
          <div className="mx-auto w-full max-w-3xl">{action}</div>
        </div>
      )}
    </main>
  )
}
