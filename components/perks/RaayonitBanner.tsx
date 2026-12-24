'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react'
import { BANNER_INTERVAL_MS, BANNER_SLIDES, backPosition, bannerTrack, forwardPosition, positionAt, realIndexAt, scrollOffsetFor, trackPosition, wrapPosition } from '@/lib/home/raayonitBanner'
import { useLang } from '@/lib/i18n/useLang'
import { RAAYONIT_HUB } from '@/lib/offers/offerRoutes'

// Home's entry to the Raayonit Card tab (native: landly-mobile/src/components/RaayonitBanner.tsx): a wide rounded carousel of benefit-led photo slides,
// each one a link to the tab. It advances by itself every few seconds and stops while hovered, focused, paused with the 44px button, and always under
// Reduce Motion (WCAG 2.2.2), and while the tab is hidden. Arrows from `sm`, dots and swiping everywhere; the order and arrows mirror in Hebrew.
//
// It loops forward without ever rewinding: the track is [last, ...slides, first] (lib/home/raayonitBanner.ts), so the last slide slides on to the first
// slide's clone (and back from the first slide on to the last slide's clone), then the row jumps to the real slide, unanimated, once it is at rest. The
// dots follow the real slide, so the jump never moves them. Offsets are set on the row itself, never by scrollIntoView, so paging never scrolls the page.
// Bare white glyphs, no capsule: a 44px hit area around a 20px icon.
const TRACK = bannerTrack(BANNER_SLIDES)
// No scroll event for this long means the row has come to rest (the fallback where the browser has no \`scrollend\`).
const REST_MS = 140

const BTN = 'flex h-11 w-11 items-center justify-center text-white drop-shadow-[0_1px_3px_rgb(0,0,0,0.55)] transition-opacity duration-300 hover:opacity-80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-6px] focus-visible:outline-white motion-reduce:transition-none'

export default function RaayonitBanner() {
  const { t } = useLang()
  const railRef = useRef<HTMLUListElement>(null)
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const [held, setHeld] = useState(false)
  const [reduce, setReduce] = useState(false)
  const [hidden, setHidden] = useState(false)
  const total = BANNER_SLIDES.length
  const indexRef = useRef(0)
  const restTimer = useRef<number | undefined>(undefined)
  // The slot an arrow, a dot or the timer is paging to: until it lands (or a finger takes over) the dot already shows its slide, and the scroll
  // events of the smooth scroll in between don't move it back and forth.
  const target = useRef<number | null>(null)

  useEffect(() => {
    const q = window.matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => setReduce(q.matches)
    sync()
    q.addEventListener('change', sync)
    return () => q.removeEventListener('change', sync)
  }, [])

  useEffect(() => {
    const sync = () => setHidden(document.hidden)
    sync()
    document.addEventListener('visibilitychange', sync)
    return () => document.removeEventListener('visibilitychange', sync)
  }, [])
  useEffect(() => () => window.clearTimeout(restTimer.current), [])

  const showReal = useCallback((real: number) => {
    indexRef.current = real
    setIndex(real)
  }, [])

  /** Puts the row on a track slot: smooth unless told otherwise (or Reduce Motion is on), mirrored for a right-to-left row. */
  const scrollToPosition = useCallback((position: number, smooth: boolean) => {
    const el = railRef.current
    if (!el) return
    const rtl = getComputedStyle(el).direction === 'rtl'
    el.scrollTo({ left: scrollOffsetFor(position, el.clientWidth, rtl), behavior: smooth && !reduce ? 'smooth' : 'instant' })
  }, [reduce])

  // At rest on a clone: jump to the real slide it copies, with no animation (the same picture, so nothing visibly moves).
  const settle = useCallback(() => {
    window.clearTimeout(restTimer.current)
    target.current = null
    const el = railRef.current
    if (!el || el.clientWidth === 0) return
    const real = wrapPosition(positionAt(el.scrollLeft, el.clientWidth), total)
    if (real === null) return
    scrollToPosition(real, false)
    showReal(realIndexAt(real, total))
  }, [scrollToPosition, showReal, total])

  const goToPosition = useCallback((position: number) => {
    target.current = reduce ? null : position
    scrollToPosition(position, true)
    showReal(realIndexAt(position, total))
    if (reduce) settle()
  }, [reduce, scrollToPosition, settle, showReal, total])
  const goTo = useCallback((real: number) => goToPosition(trackPosition(real)), [goToPosition])

  // The first paint (and every new width) shows the current real slide, never the leading clone.
  useLayoutEffect(() => {
    const el = railRef.current
    if (!el) return
    const align = () => scrollToPosition(trackPosition(indexRef.current), false)
    align()
    const observer = new ResizeObserver(align)
    observer.observe(el)
    return () => observer.disconnect()
  }, [scrollToPosition])

  useEffect(() => {
    const el = railRef.current
    if (!el) return
    el.addEventListener('scrollend', settle)
    return () => el.removeEventListener('scrollend', settle)
  }, [settle])

  const onScroll = () => {
    const el = railRef.current
    if (!el || el.clientWidth === 0) return
    const real = realIndexAt(positionAt(el.scrollLeft, el.clientWidth), total)
    if (target.current === null && real !== indexRef.current) showReal(real)
    window.clearTimeout(restTimer.current)
    restTimer.current = window.setTimeout(settle, REST_MS)
  }

  useEffect(() => {
    if (paused || held || reduce || hidden) return
    const id = window.setTimeout(() => goToPosition(forwardPosition(indexRef.current)), BANNER_INTERVAL_MS)
    return () => window.clearTimeout(id)
  }, [index, paused, held, reduce, hidden, goToPosition])

  return (
    <div
      role="region"
      aria-roledescription="carousel"
      aria-label={t('chains_banner_label')}
      className="relative mt-4"
      onPointerEnter={(e) => { if (e.pointerType === 'mouse') setHeld(true) }}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <ul ref={railRef} onScroll={onScroll} onPointerDown={() => { target.current = null }} onTouchStart={() => { target.current = null }} className="flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain rounded-3xl [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {TRACK.map(({ slide, real, clone }, i) => (
          // A clone is only on screen for the moment before the jump: hidden from screen readers and out of the tab order.
          <li key={`${slide.key}-${i}`} role={clone ? undefined : 'group'} aria-roledescription={clone ? undefined : 'slide'} aria-label={clone ? undefined : t('chains_banner_go').replace('{n}', String(real + 1)).replace('{total}', String(total))} aria-hidden={clone || real !== index || undefined} inert={clone || undefined} className="w-full shrink-0 snap-center">
            <Link href={RAAYONIT_HUB} tabIndex={!clone && real === index ? 0 : -1} className="group relative block h-[188px] w-full overflow-hidden rounded-3xl border border-slate-200/80 shadow-[0_8px_30px_rgb(0,0,0,0.06)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand sm:h-[216px] lg:h-[248px]">
              <img src={`/images/raayonit-banner/${slide.photo}.webp`} alt="" width={3000} height={1000} loading={real === 0 ? 'eager' : 'lazy'} decoding="async" draggable={false} className="absolute inset-0 h-full w-full object-cover transition-transform duration-700 motion-reduce:transition-none [@media(hover:hover)]:group-hover:scale-[1.03]" />
              <span aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-slate-950/55 via-slate-950/10 to-transparent sm:bg-gradient-to-r sm:from-slate-950/55 sm:via-slate-950/20 sm:to-transparent sm:rtl:bg-gradient-to-l" />
              <span className="absolute inset-x-0 bottom-0 flex flex-col items-start gap-1.5 p-5 pb-12 sm:inset-y-0 sm:max-w-[58%] sm:justify-center sm:p-9 sm:pb-9">
                <span className="text-balance text-xl font-extrabold leading-tight tracking-tight text-white drop-shadow-[0_1px_4px_rgb(0,0,0,0.35)] sm:text-3xl">{t(slide.key)}</span>
                <span className="inline-flex items-center gap-1 text-sm font-semibold text-white/95 underline-offset-4 group-hover:underline">
                  {t('chains_live_cta')}
                  <ChevronRight aria-hidden="true" className="h-4 w-4 rtl:-scale-x-100" strokeWidth={2} />
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <div className="pointer-events-none absolute inset-x-2 bottom-0 flex items-center justify-between">
        <div className="pointer-events-auto flex items-center">
          {BANNER_SLIDES.map((slide, i) => (
            <button key={slide.key} type="button" aria-label={t('chains_banner_go').replace('{n}', String(i + 1)).replace('{total}', String(total))} aria-current={i === index || undefined} onClick={() => goTo(i)} className="group/dot flex h-11 w-6 items-center justify-center focus-visible:outline-none">
              <span className={`h-1.5 rounded-full bg-white shadow-[0_1px_3px_rgb(0,0,0,0.4)] transition-all duration-300 group-focus-visible/dot:ring-2 group-focus-visible/dot:ring-white/80 group-focus-visible/dot:ring-offset-1 motion-reduce:transition-none ${i === index ? 'w-5 opacity-100' : 'w-1.5 opacity-60'}`} />
            </button>
          ))}
        </div>
        <div className="pointer-events-auto flex items-center">
          <button type="button" aria-label={t('chains_banner_prev')} onClick={() => goToPosition(backPosition(index))} className={`${BTN} hidden sm:flex`}>
            <ChevronLeft aria-hidden="true" className="h-5 w-5 rtl:-scale-x-100" strokeWidth={2} />
          </button>
          <button type="button" aria-label={t('chains_banner_next')} onClick={() => goToPosition(forwardPosition(index))} className={`${BTN} hidden sm:flex`}>
            <ChevronRight aria-hidden="true" className="h-5 w-5 rtl:-scale-x-100" strokeWidth={2} />
          </button>
          {!reduce && (
            <button type="button" aria-label={paused ? t('chains_banner_play') : t('chains_banner_pause')} aria-pressed={paused} onClick={() => setPaused((p) => !p)} className={BTN}>
              {paused ? <Play aria-hidden="true" className="h-[18px] w-[18px]" strokeWidth={2} /> : <Pause aria-hidden="true" className="h-[18px] w-[18px]" strokeWidth={2} />}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
