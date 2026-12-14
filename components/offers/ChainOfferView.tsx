'use client'

import BrandMedia from '@/components/ui/BrandMedia'
import { useMemo, useRef, type ReactNode } from 'react'
import Link from 'next/link'
import { ChevronRight, Ticket } from 'lucide-react'
import Navbar from '@/components/layout/Navbar'
import BackButton from '@/components/navigation/BackButton'
import OfferTags from '@/components/discover/OfferTags'
import ContactActions from '@/components/offers/ContactActions'
import RedemptionBadge from '@/components/offers/RedemptionBadge'
import { kashrutIsShort } from '@/lib/offers/kosher'
import HowToRedeem from '@/components/offers/HowToRedeem'
import BrandStrip from '@/components/offers/BrandStrip'
import BranchStrip from '@/components/offers/BranchStrip'
import RaayonitChainNotes from '@/components/raayonit/RaayonitChainNotes'
import { ParticipatingChains, RedemptionGuide } from '@/components/discover/PerkReach'
import { useAuth } from '@/lib/firebase/useAuth'
import type { OfferDocument } from '@/lib/firebase/offers'
import { useLang } from '@/lib/i18n/useLang'
import { useLocalizedContent } from '@/lib/i18n/useLocalizedContent'
import { useRaayonitDisplay } from '@/lib/flags/raayonitDisplayStore'
import { isolateLtr } from '@/lib/home/superShowcase'
import { chainLayout } from '@/lib/offers/chainLayout'
import { firstPhone, normalizeWebsiteUrl } from '@/lib/offers/contact'
import { isFlagship } from '@/lib/offers/discoverTab'
import { KashrutStatus } from './KashrutStatus'
import { raayonitCategoryName, raayonitCategoryOf } from '@/lib/offers/raayonitCategories'
import { logoOnlyHero } from '@/lib/offers/logoOnly'
import { locationNoticeKind } from '@/lib/offers/locationVisibility'
import { RAAYONIT_CARD_PAGE, RAAYONIT_HUB } from '@/lib/offers/offerRoutes'
import { distinctDescription, offerTextSources } from '@/lib/offers/offerText'
import { raayonitStartPrice } from '@/lib/offers/raayonitStartPrice'
import { roundedCount } from '@/lib/offers/raayonitPreview'
import { useChainBrands } from '@/lib/offers/useChainBrands'
import { useOffers } from '@/lib/offers/useOffers'
import { RAAYONIT_LOGO_PATH } from '@/lib/payments/issuer'
import { useFitWrappedLine } from '@/lib/layout/fitWrappedLine'

// A participating Raayonit chain's page (native: landly-mobile/src/components/ChainOfferView.tsx). It is not a voucher for this one store: no
// price, no discount, no denomination picker and no store-specific Buy. It names the venue, says it accepts the Raayonit Card and sends the
// visitor to the card's own page (/raayonit). A centred max-w-5xl column: the venue header card, then the participating branches beside "About the business"
// (from lg; either alone spans the row), then the full-width how-to-redeem card (steps | terms). The sticky bar below lg carries the same action.
export default function ChainOfferView({ offer, hint }: { offer: OfferDocument; hint?: ReactNode }) {
  const { t, lang } = useLang()
  const { user } = useAuth()
  const display = useRaayonitDisplay()
  const { offers: all } = useOffers()
  const content = useLocalizedContent(offerTextSources(offer), offer.translations, lang)
  const nameContent = useLocalizedContent({ businessName: offer.businessName ?? '' }, offer.businessTranslations, lang)
  const chainSubject = useMemo(() => ({ offerId: offer.id, perkScope: offer.perkScope, participatingChains: offer.participatingChains, allLiveBrands: true }), [offer])
  const liveBrands = useChainBrands(chainSubject)
  const chainBrands = offer.brandIndex?.length ? offer.brandIndex : liveBrands

  const flagship = useMemo(() => (all ?? []).find(isFlagship) ?? null, [all])
  const total = useMemo(() => roundedCount((all ?? []).filter((o) => o.fulfillmentType === 'raayonit_pool' && !isFlagship(o)).length), [all])
  const price = raayonitStartPrice(flagship)
  const priceText = isolateLtr(`₪${price}`)
  const cta = t('chain_card_cta').replace('{price}', priceText)
  const seeAll = t('chain_all_chains').replace('{count}+', isolateLtr(`${total}+`))

  const name = nameContent.text('businessName')
  const description = content.text('description')
  const descriptionText = distinctDescription(content.text('title').text, description.text)
  const instructions = content.text('redemptionInstructions')
  const terms = content.text('redemptionTerms')
  const hero = logoOnlyHero(offer)
  const photo = offer.logoKind === 'photo'
  const logoSrc = hero?.kind === 'brand' ? hero.logoUrl : offer.imageUrl || RAAYONIT_LOGO_PATH

  // A hotel booked only through Raayonit shows Raayonit's reservations line in place of its own number.
  const raayonitBooking = offer.bookingChannel === 'raayonit'
  // One row with a hairline between the two when it fits: a short kashrut label, or from 640px. A longer one on a phone takes its own centred line.
  const short = kashrutIsShort(offer)
  const contact = !!normalizeWebsiteUrl(offer.websiteUrl) || raayonitBooking || !!firstPhone(offer.contactPhone)
  const noticeKind = locationNoticeKind(offer)
  const hasBranches = !!offer.branches?.length
  const hasList = hasBranches || noticeKind === 'chains' || noticeKind === 'stores' || (offer.perkScope === 'multi_chain' && chainBrands.length > 0)

  const layout = chainLayout({ hasList, hasAbout: !!descriptionText, hasTerms: !!terms.text })

  const ctaClass = 'ds-btn ds-btn-primary ds-btn-wrap w-full lg:h-[52px] lg:rounded-xl lg:text-base lg:font-bold'
  return (
    <>
      <Navbar />
      <main className="member-canvas below-header">
        <div className="mx-auto w-full max-w-5xl px-4 pb-28 pt-4 sm:px-6 lg:px-8 lg:pb-14 lg:pt-8">
          {hint}
          <BackButton fallback={user ? '/' : '/categories'} contextLabel className="mb-4" />

          {/* The venue card: its picture across the top, then three quiet bands under it: who it is (category, name), what holds here (the card it
              accepts, its kashrut) as two icon rows, and how to reach it (two equal 44px buttons) after a hairline. One muted footnote closes it:
              where else the card works and who issues it. Expo: landly-mobile/src/components/ChainOfferView.tsx. */}
          <header className="flex flex-col items-stretch gap-4 rounded-3xl border border-slate-200/80 bg-white p-5 text-center shadow-[0_8px_30px_rgb(0,0,0,0.04)] sm:p-6">
            {/* The hero picture across the card's whole width: 16:9 on a phone, 256px tall from 640px and 320px from 1024px. Its frame is sized
                before the image loads (no layout shift). A venue photo fills it; a logo sits whole over its own soft blurred wash (BrandMedia). */}
            <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-slate-200/80 bg-[#EEF2F7] sm:aspect-auto sm:h-64 lg:h-80">
              <BrandMedia src={logoSrc} alt={name.text} cover={photo} inset="p-6 sm:p-8" eager />
              {/* How it is redeemed, pinned to the picture's top-start corner (left in English, right in Hebrew); the line under it keeps the category only. */}
              <RedemptionBadge method={offer.redemptionMethod} modes={offer.redemptionModes} bookingChannel={offer.bookingChannel} />
            </div>
            <div className="flex min-w-0 flex-col items-center gap-0.5">
              <OfferTags categoryName={raayonitCategoryName(raayonitCategoryOf(offer), lang)} category={offer.category} method={offer.redemptionMethod} modes={offer.redemptionModes} bookingChannel={offer.bookingChannel} showMethod={false} className="max-w-full justify-center" />
              <h1 className="max-w-3xl break-words text-2xl font-extrabold leading-[30px] tracking-tight text-ink sm:text-3xl sm:leading-9"><bdi lang={name.lang ?? undefined} dir="auto">{name.text}</bdi></h1>
            </div>
            {/* One centred metadata row under the title: the card it accepts, then (a hairline between them) its kashrut ("Kosher Mehadrin",
                "Kosher Mehadrin 7 · Kosher 1 · of 8 branches"); a long kashrut line wraps under it as a whole. */}
            <div className={`flex items-center justify-center ${short ? 'flex-row flex-wrap gap-x-2.5 gap-y-1' : 'flex-col gap-1.5 sm:flex-row sm:flex-wrap sm:gap-x-2.5 sm:gap-y-1'}`}>
              <p className="flex max-w-full items-center gap-1.5 text-sm font-semibold leading-5 text-brand"><Ticket aria-hidden="true" className="h-4 w-4 shrink-0" strokeWidth={1.75} />{t('businesses_accepts')}</p>
              {(offer.kosherBranchCount ?? 0) > 0 && <span aria-hidden="true" className={`h-3.5 w-px bg-slate-300 ${short ? '' : 'hidden sm:block'}`} />}
              <KashrutStatus offer={offer} inline className="max-w-full items-start gap-1.5 [&>p]:text-[13px] sm:[&>p]:text-sm" />
            </div>
            {contact && <hr className="border-0 border-t border-slate-200" />}
            {contact && <ContactActions websiteUrl={offer.websiteUrl} phone={offer.contactPhone} raayonitBooking={raayonitBooking} row className="mx-auto max-w-md" />}
            <div className="mx-auto hidden w-full max-w-md lg:block">
              <Link href={RAAYONIT_CARD_PAGE} className={ctaClass}><span>{cta}</span></Link>
            </div>
            <IssuerNote show={display} total={total} className={contact ? '' : 'border-t border-slate-200 pt-4'} />
          </header>

          <RaayonitChainNotes offer={offer} className="mt-6" />

          {/* One order on every chain page: business info and locations (the store list beside "About the business"; whichever exists alone spans the row,
              neither leaves no gap), then the full-width redeem card (steps | terms, or the steps alone when there are no terms). */}
          <div data-chain-layout="" className="mt-6 space-y-6 lg:mt-8">
            {layout.info !== 'none' && (
              <div data-chain-row="info" className={`space-y-6 lg:space-y-0 ${layout.info === 'pair' ? 'lg:grid lg:grid-cols-2 lg:items-stretch lg:gap-8' : ''}`}>
                {hasList && (
                  <section aria-labelledby="chain-branches-title" className="min-w-0 rounded-3xl border border-slate-200/80 bg-white p-4 sm:p-6">
                    <h2 id="chain-branches-title" className="mb-4 text-lg font-extrabold tracking-tight text-ink">{t(noticeKind === 'chains' ? 'perk_chains_title' : 'perk_stores_title')}</h2>
                    {offer.perkScope === 'multi_chain' && chainBrands.length > 0 ? (
                      <div className="space-y-4"><BrandStrip entries={chainBrands} /><RedemptionGuide offer={offer} /></div>
                    ) : hasBranches ? (
                      <BranchStrip branches={offer.branches!} brand={offer.brandName || offer.businessName || null} showChannel={offer.bookingChannel === 'mixed'} />
                    ) : (
                      <ParticipatingChains offer={offer} />
                    )}
                  </section>
                )}
                {!!descriptionText && (
                  <section aria-labelledby="chain-about-title" className="min-w-0 rounded-3xl border border-slate-200/80 bg-white p-4 sm:p-6">
                    <h2 id="chain-about-title" className="mb-3 text-lg font-extrabold tracking-tight text-ink">{t('offer_about_title')}</h2>
                    <p className="whitespace-pre-line text-copy leading-relaxed text-body" lang={description.lang ?? undefined} dir="auto">{descriptionText}</p>
                  </section>
                )}
              </div>
            )}
            <HowToRedeem method={offer.redemptionMethod} bookingChannel={offer.bookingChannel} instructions={instructions.text} instructionsLang={instructions.lang} terms={terms.text} termsLang={terms.lang} codeOnly variant="split" />
          </div>
          <Link href={RAAYONIT_HUB} className="group mt-6 flex min-h-11 items-center gap-1 text-sm font-bold text-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
            <span>{seeAll}</span>
            <ChevronRight aria-hidden="true" className="h-4 w-4 rtl:-scale-x-100" strokeWidth={2} />
          </Link>
        </div>

        {/* Phones and tablets: the action sticks to the foot of the screen (floating buttons rise above it). */}
        <div data-floating-clearance="" className="sticky bottom-0 z-10 border-t border-slate-100 bg-white/95 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-md sm:px-6 lg:hidden">
          <Link href={RAAYONIT_CARD_PAGE} className={ctaClass}><span>{cta}</span></Link>
        </div>
      </main>
    </>
  )
}

// The header's one footnote: where else the card works, then "Issued by Raayonit Ltd.", with the partner's logo, which appears only once its
// written approval is switched on. The logo and the words are one centred group: each half keeps its words together, so a narrow screen breaks
// only between the two, the dot then vanishes, and the text narrows to its widest line so the logo stays beside it (lib/layout/fitWrappedLine.ts).
const nbsp = (s: string) => s.replace(/ /g, '\u00a0')

function IssuerNote({ show, total, className = '' }: { show: boolean; total: number; className?: string }) {
  const { t } = useLang()
  const [before = '', after = ''] = t('chain_card_note_short').split('{count}+')
  const issuedBy = t('chain_issued_by')
  const label = `${before}${total}+${after} · ${issuedBy}`
  const textRef = useRef<HTMLParagraphElement>(null)
  useFitWrappedLine(textRef, label)
  return (
    <div className={`flex items-center justify-center gap-2 text-xs leading-4 text-muted ${className}`}>
      {show && (
        <span aria-hidden="true" className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] border border-slate-200 bg-white">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={RAAYONIT_LOGO_PATH} alt="" width={9} height={16} className="h-4 w-auto" />
        </span>
      )}
      <p ref={textRef} className="min-w-0 text-start">
        {nbsp(before)}<bdi dir="ltr">{total}+</bdi>{nbsp(after)}<span>{'\u00a0·'}</span>{' '}{nbsp(issuedBy)}
      </p>
    </div>
  )
}
