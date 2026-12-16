'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Check, ChevronDown } from 'lucide-react'
import type { OfferDocument } from '@/lib/firebase/offers'
import { isolateLtr, type ShowcaseCard } from '@/lib/home/superShowcase'
import { BADGE_SEPARATOR, fitBadge } from '@/lib/offers/badgeFit'
import { useLang } from '@/lib/i18n/useLang'
import { RAAYONIT_LOGO_PATH } from '@/lib/payments/issuer'
import { useRaayonitDisplay } from '@/lib/flags/raayonitDisplayStore'
import ComingSoonNotice from './ComingSoonNotice'
import FlagshipCta from './FlagshipCta'
import LaunchPriceNote from '@/components/raayonit/LaunchPriceNote'
import { useFlagshipPurchase } from './useFlagshipPurchase'
import { ARCH, ARROW, EMBLEM_VIEWBOX, STAR } from '@/lib/brand/emblemPaths'

// The flagship product of "Our Products" (native: landly-mobile/src/components/RaayonitHero.tsx): a royal-blue club card
// (GoLandly, Raayonit Card, "Issued by Raayonit Ltd."), three equal-height denomination tiles read from the live offer (89 / 132 / 174, the 200 value pre-selected as "Best value", when
// none are configured), a one-line validity note, the primary "Details & Purchase" link and one collapsed row for the full rules.
export default function RaayonitHero({ offer, buy = false, step = 'hub' }: { offer: OfferDocument | null; buy?: boolean; /** 'hub': the action opens the details page. 'details': the action continues to checkout and the rules fold is left out (the page shows them). */ step?: 'hub' | 'details' }) {
  const { t } = useLang()
  const [open, setOpen] = useState(false)
  const purchase = useFlagshipPurchase(offer)
  const { cards, selectedPool } = purchase
  // On the hub (`buy`) a tile selects its value and the action goes straight to checkout; elsewhere the whole card opens the hub.
  return (
    <section aria-label={t('products_card_name')} className="w-full min-w-0 overflow-hidden rounded-3xl border border-slate-200/80 bg-white p-4 shadow-[0_8px_30px_rgb(0,0,0,0.04)] sm:p-6 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start lg:gap-8">
      <ClubCard />
      <div className="mt-5 min-w-0 lg:mt-0 lg:flex lg:flex-col lg:justify-center">
        {step === 'details' && <h2 id="raayonit-choose" className="mb-3 text-lg font-extrabold tracking-tight text-ink sm:text-xl">{t('raayonit_choose_value')}</h2>}
        <div role={buy && step === 'details' ? 'radiogroup' : undefined} aria-labelledby={buy && step === 'details' ? 'raayonit-choose' : undefined} className="grid grid-cols-3 items-stretch gap-2 sm:gap-3">
          {cards.map((c) => <ValueCard key={c.pool} card={c} href={buy ? null : '/raayonit'} selected={buy && step === 'details' && c.pool === selectedPool} onSelect={buy && step === 'details' ? () => purchase.select(c.pool) : undefined} />)}
        </div>
        <LaunchPriceNote />
        {purchase.block === 'comingSoon' && <ComingSoonNotice className="mt-4" />}
        {buy ? (
          <FlagshipCta to={step === 'details' ? 'checkout' : 'details'} purchase={purchase} className="mt-4 flex min-h-12 w-full items-center justify-center rounded-2xl bg-brand px-4 text-[15px] font-bold text-white transition-all duration-300 hover:-translate-y-0.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand" />
        ) : (
          <Link href="/raayonit" className="mt-4 flex min-h-12 w-full items-center justify-center rounded-2xl bg-brand px-4 text-[15px] font-bold text-white transition-all duration-300 hover:-translate-y-0.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
            {t('products_cta')}
          </Link>
        )}
        {step === 'hub' && <button type="button" aria-expanded={open} aria-controls="raayonit-rules" onClick={() => setOpen(!open)} className="mt-3 flex min-h-11 w-full items-center justify-between gap-2 rounded-2xl bg-brandTint px-3.5 text-start text-[13.5px] font-bold text-brand">
          <span>{t('raayonit_rules_title')}</span>
          <ChevronDown aria-hidden="true" className={`h-[18px] w-[18px] shrink-0 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} strokeWidth={2} />
        </button>}
        {step === 'hub' && open && (
          <div id="raayonit-rules" className="space-y-2.5 px-1 pt-3 text-[13px] leading-5 text-body">
            <p>{t('raayonit_flagship_desc')}</p>
            <p>{t('raayonit_hotel_notice')}</p>
          </div>
        )}
      </div>
    </section>
  )
}

// The club card graphic, a co-branded gift card laid out left to right like a physical one: the GoLandly emblem and wordmark with the
// Raayonit logo in a white badge on top, the product name in the middle, the issuer line under a hairline at the bottom.
function WhiteEmblem() {
  return (
    <svg viewBox={`0 0 ${EMBLEM_VIEWBOX.width} ${EMBLEM_VIEWBOX.height}`} className="h-8 w-auto sm:h-10" aria-hidden="true" focusable="false">
      {[STAR, ARCH, ARROW].map((part, i) => (
        <g key={i}>
          <path d={part.light} fill="#fff" fillRule="evenodd" />
          <path d={part.dark} fill="rgba(255,255,255,0.72)" fillRule="evenodd" />
        </g>
      ))}
    </svg>
  )
}

export function ClubCard() {
  const { t } = useLang()
  const display = useRaayonitDisplay()
  return (
    <div dir="ltr" role="img" aria-label={`GoLandly, ${t('products_card_name')}, ${t('products_issued_line')}`}
      className="relative flex h-full min-h-[250px] w-full min-w-0 max-w-full flex-col justify-between overflow-hidden rounded-[22px] bg-gradient-to-br from-blue-700 to-[#0B2A8F] px-5 py-5 text-white shadow-[0_8px_30px_rgb(29,78,216,0.25)] sm:p-7 lg:min-h-[300px]">
      <span aria-hidden="true" className="pointer-events-none absolute -end-8 -top-16 h-[340px] w-[120px] rotate-[24deg] bg-white/[0.07] rtl:-rotate-[24deg]" />
      <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-[84px] h-px bg-white/20 sm:top-[100px]" />
      <div aria-hidden="true" className="relative flex items-center justify-between">
        <span className="flex min-w-0 shrink items-center gap-2">
          <WhiteEmblem />
          <span className="text-xl font-black tracking-tight sm:text-2xl">GoLandly</span>
        </span>
        {display && (
          <span className="flex h-12 items-center rounded-xl bg-white px-2.5 shadow-sm sm:h-14 sm:px-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={RAAYONIT_LOGO_PATH} alt="" width={20} height={34} className="h-10 w-auto sm:h-12" />
          </span>
        )}
      </div>
      <div aria-hidden="true" className="relative">
        <p className="truncate text-[32px] font-extrabold tracking-tight sm:text-4xl">{t('products_card_name')}</p>
        <p className="mt-1 line-clamp-2 min-w-0 break-words text-sm text-white/80 sm:text-[15px]">{t('products_card_tagline')}</p>
      </div>
      <div aria-hidden="true" className="relative">
        <div className="mb-2 h-px bg-white/35" />
        <p className="line-clamp-2 min-w-0 break-words text-left text-xs leading-4 text-white/85 sm:text-[13px]">{t('products_issued_line')}</p>
      </div>
    </div>
  )
}

// A line of the best-value label; the percent keeps its digits left to right inside Hebrew.
function BestLine({ text, percent }: { text: string; percent: string }) {
  const [before, after] = text.split('{percent}')
  if (after === undefined) return <>{text}</>
  return <>{before}<bdi dir="ltr">{percent}</bdi>{after}</>
}

// The strip across the foot of the best tile. Hidden copies of the label and of its two halves are measured at full size, and
// fitBadge picks one line (shrunk if needed) or two, again whenever the tile or the font changes.
function BestStrip({ percent, onSplit }: { percent: string; onSplit: (split: boolean) => void }) {
  const { t } = useLang()
  const label = t('raayonit_best_value')
  const strip = useRef<HTMLSpanElement>(null)
  const probe = useRef<HTMLSpanElement>(null)
  const [fit, setFit] = useState({ split: false, scale: 1 })
  useEffect(() => {
    const box = strip.current
    const copies = probe.current
    if (!box || !copies) return
    const measure = () => {
      const style = getComputedStyle(box)
      const room = box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
      const [full = 0, ...parts] = [...copies.children].map((copy) => Math.ceil(copy.getBoundingClientRect().width))
      const next = fitBadge(room, full, parts)
      setFit((now) => (now.split === next.split && now.scale === next.scale ? now : next))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    for (const copy of copies.children) observer.observe(copy)
    return () => observer.disconnect()
  }, [label])
  useEffect(() => onSplit(fit.split), [fit.split, onSplit])
  const parts = label.split(BADGE_SEPARATOR)
  return (
    <span ref={strip} data-best-strip="" className="absolute inset-x-0 bottom-0 flex flex-col items-center overflow-hidden whitespace-nowrap bg-brand px-1.5 py-[3px] text-[10px] font-bold leading-[1.3] tracking-tight text-white sm:text-xs">
      <span ref={probe} aria-hidden="true" className="pointer-events-none invisible absolute start-0 top-0 flex flex-col items-start">
        {[label, ...parts].map((text) => <span key={text}><BestLine text={text} percent={percent} /></span>)}
      </span>
      {(fit.split ? parts : [label]).map((text) => (
        <span key={text} data-best-line="" style={fit.scale < 1 ? { fontSize: `${Math.floor(fit.scale * 1000) / 1000}em` } : undefined}><BestLine text={text} percent={percent} /></span>
      ))}
    </span>
  )
}

function ValueCard({ card, href, selected, onSelect }: { card: ShowcaseCard; href: string | null; selected: boolean; onSelect?: () => void }) {
  const { t } = useLang()
  const [twoLines, setTwoLines] = useState(false)
  const worth = t('products_worth').replace('{value}', isolateLtr(`₪${card.value}`))
  // A tile is a price card: the discount on a green ribbon across the start corner, the price, what the card is worth and what you save. On the hub they only
  // show the ladder (the best value is emphasised); on the details page they are the value choice.
  const emphasis = selected || (!onSelect && !href && card.best)
  const cls = `relative flex min-h-[148px] min-w-0 flex-col items-center justify-center gap-1 overflow-hidden rounded-2xl border px-1.5 pt-9 ${twoLines ? 'pb-10' : 'pb-4'} text-center shadow-[0_6px_20px_rgba(15,23,42,0.06)] transition-all duration-300 sm:px-3 ${emphasis ? 'border-brand bg-gradient-to-b from-brandTint to-white ring-2 ring-brand/25' : 'border-slate-200/80 bg-white'}`
  const body = (
    <>
      <span aria-hidden="true" className="pointer-events-none absolute -start-9 top-3.5 w-[112px] -rotate-45 bg-gradient-to-r from-emerald-500 to-green-600 py-[3px] text-center text-[11px] font-extrabold leading-4 text-white shadow-sm rtl:rotate-45">
        <bdi dir="ltr" className="tabular-nums">{`-${card.discountPercent}%`}</bdi>
      </span>
      <bdi dir="ltr" className="text-[28px] font-extrabold leading-none tracking-tight tabular-nums text-ink sm:text-[32px]">{`₪${card.price}`}</bdi>
      <span className="text-xs font-medium text-slate-500">{worth}</span>
      {card.save > 0 && <span className="mt-0.5 rounded-full bg-green-50 px-2 py-0.5 text-[11px] font-semibold text-green-700">{t('super_card_save').replace('{amount}', isolateLtr(`₪${card.save}`))}</span>}
      {selected && <span aria-hidden="true" className="absolute end-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-brand text-white shadow-sm"><Check className="h-3.5 w-3.5" strokeWidth={3} /></span>}
      {card.best && <BestStrip percent={`${card.discountPercent}%`} onSplit={setTwoLines} />}
    </>
  )
  const label = `${isolateLtr(`₪${card.price}`)}, ${worth}`
  if (onSelect) {
    return (
      <button type="button" role="radio" aria-checked={selected} aria-label={label} onClick={onSelect} className={`${cls} hover:-translate-y-0.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand`}>{body}</button>
    )
  }
  return href ? (
    <Link href={href} aria-label={label} className={`${cls} hover:-translate-y-0.5`}>{body}</Link>
  ) : (
    <div className={cls}>{body}</div>
  )
}
