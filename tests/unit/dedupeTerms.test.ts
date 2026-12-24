import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { cleanTermsText, dedupeTerms, splitTermLine, termKey } from '@/lib/offers/dedupeTerms'
import { localizeText, type ContentTranslations } from '@/lib/i18n/contentTranslation'
import { termsLines } from '@/lib/inventory/raayonitTermsCleanup'

// offers/hjNv1kjYc2A8u6UQuXP7 (Pizza Agvania) on landly-dev, as stored: Raayonit's notes box joined two conditions on one line, and both repeat
// the lines above; the machine translations then called "תו" a voucher on one line and a token on the next.
const HE = '- התו אינו תקף לארוחות עסקיות ולמשלוחים.\n- התו אינו תקף למבצעים והנחות.\n- התו אינו תקף באילת.\n- התו אינו תקף לארוחות עסקיות ולמשלוחים. - התו אינו תקף למבצעים והנחות.'
const TR = {
  en: '- The voucher is not valid for business meals and deliveries.\n- The token is not valid for promotions and discounts.\n- The token is not valid in Eilat.\n- The token is not valid for business meals and deliveries. - The token is not valid for promotions and discounts.',
  ru: '- Данный ваучер недействителен для корпоративных обедов и доставки еды.\n- Данный токен недействителен для участия в акциях и получения скидок.\n- Токен недействителен в Эйлате.\n- Токен недействителен для корпоративных обедов и доставки. - Токен недействителен для участия в акциях и получения скидок.',
  es: '- El cupón no es válido para comidas de negocios ni para entregas a domicilio.\n- El token no es válido para promociones ni descuentos.\n- El token no es válido en Eilat.\n- El cupón no es válido para comidas de negocios ni para entregas a domicilio. - El cupón no es válido para promociones ni descuentos.',
  fr: "- Ce bon n'est pas valable pour les repas d'affaires ni les livraisons.\n- Ce jeton n'est pas valable pour les promotions et les réductions.\n- Ce jeton n'est pas valable à Eilat.\n- Ce bon n'est pas valable pour les repas d'affaires ni les livraisons. - Ce bon n'est pas valable pour les promotions et les réductions.",
} as const

describe('splitTermLine', () => {
  it('splits two conditions joined by an inline bullet into two items', () => {
    expect(splitTermLine('The token is not valid for business meals and deliveries. - The token is not valid for promotions and discounts.')).toEqual([
      'The token is not valid for business meals and deliveries.',
      'The token is not valid for promotions and discounts.',
    ])
    expect(splitTermLine('התו אינו תקף לארוחות עסקיות ולמשלוחים. - התו אינו תקף למבצעים והנחות.')).toHaveLength(2)
    expect(splitTermLine('Valid at every branch in Haifa • Not valid on public holidays or eves')).toHaveLength(2)
    expect(splitTermLine('Book through the website (no booking fee). – Not valid for 4DX screenings')).toHaveLength(2)
    expect(splitTermLine('First line of terms here\nSecond line of terms here')).toHaveLength(2)
  })

  it('never breaks hyphenated words, ranges, phone numbers or short abbreviations', () => {
    for (const line of [
      'Call 08-6430353 to book a table in advance.',
      'Save 10-20% on the full menu at every branch.',
      'Customer service 24/7 at the Tel-Aviv branch only.',
      'Valid Sunday - Thursday at the Tel Aviv branch.',
      'Valid from 10 - 20 people per booking at most.',
      'Open Sun. - Thu. at every branch in the city.',
      'ניתן לממש עד-2 תווים לשולחן בכל הסניפים.',
    ]) expect(splitTermLine(line), line).toEqual([line])
  })
})

describe('voucher / token near-duplicates', () => {
  it('folds the voucher’s name and an opening determiner into one key, in every language', () => {
    expect(termKey('The voucher is not valid for business meals and deliveries.')).toBe(termKey('- The token is not valid for business meals and deliveries'))
    expect(termKey("Ce bon n'est pas valable pour les promotions.")).toBe(termKey("Ce jeton n'est pas valable pour les promotions."))
    expect(termKey('El cupón no es válido en Eilat.')).toBe(termKey('El token no es válido en Eilat.'))
    expect(termKey('Данный токен недействителен для участия в акциях.')).toBe(termKey('Токен недействителен для участия в акциях.'))
    expect(termKey('השובר אינו תקף בחול המועד סוכות ופסח.')).toBe(termKey('התו אינו תקף בחול המועד סוכות ופסח.'))
    expect(termKey('ניתן לממש עד 2 תווים לשולחן.')).not.toBe(termKey('ניתן לממש עד 2 תו לשולחן.'))
    // A different condition stays different.
    expect(termKey('The voucher is not valid in Eilat.')).not.toBe(termKey('The voucher is not valid for promotions.'))
  })

  it('keeps one clean bullet for "The voucher is not valid…" and "The token is not valid…"', () => {
    expect(dedupeTerms(['- The voucher is not valid for business meals and deliveries.', '•  The token is not valid for business meals and deliveries.  '])).toEqual([
      'The voucher is not valid for business meals and deliveries.',
    ])
  })
})

describe('the Pizza Agvania terms', () => {
  const sources = { redemptionTerms: HE }
  const translations: ContentTranslations<'redemptionTerms'> = {
    sourceLang: 'he',
    fields: Object.fromEntries(Object.entries(TR).map(([lang, text]) => [lang, { redemptionTerms: { text, sourceHash: 'x', machine: true } }])),
  }

  it('the sync keeps three Hebrew conditions, one per line', () => {
    expect(dedupeTerms(termsLines(HE))).toEqual(['התו אינו תקף לארוחות עסקיות ולמשלוחים.', 'התו אינו תקף למבצעים והנחות.', 'התו אינו תקף באילת.'])
  })

  it('shows three clean, separate bullets in all five languages', () => {
    for (const lang of ['he', 'en', 'ru', 'fr', 'es'] as const) {
      const lines = localizeText(sources.redemptionTerms, translations, lang, 'redemptionTerms').text.split('\n')
      expect(lines, lang).toHaveLength(3)
      for (const line of lines) expect(line, lang).toMatch(/^- \S[^\n]*[^\s-]$/)
      for (const line of lines) expect(line.slice(2), lang).not.toMatch(/\s[-–—•]\s/)
    }
    expect(localizeText(HE, translations, 'en', 'redemptionTerms').text).toBe(
      '- The voucher is not valid for business meals and deliveries.\n- The token is not valid for promotions and discounts.\n- The token is not valid in Eilat.'
    )
  })

  it('splits a joined line even with no source to align with, and keeps a free-text paragraph as written', () => {
    expect(cleanTermsText(TR.en)).toBe(
      '- The voucher is not valid for business meals and deliveries.\n- The token is not valid for promotions and discounts.\n- The token is not valid in Eilat.'
    )
    expect(cleanTermsText('Valid Sunday - Thursday, 12:00-17:00.\n\nCall 08-6430353 to book.')).toBe('Valid Sunday - Thursday, 12:00-17:00.\n\nCall 08-6430353 to book.')
  })

  it('ignores the source when the translation holds a different number of conditions', () => {
    expect(cleanTermsText('- A first condition here.\n- A second condition here.', '- תנאי ראשון כאן.\n- תנאי ראשון כאן.\n- תנאי שני כאן.')).toBe('- A first condition here.\n- A second condition here.')
  })
})

describe('read-time cleanup (PROD documents are never rewritten)', () => {
  const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8')

  it('cleans a stored, uncleaned document at display time in every language, without changing it', () => {
    const stored = { redemptionTerms: HE, translations: { sourceLang: 'he', fields: Object.fromEntries(Object.entries(TR).map(([l, text]) => [l, { redemptionTerms: { text, sourceHash: 'stale', machine: true } }])) } }
    const before = JSON.stringify(stored)
    for (const lang of ['he', 'en', 'ru', 'fr', 'es'] as const) {
      const text = localizeText(stored.redemptionTerms, stored.translations as ContentTranslations<'redemptionTerms'>, lang, 'redemptionTerms').text
      expect(text.split('\n'), lang).toHaveLength(3)
      for (const line of text.split('\n')) expect(line.slice(2), lang).not.toMatch(/[.!?] [-–—•] /)
    }
    expect(JSON.stringify(stored)).toBe(before)
  })

  it('the "Show original" view is cleaned too', () => {
    expect(read('lib/i18n/useLocalizedContent.ts')).toContain("field === 'redemptionTerms' ? cleanTermsText(sources[field])")
  })

  it('every offer, chain and voucher screen, web and app, reads its terms through the shared cleaner', () => {
    for (const file of [
      'app/offers/[offerId]/page.tsx',
      'components/offers/ChainOfferView.tsx',
      'app/member/vouchers/[voucherId]/page.tsx',
      'landly-mobile/src/app/offer/[offerId].tsx',
      'landly-mobile/src/components/ChainOfferView.tsx',
      'landly-mobile/src/app/voucher/[voucherId].tsx',
    ]) {
      const src = read(file)
      expect(src, file).toMatch(/useLocalizedContent\(/)
      expect(src, file).toContain("content.text('redemptionTerms')")
    }
    for (const file of ['app/checkout/page.tsx', 'landly-mobile/src/app/checkout/[offerId].tsx', 'components/member/VoucherTerms.tsx']) {
      expect(read(file), file).toContain("localizeText(")
    }
    // The app's @shared alias is the website's lib folder: one cleaner for both.
    expect(read('landly-mobile/tsconfig.json')).toContain('"@shared/*": ["../lib/*"]')
    expect(read('lib/i18n/contentTranslation.ts')).toContain('cleanTermsText(out.text, translated ? source : undefined)')
  })
})
