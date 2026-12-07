'use client'

import { Globe, Phone, PhoneCall } from 'lucide-react'
import { useLang } from '@/lib/i18n/useLang'
import { firstPhone, normalizeWebsiteUrl, RAAYONIT_BOOKING_LINE } from '@/lib/offers/contact'

// The business's own website and, for a single-location business, its phone: two quiet buttons under an offer's (or voucher's) header.
// Each shows only when the card has the field; the number is isolated left-to-right inside a right-to-left page.
// `raayonitBooking`: a hotel booked only through Raayonit. Its own number would send the guest the wrong way, so it gives way to one full-width
// button under the website: "Call Raayonit to book" over the reservations line and its extension (03-9223392 · ext. 4), dialled with the extension.
// Expo: landly-mobile/src/components/ContactActions.tsx.
export default function ContactActions({ websiteUrl, phone, className = '', stack = false, row = false, raayonitBooking = false }: { websiteUrl?: string; phone?: string; className?: string; stack?: boolean; row?: boolean; raayonitBooking?: boolean }) {
  const { t } = useLang()
  const site = normalizeWebsiteUrl(websiteUrl)
  const call = raayonitBooking ? null : firstPhone(phone)
  if (!site && !call && !raayonitBooking) return null
  // `stack`: a full-width, 52px row in a column (the offer page's and the voucher's action stack), the label centred.
  // `row`: the business card's two equal 44px buttons side by side (one alone takes the full width).
  const button = `${row ? 'flex min-h-11 min-w-0 flex-1 basis-0 justify-center rounded-xl !border-[#CBD5E1] [&>bdi]:truncate' : stack ? 'flex min-h-[52px] w-full justify-center rounded-2xl' : 'inline-flex min-h-11 rounded-[14px]'} items-center gap-2 border border-slate-200 bg-white px-3.5 text-sm font-bold text-brand transition-colors hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/20`
  const ext = t('phone_ext').replace('{ext}', RAAYONIT_BOOKING_LINE.ext)
  const booking = raayonitBooking && (
    <a href={RAAYONIT_BOOKING_LINE.href} aria-label={`${t('hotel_call_raayonit')}, ${RAAYONIT_BOOKING_LINE.display} · ${ext}`}
      className="flex min-h-[60px] w-full items-center gap-3 rounded-[14px] border border-[#BFD3F5] bg-brandTint px-3.5 py-2.5 text-start transition-colors hover:bg-brandLight focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/20">
      <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-brand">
        <PhoneCall className="h-[18px] w-[18px]" strokeWidth={1.75} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[15px] font-bold leading-5 text-brand">{t('hotel_call_raayonit')}</span>
        <span className="truncate text-[13px] leading-[18px] text-slate-500"><bdi dir="ltr">{RAAYONIT_BOOKING_LINE.display}</bdi> · {ext}</span>
      </span>
    </a>
  )
  if (!site && !call) return <div className={`w-full ${className}`}>{booking}</div>
  const list = (
    <div className={`${row ? 'flex w-full gap-2.5' : stack ? 'flex flex-col gap-3' : 'flex flex-wrap gap-2.5'} ${booking ? '' : className}`}>
      {site && (
        <a href={site} target="_blank" rel="noopener noreferrer" aria-label={t('offer_visit_website')} className={button}>
          <Globe aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
          {t('offer_visit_website')}
        </a>
      )}
      {call && (
        <a href={call.href} aria-label={`${t('offer_call')} ${call.display}`} className={button}>
          <Phone aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
          <bdi dir="ltr">{call.display}</bdi>
        </a>
      )}
    </div>
  )
  return booking ? <div className={`flex w-full flex-col gap-3 ${className}`}>{list}{booking}</div> : list
}
