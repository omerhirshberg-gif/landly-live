import { translations, type Lang, type TranslationKey } from '../i18n/translations'

// What each push says, in the device's language. A notification shows on the lock screen, so none of these carries a
// voucher code, an amount, a business or a member's name.
export type PushEvent = 'voucher_ready' | 'voucher_expiring_30' | 'voucher_expiring_7' | 'test'

const COPY: Record<PushEvent, { title: TranslationKey; body: TranslationKey }> = {
  voucher_ready: { title: 'push_voucher_ready_title', body: 'push_voucher_ready_body' },
  voucher_expiring_30: { title: 'push_voucher_expiring_30_title', body: 'push_voucher_expiring_body' },
  voucher_expiring_7: { title: 'push_voucher_expiring_7_title', body: 'push_voucher_expiring_body' },
  test: { title: 'push_test_title', body: 'push_test_body' },
}

export function pushCopy(event: PushEvent, lang: Lang): { title: string; body: string } {
  const t = translations[lang] ?? translations.en
  return { title: t[COPY[event].title], body: t[COPY[event].body] }
}

const PATH = /^\/member(?:\/vouchers\/[A-Za-z0-9_%~.-]{1,512})?$/

/** The only places a notification tap may open: the member's vouchers. Anything else is refused. */
export function isPushPath(value: unknown): value is string {
  return typeof value === 'string' && PATH.test(value) && !/\/\.{1,2}$/.test(value)
}

export function voucherPushPath(voucherId: string): string {
  return `/member/vouchers/${encodeURIComponent(voucherId)}`
}
