'use client'

import { useState } from 'react'
import { useLang } from '@/lib/i18n/useLang'
import { useVouchers } from '@/lib/firebase/VouchersProvider'
import { localizedBusinessName } from '@/lib/business/businessText'
import { formatPrice } from '@/lib/format'
import { cancellationWindow } from '@/lib/vouchers/cancellation'

// On the account-deletion form: the passes that can still be cancelled for a refund (app: CancellableVouchers.tsx).
export default function CancellableVouchers() {
  const { t, lang } = useLang()
  const { active } = useVouchers()
  const [now] = useState(Date.now)
  const open = (active ?? []).filter((v) => cancellationWindow(v, now) !== null)
  if (open.length === 0) return null
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-4">
      <h2 className="text-sm font-bold text-ink">{t('del_cancellable_title')}</h2>
      <p className="mt-1 text-meta text-body">{t('del_cancellable_body')}</p>
      <ul className="mt-2 divide-y divide-slate-100">
        {open.map((voucher) => (
          <li key={voucher.id}>
            <a href={`/member/vouchers/${encodeURIComponent(voucher.id)}/cancel`} className="flex min-h-11 items-center justify-between gap-2 py-2 text-sm font-semibold text-brand hover:underline">
              <span dir="auto">{localizedBusinessName(voucher, lang).text}</span>
              <bdi dir="ltr" className="tabular-nums">{formatPrice(voucher.amountAgorot! / 100)}</bdi>
            </a>
          </li>
        ))}
      </ul>
    </div>
  )
}
