import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import TermsPage, { metadata } from '@/app/terms/page'
import TermsContent from '@/components/legal/TermsContent'
import { termsSections } from '@/lib/legal/termsSections'
import { voucherRuleKeys } from '@/lib/legal/voucherRules'
import { LangContext, LangProvider } from '@/lib/i18n/LangProvider'
import { LANGUAGES } from '@/lib/i18n/languages'
import { RTL_LANGS, translations, Lang, TranslationKey } from '@/lib/i18n/translations'

// The navbar needs auth, Firebase and the router; the page shell around the
// terms is what's under test here.
vi.mock('@/components/layout/Navbar', () => ({ default: () => createElement('nav', { 'data-testid': 'navbar' }) }))
// The guest legal bar asks who is signed in; no Firebase in this test.
vi.mock('@/lib/firebase/useAuth', () => ({ useAuth: () => ({ user: null, loading: false }) }))

// /terms replaced the home-page TermsModal; these are the terms it must keep
// carrying, in every language, without the modal's old sign-up CTA.
const toText = (html: string) =>
  html.replace(/<[^>]+>/g, ' ').replace(/&#x27;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ')

// The real provider, as the server renders it (no saved language → English).
const html = renderToStaticMarkup(createElement(LangProvider, null, createElement(TermsContent)))
const text = toText(html)

function renderIn(lang: Lang) {
  const t = (key: TranslationKey) => translations[lang][key]
  const isRtl = (RTL_LANGS as readonly string[]).includes(lang)
  return renderToStaticMarkup(
    createElement(LangContext.Provider, { value: { lang, setLang: () => {}, t, isRtl } }, createElement(TermsContent))
  )
}

describe('terms page', () => {
  it('renders the page shell with the navbar and the terms inside it', () => {
    const page = renderToStaticMarkup(createElement(LangProvider, null, createElement(TermsPage)))
    expect(page).toContain('data-testid="navbar"')
    expect(page).toMatch(/<main[^>]*>[\s\S]*<article dir="ltr"[\s\S]*<\/article>[\s\S]*<\/main>/)
    expect(page).toContain('env(safe-area-inset-bottom)')
  })

  it('declares an indexable canonical URL', () => {
    expect(metadata.title).toBe('Terms and Conditions')
    expect(metadata.alternates?.canonical).toBe('https://www.golandly.com/terms')
    expect(metadata.robots).toEqual({ index: true, follow: true })
  })

  it('has the ten legal sections in order, neutral until the flag is confirmed', () => {
    const headings = [...html.matchAll(/<h2[^>]*>([^<]+)<\/h2>/g)].map((m) => m[1])
    expect(headings).toEqual([
      '1. Payments',
      '2. Cancellation and Refunds',
      '3. Vouchers, Deals and Membership',
      '4. Closing Your Account',
      '5. Account Security and Device Lock',
      '6. Governing Law',
      '7. Seller and Contact',
      '8. WhatsApp Support',
      '9. Super Tav Multi-Chain Vouchers',
      '10. Single-Business Vouchers',
    ])
  })

  it('identifies the title, date, seller and contact', () => {
    expect(text).toContain('Terms and Conditions')
    expect(text).toContain('Last updated: December 2026')
    expect(text).toContain('The seller is GoLandly, a licensed exempt dealer (Osek Patur), Tel Aviv-Yafo, Israel')
    expect(text).toContain('contact@golandly.com')
  })

  it('never names the partner in the server HTML, and states the voucher conditions', () => {
    expect(text).not.toContain('Raayonit')
    expect(text).toContain('issued through our multi-chain voucher partner')
    expect(text).toContain('Valid for 5 years from purchase, or until the expiry date shown on your voucher')
    expect(text).toContain('up to 50% of the transaction')
  })

  it.each(['en', 'ru', 'es', 'fr', 'he'] as const)('neutral rules never name the partner; named rules do (%s)', (lang) => {
    const t = (key: TranslationKey) => translations[lang][key]
    const all = (named: boolean) => termsSections(named).at(-2)!
    const words = (named: boolean) => [all(named).heading, ...all(named).body.flat()].map(t).join(' ')
    expect(words(false)).not.toMatch(/raayonit|רעיונית/i)
    expect(words(true)).toMatch(/raayonit|רעיונית/i)
    for (const named of [true, false]) {
      expect(voucherRuleKeys('raayonit_pool', named)).toContain('terms_p9f')
      expect(voucherRuleKeys('direct_merchant', named)).toEqual(['terms_p10a', 'terms_p10b', 'terms_p9f'])
    }
  })

  it('states the pay-per-offer payment model', () => {
    expect(text).toContain('pay-per-offer')
    expect(text).toMatch(/no subscription or recurring billing/)
    expect(text).toContain('include VAT')
    expect(text).toContain("PCI-DSS-compliant hosted payment page of our payment provider, Tranzila")
    expect(text).toContain('GoLandly never receives or stores your full card number or security code (CVV)')
  })

  it('states the 14-day cancellation policy, its fee and how to cancel', () => {
    expect(text).toContain(
      'Within 14 days: Under the Israeli Consumer Protection Law, 5741-1981, you may cancel a purchase within 14 days of the purchase, or of receiving the written transaction details, whichever is later, as long as the voucher has not been redeemed'
    )
    expect(text).toContain('5% of the price or ₪100, whichever is lower')
    expect(text).toContain('How to cancel: Open the voucher in My Pass and choose Cancel order, or email contact@golandly.com with your order number')
    expect(text).toContain('may cancel within 4 months')
    expect(text).toContain('at least 2 days that are not days of rest')
    expect(text).toContain('After redemption: Once a voucher has been redeemed')
    expect(text).toContain('final and non-refundable')
  })

  it('covers vouchers and governing law', () => {
    expect(text).toContain('180 days from purchase unless stated otherwise')
    expect(text).toMatch(/redemption terms shown on the offer/)
    expect(text).toMatch(/non-transferable/)
    expect(text).toContain('laws of the State of Israel')
    expect(text).toContain('The competent courts of Tel Aviv-Yafo have exclusive jurisdiction')
  })

  it('explains account closure: where to ask, the 30-day turnaround and unredeemed vouchers', () => {
    expect(text).toContain('How to close: You can ask us to close your GoLandly account')
    expect(text).toContain('Settings → Delete Account')
    expect(text).toContain('Within 30 days: We delete your account and personal data')
    expect(text).toContain('Unredeemed vouchers: Closing your account cancels any vouchers you have not redeemed')
    expect(text).toMatch(/still within its cancellation period, cancel it as described in section 2/)
  })

  it('places responsibility for who can unlock the device with the member', () => {
    expect(text).toContain('Your device: If you turn on the app lock, or leave it on, anyone whose fingerprint or face is enrolled on that device, or who knows its passcode, can unlock the app')
    expect(text).toContain('You alone decide who is enrolled on and has access to your device, and you are responsible for activity carried out through it.')
    expect(text).toContain('The app locks after the delay you choose in the background (60 seconds by default)')
    expect(text).toContain('more than 30 days')
  })

  it('has one h1 and a heading for each of its ten sections', () => {
    expect(html.match(/<h1[ >]/g)).toHaveLength(1)
    expect(html.match(/<section[ >]/g)).toHaveLength(10)
    expect(html.match(/<h2[ >]/g)).toHaveLength(10)
  })

  it('carries no sign-up CTA, and its only link goes to account deletion', () => {
    expect(html).not.toMatch(/<button[ >]/)
    const hrefs = [...html.matchAll(/<a [^>]*href="([^"]*)"/g)].map((m) => m[1])
    expect(hrefs).toEqual(['/settings/delete-account'])
    expect(text).toContain('Go to Delete Account')
    expect(text).not.toMatch(/Join Now|Sign Up/)
  })

  it.each(LANGUAGES.map((l) => l.code))('renders fully translated in %s', (lang) => {
    const out = renderIn(lang)
    const outText = toText(out)
    expect(out).not.toMatch(/terms_[a-z0-9_]+/)
    expect(out).not.toMatch(/<(h1|h2|p|span|strong)[^>]*>\s*<\/\1>/)
    expect(outText).toContain(translations[lang].terms_title)
    expect(outText).toContain('contact@golandly.com')
    if (lang !== 'en') expect(outText).not.toContain(translations.en.terms_p1)
    if (lang === 'he') expect(outText).toMatch(/[֐-׿]/)
  })

  it.each(LANGUAGES.map((l) => l.code))('sets the reading direction for %s', (lang) => {
    const expected = (RTL_LANGS as readonly string[]).includes(lang) ? 'rtl' : 'ltr'
    expect(renderIn(lang)).toMatch(new RegExp(`^<article dir="${expected}"`))
  })
})
