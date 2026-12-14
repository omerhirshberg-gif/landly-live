'use client'

import { useRaayonitConfirmed } from '@/lib/flags/raayonitDisplayStore'
import type { FulfillmentType } from '@/lib/inventory/types'
import { voucherRuleKeys } from '@/lib/legal/voucherRules'
import { useLang } from '@/lib/i18n/useLang'

// The voucher type's conditions (lib/legal/voucherRules.ts), as in the Terms (app: VoucherRules.tsx).
export default function VoucherRules({ type, className = '' }: { type: FulfillmentType; className?: string }) {
  const { t } = useLang()
  const keys = voucherRuleKeys(type, useRaayonitConfirmed())
  return (
    <div className={`space-y-2 ${className}`}>
      <h3 className="text-sm font-bold text-ink">{t('voucher_conditions_title')}</h3>
      {keys.map((key) => (
        <p key={key} className="text-[13px] leading-5 text-body">{t(key)}</p>
      ))}
    </div>
  )
}
