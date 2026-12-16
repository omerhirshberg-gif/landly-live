import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ user: null as null | { uid: string }, loading: false }))
vi.mock('@/lib/firebase/useAuth', () => ({ useAuth: () => auth }))

import LegalBar from '@/components/layout/LegalBar'
import FormPrivacyNotice from '@/components/legal/FormPrivacyNotice'
import TermsContent from '@/components/legal/TermsContent'
import { LangContext } from '@/lib/i18n/LangProvider'
import { translations, type Lang, type TranslationKey } from '@/lib/i18n/translations'
import { ONBOARD_COPY } from '@/lib/merchants/onboardingCopy'
import { PRELAUNCH_COPY } from '@/lib/prelaunch/copy'

const LANGS = ['he', 'en', 'ru', 'fr', 'es'] as const
const render = (lang: Lang, node: ReactNode) =>
  renderToStaticMarkup(
    createElement(LangContext.Provider, { value: { lang, setLang: () => {}, t: (k: TranslationKey) => translations[lang][k], isRtl: lang === 'he' } }, node)
  )
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/'/g, '&#x27;').replace(/"/g, '&quot;')
const read = (path: string) => readFileSync(path, 'utf8')

beforeEach(() => {
  auth.user = null
  auth.loading = false
})

describe('LegalBar', () => {
  it.each(LANGS)('shows a guest the five links and the copyright (%s)', (lang) => {
    const html = render(lang, createElement(LegalBar))
    const t = translations[lang]
    const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1])
    expect(hrefs).toEqual(['/terms', '/privacy', '/accessibility', '/terms#cancellation', '/support'])
    for (const key of ['nav_terms_link', 'nav_privacy_link', 'nav_accessibility', 'legal_cancel_link', 'nav_support'] as const) expect(html).toContain(`>${esc(t[key])}<`)
    expect(html).toContain(esc(t.footer_copyright_notice))
  })

  it('renders nothing for a member', () => {
    auth.user = { uid: 'member' }
    expect(render('en', createElement(LegalBar))).toBe('')
  })

  it('renders nothing until auth has answered', () => {
    auth.loading = true
    expect(render('en', createElement(LegalBar))).toBe('')
  })

  it.each([
    'app/categories/layout.tsx',
    'app/offers/[offerId]/layout.tsx',
    'app/raayonit/layout.tsx',
    'app/support/layout.tsx',
    'app/terms/page.tsx',
    'app/privacy/page.tsx',
    'app/business/page.tsx',
    'app/not-found.tsx',
  ])('is mounted by %s', (file) => {
    expect(read(file)).toContain('<LegalBar />')
  })

  it.each(['app/checkout/page.tsx', 'app/order-success/page.tsx', 'app/member/page.tsx', 'app/settings/page.tsx', 'components/home/HomePage.tsx'])('stays off %s', (file) => {
    expect(read(file)).not.toContain('LegalBar')
  })
})

describe('Cancel a purchase', () => {
  it.each(LANGS)('has an anchor on section 2 of the Terms (%s)', (lang) => {
    const html = render(lang, createElement(TermsContent))
    expect(html).toContain(`<section id="cancellation" class="scroll-mt-[calc(var(--header-offset)+1rem)]"><h2 class="font-bold text-ink text-lg mb-2">${esc(translations[lang].terms_h2)}</h2>`)
    expect(html.match(/id="cancellation"/g)).toHaveLength(1)
  })

  it('is a row in Settings on the web and in the app, and a row in the drawer', () => {
    expect(read('app/settings/page.tsx')).toContain("title={t('legal_cancel_link')}")
    expect(read('landly-mobile/src/app/settings/index.tsx')).toContain("params: { section: 'cancellation' }")
    expect(read('landly-mobile/src/app/settings/terms.tsx')).toContain("{ cancellation: 'terms_h2' }")
    expect(read('components/layout/MobileMenu.tsx')).toContain("[TERMS_CANCELLATION_PATH, Receipt, 'legal_cancel_link']")
  })
})

describe('Accessibility statement links', () => {
  it('is in the avatar menu', () => {
    expect(read('components/layout/AccountMenu.tsx')).toContain('<Link href="/accessibility"')
  })

  it('is in the /join footer, labelled in every language', () => {
    expect(read('components/prelaunch/LandingSections.tsx')).toContain('{copy.accessibility}')
    for (const lang of LANGS) expect(PRELAUNCH_COPY[lang].accessibility).toBeTruthy()
  })
})

describe('privacy notice at the point of collection', () => {
  it.each(LANGS)('links the policy, in a new tab (%s)', (lang) => {
    const html = render(lang, createElement(FormPrivacyNotice))
    expect(translations[lang].form_privacy_notice.split('{privacy}')).toHaveLength(2)
    expect(html).not.toContain('{privacy}')
    expect(html).toContain('href="/privacy" target="_blank" rel="noopener noreferrer"')
    expect(html).toContain(esc(translations[lang].nav_privacy_link))
  })

  it.each(['app/support/page.tsx', 'app/business/page.tsx'])('is on the form in %s', (file) => {
    expect(read(file)).toContain('<FormPrivacyNotice />')
  })

  it.each(['he', 'en'] as const)('is on merchant onboarding (%s)', (lang) => {
    expect(ONBOARD_COPY[lang].privacyNotice.split('{privacy}')).toHaveLength(2)
    expect(ONBOARD_COPY[lang].privacyLink).toBeTruthy()
    expect(read('app/business/onboard/[token]/page.tsx')).toContain('data-privacy-notice')
  })
})
