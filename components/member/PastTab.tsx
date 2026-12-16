'use client'

import { useState } from 'react'
import { Receipt } from 'lucide-react'
import { useLang } from '@/lib/i18n/useLang'
import { localizeText } from '@/lib/i18n/contentTranslation'
import { localizedBusinessName } from '@/lib/business/businessText'
import { superTavHeadline } from '@/lib/offers/superTav'
import { formatNumericDate } from '@/lib/format'
import { purchaseMeta } from '@/lib/vouchers/purchaseMeta'
import { voucherDisplayState } from '@/lib/vouchers/status'
import type { VoucherDocument } from '@/lib/firebase/vouchers'
import { VoucherListSkeleton } from '@/components/ui/Skeleton'
import VoucherStatusBadge from './VoucherStatusBadge'
import VoucherThumb from './VoucherThumb'

type PastVoucher = VoucherDocument & { id: string }

// Past on /member: expired, cancelled and refunded passes, each opening its page (app: components/PastPass.tsx).
export default function PastTab({ vouchers }: { vouchers: PastVoucher[] | null }) {
  const { t, lang } = useLang()
  // Read once per mount, since render must stay pure.
  const [now] = useState(Date.now)

  if (vouchers === null) return <VoucherListSkeleton />

  if (vouchers.length === 0) {
    return (
      <div className="dash-empty-state">
        <Receipt aria-hidden="true" strokeWidth={1.75} />
        <div className="font-bold text-slate-700 text-base mb-1">{t('dash_past_empty_title')}</div>
        <p className="text-sm text-slate-500 max-w-xs">{t('dash_past_empty_sub')}</p>
      </div>
    )
  }

  return (
    <ul className="grid gap-4 fold:grid-cols-2">
      {vouchers.map((voucher) => {
        const headline = superTavHeadline(voucher, t('super_tav_headline'))
        const name = localizedBusinessName(voucher, lang).text
        return (
          <li key={voucher.id}>
            {/* A full page load: the voucher page runs without the third-party accessibility script. */}
            <a
              href={`/member/vouchers/${encodeURIComponent(voucher.id)}`}
              className="flex h-full items-start gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 transition-colors sm:gap-4 [@media(hover:hover)]:hover:bg-slate-50"
            >
              <div className="shrink-0">
                <VoucherThumb voucher={voucher} muted />
              </div>
              <div className="min-w-0 flex-1">
                <VoucherStatusBadge state={voucherDisplayState(voucher, now)} />
                <div className="mt-1.5 break-words text-base font-bold leading-snug text-slate-700" dir="auto">{headline || name}</div>
                <div className="mt-0.5 line-clamp-2 break-words text-sm leading-snug text-slate-500" dir="auto">
                  {headline ? name : localizeText(voucher.offerTitle, voucher.translations, lang, 'title').text}
                </div>
                {voucher.expiresAt && (
                  <div className="mt-2 text-meta text-slate-500">
                    {t('voucher_expiry_date').split('{date}')[0]}
                    <bdi dir="ltr">{formatNumericDate(voucher.expiresAt)}</bdi>
                    {t('voucher_expiry_date').split('{date}')[1]}
                  </div>
                )}
                {purchaseMeta(voucher, lang) && <p className="mt-1 text-xs tabular-nums text-slate-500">{purchaseMeta(voucher, lang)}</p>}
              </div>
            </a>
          </li>
        )
      })}
    </ul>
  )
}
