'use client'

import type { VoucherDisplayState } from '@/lib/vouchers/status'
import type { TranslationKey } from '@/lib/i18n/translations'
import { useLang } from '@/lib/i18n/useLang'

export const VOUCHER_STATE_KEYS: Record<VoucherDisplayState, TranslationKey> = {
  active: 'voucher_status_active',
  redeemed: 'voucher_status_redeemed',
  cancelled: 'voucher_status_cancelled',
  refunded: 'voucher_status_refunded',
  expired: 'voucher_status_expired',
}

// A voucher's state in words, never colour alone (app: VoucherStatusBadge.tsx).
export default function VoucherStatusBadge({ state }: { state: VoucherDisplayState }) {
  const { t } = useLang()
  return (
    <span className={`inline-block rounded-md px-2 py-0.5 text-xs font-bold ${state === 'expired' ? 'bg-red-50 text-red-700' : 'bg-slate-100 text-slate-700'}`}>
      {t(VOUCHER_STATE_KEYS[state])}
    </span>
  )
}
