// Every price in the app is ILS today (offers, orders) — kept as a tiny
// standalone helper (previously lived in the now-deleted lib/plans.ts) so
// nothing here is coupled to subscriptions or any other pricing concept.
export function formatPrice(amount: number): string {
  // Agorot always show as two digits ("₪4.50"), whole shekels none.
  return `₪${Number.isInteger(amount) ? amount : amount.toFixed(2)}`
}

// A shekel amount in the reader's language: "₪1,250" in English, "1,250 ₪"
// in Hebrew, "1 250 ₪" in French. narrowSymbol keeps it "₪" everywhere
// (Spanish would otherwise write "ILS"). Its spaces are non-breaking, so the
// number and the symbol never split across lines.
export function formatSavings(amount: number, lang: string): string {
  return new Intl.NumberFormat(lang, { style: 'currency', currency: 'ILS', currencyDisplay: 'narrowSymbol', maximumFractionDigits: 0 }).format(amount)
}

// When a voucher was redeemed, in the reader's language: "17 Oct 2026",
// "17 באוק׳ 2026". Engines without full Intl (some Hermes builds) fall back
// to the platform's own date string.
export function formatRedeemedDate(date: Date, lang: string): string {
  try {
    return new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', year: 'numeric' }).format(date)
  } catch {
    return date.toLocaleDateString()
  }
}

// A voucher's validity date, spelled out in the reader's language: "April 16,
// 2027", "16 באפריל 2027". Same Hermes fallback as formatRedeemedDate.
export function formatLongDate(date: Date, lang: string): string {
  try {
    return new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'long', year: 'numeric' }).format(date)
  } catch {
    return date.toLocaleDateString()
  }
}

/** The difference between two prices, computed in agorot so 100 - 79.9 is 20.1, not 20.099999. */
export function priceDifference(original: number, paid: number): number {
  return (Math.round(original * 100) - Math.round(paid * 100)) / 100
}

/** 17.11.2031: a voucher's validity as plain digits, for showing in its own left-to-right run (<bdi dir="ltr"> / writingDirection: 'ltr'). */
export function formatNumericDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()}`
}
