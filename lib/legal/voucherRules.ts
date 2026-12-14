import type { FulfillmentType } from '@/lib/inventory/types'
import type { TranslationKey } from '@/lib/i18n/translations'

// Each voucher type's operating rules, one list for Terms sections 9 and 10 and the disclosure on checkout, the pass and
// the order email. `named` (useRaayonitConfirmed, or the server flag) picks the wording that names the multi-chain
// partner; otherwise neutral. Neither list says who issues a tax invoice (to be confirmed with the accountant).
export function voucherRuleKeys(type: FulfillmentType, named: boolean): TranslationKey[] {
  if (type !== 'raayonit_pool') return ['terms_p10a', 'terms_p10b', 'terms_p9f']
  return [named ? 'terms_p9a' : 'terms_p9a_neutral', 'terms_p9b', named ? 'terms_p9c' : 'terms_p9c_neutral', 'terms_p9d', 'terms_p9f', 'terms_p9e']
}
