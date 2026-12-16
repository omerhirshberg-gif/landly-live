'use client'

import { useEffect, useRef, useState } from 'react'
import { Heart, Share } from 'lucide-react'
import BackButton from '@/components/navigation/BackButton'
import { useAuth } from '@/lib/firebase/useAuth'
import { useWishlist } from '@/lib/firebase/useWishlist'
import { useLang } from '@/lib/i18n/useLang'

// The buttons floating on an offer page's hero: back at the start (below 1024px; from there the page has its labelled back), share
// and, for a signed-in member, the wishlist heart at the end. 44px frosted circles in 48px tap targets. Expo: OfferHero.tsx.

const target = 'group/control flex h-12 w-12 items-center justify-center rounded-full [-webkit-tap-highlight-color:transparent] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-brand'
const circle = 'flex h-11 w-11 items-center justify-center rounded-full border border-white/60 bg-white/80 shadow-[0_3px_10px_rgba(15,23,42,0.16)] backdrop-blur-md backdrop-saturate-150 transition-transform duration-200 ease-out-expo group-active/control:scale-90 motion-reduce:transition-none motion-reduce:group-active/control:scale-100'

export default function OfferHeroControls({ offerId, name }: { offerId: string; name: string }) {
  const { t } = useLang()
  const { user } = useAuth()
  const { isWishlisted, toggleWishlist } = useWishlist()
  const saved = isWishlisted(offerId)
  // The heart pops only when the member saves it here, not on load.
  const [heartPop, setHeartPop] = useState(false)
  const [copied, setCopied] = useState(false)
  const timer = useRef(0)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const share = async () => {
    const url = `${window.location.origin}/offers/${encodeURIComponent(offerId)}`
    if (navigator.share) {
      try {
        await navigator.share({ title: name, url })
        return
      } catch (error) {
        // Closing the sheet is an answer; anything else falls through to copying the link.
        if ((error as Error).name === 'AbortError') return
      }
    }
    try {
      await navigator.clipboard.writeText(url)
    } catch {
      return
    }
    setCopied(true)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setCopied(false), 2000)
  }

  return (
    <>
      <BackButton fallback={user ? '/' : '/categories'} contextLabel variant="glass" className="absolute start-2.5 top-2.5 z-10 lg:hidden" />
      <div className="absolute end-2.5 top-2.5 z-10 flex gap-1">
        <button type="button" onClick={share} aria-label={t('offer_share')} className={target}>
          <span className={circle}>
            <Share aria-hidden="true" className="h-5 w-5 text-ink" strokeWidth={2} />
          </span>
        </button>
        {user && (
          <button
            type="button"
            onClick={() => {
              setHeartPop(!saved)
              toggleWishlist(offerId)
            }}
            aria-pressed={saved}
            aria-label={saved ? t('btn_remove_from_wishlist') : t('btn_add_to_wishlist')}
            className={target}
          >
            <span className={circle}>
              <Heart
                key={saved ? 'saved' : 'unsaved'}
                aria-hidden="true"
                className={`h-5 w-5 ${saved ? `fill-current text-red-500 ${heartPop ? 'heart-pop' : ''}` : 'text-ink'}`}
                strokeWidth={2}
              />
            </span>
          </button>
        )}
      </div>
      <div role="status" className="pointer-events-none absolute end-4 top-[66px] z-10">
        {copied && <span className="block rounded-full bg-slate-900/90 px-3 py-1.5 text-xs font-semibold text-white shadow-md">{t('offer_link_copied')}</span>}
      </div>
    </>
  )
}
