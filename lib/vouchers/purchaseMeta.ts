import { isolateLtr } from '@/lib/home/superShowcase'

/** When the voucher was bought, to the minute, in the reader's language: "16 Dec 2026, 14:32". */
export function formatPurchaseTime(date: Date, lang: string): string {
  try {
    return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : lang, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(date)
  } catch {
    return date.toLocaleString()
  }
}

/**
 * The line that tells two passes of the same value apart in My Pass (website and app): "#1042 · 16 Dec 2026, 14:32". The order
 * number is isolated left to right so Hebrew keeps the # in front. A voucher from before either was recorded shows what it has.
 */
export function purchaseMeta(voucher: { displayOrderNumber: string | null; takenAt: Date | null }, lang: string): string | null {
  const parts = [
    voucher.displayOrderNumber ? isolateLtr(voucher.displayOrderNumber) : null,
    voucher.takenAt ? formatPurchaseTime(voucher.takenAt, lang) : null,
  ].filter(Boolean)
  return parts.length > 0 ? parts.join(' · ') : null
}
