import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { translations, type Lang, type TranslationKey } from '@/lib/i18n/translations'
import { consentParts } from '@/lib/legal/consentText'

const mocks = vi.hoisted(() => ({
  getDoc: vi.fn(), setDoc: vi.fn(), updateDoc: vi.fn(), signOut: vi.fn(), updateProfile: vi.fn(), ensure: vi.fn(), businessSignOut: vi.fn(), resolveLang: vi.fn(),
}))

vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
  getDoc: mocks.getDoc,
  setDoc: mocks.setDoc,
  serverTimestamp: () => 'SERVER_TS',
  updateDoc: mocks.updateDoc, arrayUnion: vi.fn(), arrayRemove: vi.fn(),
}))
vi.mock('@/lib/firebase/config', () => ({ auth: {}, db: {} }))
vi.mock('firebase/auth', () => ({ signInWithEmailAndPassword: vi.fn(), signOut: mocks.signOut, updateProfile: mocks.updateProfile }))
vi.mock('@/lib/firebase/businesses', () => ({ signOutIfBusinessAccount: mocks.businessSignOut }))
vi.mock('@/lib/i18n/preferredLanguage', () => ({ resolvePreferredLanguage: mocks.resolveLang }))

const LANGS = Object.keys(translations) as Lang[]

beforeEach(() => {
  vi.clearAllMocks()
  mocks.getDoc.mockResolvedValue({ exists: () => false })
  mocks.setDoc.mockResolvedValue(undefined)
  mocks.updateDoc.mockResolvedValue(undefined)
  mocks.updateProfile.mockResolvedValue(undefined)
  mocks.businessSignOut.mockResolvedValue(false)
  mocks.resolveLang.mockResolvedValue(null)
})

describe('consent text templates', () => {
  it('splits a sentence into text and the two links, in the language\'s own order', () => {
    expect(consentParts(translations.en.signup_terms_agree)).toEqual([
      { text: "I confirm I'm 16 or older and agree to the " }, { link: 'terms' }, { text: ' and ' }, { link: 'privacy' },
    ])
    // Hebrew attaches "ו" (and) directly to the second link.
    expect(consentParts(translations.he.signup_terms_agree)).toEqual([
      { text: 'אני מאשר/ת שמלאו לי 16 ומעלה ומאשר/ת את ' }, { link: 'terms' }, { text: ' ו' }, { link: 'privacy' },
    ])
  })

  it.each(LANGS)('every consent sentence has exactly one Terms and one Privacy link (%s)', (lang) => {
    for (const key of ['signup_terms_agree', 'auth_google_disclosure'] as const) {
      const links = consentParts(translations[lang][key]).filter((p) => 'link' in p)
      expect(links, `${lang}.${key}`).toEqual([{ link: 'terms' }, { link: 'privacy' }])
    }
    for (const key of ['legal_terms_link', 'legal_privacy_link', 'signup_termsRequired', 'signup_marketing_optin'] as const) {
      expect(translations[lang][key], `${lang}.${key}`).toBeTruthy()
    }
  })

  it('uses the requested Hebrew wording', () => {
    const he = translations.he
    const render = (s: string) => consentParts(s).map((p) => ('link' in p ? (p.link === 'terms' ? he.legal_terms_link : he.legal_privacy_link) : p.text)).join('')
    expect(render(he.signup_terms_agree)).toBe('אני מאשר/ת שמלאו לי 16 ומעלה ומאשר/ת את תנאי השימוש ומדיניות הפרטיות')
    expect(render(he.auth_google_disclosure)).toBe('בהמשך ההרשמה עם Google או Apple, הינך מאשר/ת שמלאו לך 16 ומעלה ואת תנאי השימוש ומדיניות הפרטיות של GoLandly.')
  })

  it.each(LANGS)('every sign-up consent sentence states the 16+ age requirement (%s)', (lang) => {
    for (const key of ['signup_terms_agree', 'auth_google_disclosure', 'signup_termsRequired'] as const) {
      expect(translations[lang][key], `${lang}.${key}`).toContain('16')
    }
  })

  it.each(LANGS)('the checkout consent links only the Terms, which hold the refund policy (%s)', (lang) => {
    const links = consentParts(translations[lang].checkout_confirm).filter((p) => 'link' in p)
    expect(links).toEqual([{ link: 'terms' }])
  })
})

describe('web ConsentText', () => {
  it.each(['en', 'he'] as const)('links to /terms and /privacy in a new tab (%s)', async (lang) => {
    const { default: ConsentText } = await import('@/components/auth/entrance/ConsentText')
    const t = (key: TranslationKey) => translations[lang][key]
    const html = renderToStaticMarkup(createElement(ConsentText, { template: t('signup_terms_agree'), t }))
    expect(html).toMatch(new RegExp(`<a href="/terms" target="_blank" rel="noopener noreferrer"[^>]*>${t('legal_terms_link')}</a>`))
    expect(html).toMatch(new RegExp(`<a href="/privacy" target="_blank" rel="noopener noreferrer"[^>]*>${t('legal_privacy_link')}</a>`))
    expect(html.indexOf('/terms')).toBeLessThan(html.indexOf('/privacy'))
  })

  it('marks the checkbox invalid and links it to the error', async () => {
    const { default: Checkbox } = await import('@/components/auth/entrance/Checkbox')
    const html = renderToStaticMarkup(createElement(Checkbox, { label: 'x', checked: false, onChange: () => {}, invalid: true, describedBy: 'err' }))
    expect(html).toContain('aria-invalid="true"')
    expect(html).toContain('aria-describedby="err"')
    expect(html).toContain('border-red-500')
  })
})

describe('recording consent on the user document', () => {
  const user = { uid: 'u1', email: 'g@example.com', displayName: 'Gal Cohen', emailVerified: true } as never

  it('writes a new Google account as a stub with no consent: the legal reader asks first', async () => {
    const { finishCustomerGoogleSignIn } = await import('@/lib/auth/signInCustomer')
    await finishCustomerGoogleSignIn({ user } as never, 'he')
    expect(mocks.setDoc).toHaveBeenCalledTimes(1)
    const [path, data] = mocks.setDoc.mock.calls[0]
    expect(path).toBe('users/u1')
    expect(data).toMatchObject({ email: 'g@example.com', preferredLanguage: 'he' })
    for (const field of ['agreedToTerms', 'isAgeConfirmed', 'termsAgreedAt', 'termsScrolledAt']) expect(data).not.toHaveProperty(field)
  })

  it('never opts a Google account into marketing emails', async () => {
    const { finishCustomerGoogleSignIn } = await import('@/lib/auth/signInCustomer')
    await finishCustomerGoogleSignIn({ user } as never, 'en')
    const data = mocks.setDoc.mock.calls[0][1]
    expect(data.marketingOptIn).toBe(false)
    expect(data).not.toHaveProperty('marketingOptInAt')
  })

  it('leaves an existing account\'s document untouched', async () => {
    mocks.getDoc.mockResolvedValue({ exists: () => true })
    const { finishCustomerGoogleSignIn } = await import('@/lib/auth/signInCustomer')
    await finishCustomerGoogleSignIn({ user } as never, 'en')
    expect(mocks.setDoc).not.toHaveBeenCalled()
  })

  it('does not claim consent where no disclosure was shown', async () => {
    const { ensureUserDocument } = await import('@/lib/firebase/users')
    await ensureUserDocument(user)
    const data = mocks.setDoc.mock.calls[0][1]
    expect(data).not.toHaveProperty('agreedToTerms')
    expect(data).not.toHaveProperty('termsAgreedAt')
    expect(data).not.toHaveProperty('isAgeConfirmed')
  })
})

describe('Apple\'s first-time name', () => {
  const appleUser = (displayName: string | null = null) => ({ uid: 'a1', email: 'x7@privaterelay.appleid.com', displayName, emailVerified: true }) as never
  const names = { firstName: 'Noa', lastName: 'Levi' }

  it('creates a new Apple account\'s document with the name and the relay email', async () => {
    const { finishCustomerOAuthSignIn } = await import('@/lib/auth/signInCustomer')
    await finishCustomerOAuthSignIn({ user: appleUser() } as never, 'he', { names })
    const data = mocks.setDoc.mock.calls[0][1]
    expect(data).toMatchObject({
      email: 'x7@privaterelay.appleid.com', firstName: 'Noa', lastName: 'Levi', displayName: 'Noa Levi',
    })
    expect(data).not.toHaveProperty('agreedToTerms')
  })

  it('puts the name on the Auth record first, only when it has none', async () => {
    const { finishCustomerOAuthSignIn } = await import('@/lib/auth/signInCustomer')
    await finishCustomerOAuthSignIn({ user: appleUser() } as never, 'en', { names })
    expect(mocks.updateProfile).toHaveBeenCalledWith(expect.anything(), { displayName: 'Noa Levi' })
    expect(mocks.updateProfile.mock.invocationCallOrder[0]).toBeLessThan(mocks.setDoc.mock.invocationCallOrder[0])
    mocks.updateProfile.mockClear()
    await finishCustomerOAuthSignIn({ user: appleUser('Noa Levi') } as never, 'en', { names })
    expect(mocks.updateProfile).not.toHaveBeenCalled()
  })

  it('still creates the document when the Auth update fails', async () => {
    mocks.updateProfile.mockRejectedValue(new Error('network'))
    const { finishCustomerOAuthSignIn } = await import('@/lib/auth/signInCustomer')
    await finishCustomerOAuthSignIn({ user: appleUser() } as never, 'en', { names })
    expect(mocks.setDoc).toHaveBeenCalledTimes(1)
  })

  it('fills in a blank name on an existing document, and never overwrites one', async () => {
    const { ensureUserDocument } = await import('@/lib/firebase/users')
    mocks.getDoc.mockResolvedValue({ exists: () => true, data: () => ({ firstName: '', lastName: '' }) })
    await ensureUserDocument(appleUser(), { names })
    expect(mocks.updateDoc).toHaveBeenCalledWith('users/a1', { firstName: 'Noa', lastName: 'Levi', displayName: 'Noa Levi' })
    mocks.updateDoc.mockClear()
    mocks.getDoc.mockResolvedValue({ exists: () => true, data: () => ({ firstName: 'Dana', lastName: '' }) })
    await ensureUserDocument(appleUser(), { names })
    expect(mocks.updateDoc).not.toHaveBeenCalled()
  })

  it('creates a nameless document for a member who hid their name', async () => {
    const { finishCustomerOAuthSignIn } = await import('@/lib/auth/signInCustomer')
    await finishCustomerOAuthSignIn({ user: appleUser() } as never, 'en', { names: null })
    expect(mocks.updateProfile).not.toHaveBeenCalled()
    expect(mocks.setDoc.mock.calls[0][1]).toMatchObject({ firstName: '', lastName: '', displayName: '' })
  })
})

describe('marketing opt-in: off the sign-up form, its own unticked card in setup', () => {
  const read = async (path: string) => (await import('node:fs/promises')).readFile(path, 'utf8')

  it.each([
    ['web', 'components/auth/entrance/AuthScreen.tsx'],
    ['app', 'landly-mobile/src/app/(auth)/login.tsx'],
  ])('%s: Sign Up asks only the mandatory Terms consent and sends no marketing choice', async (_, path) => {
    const src = await read(path)
    expect(src).toContain("t('signup_terms_agree')")
    expect(src).not.toContain("t('signup_marketing_optin')")
    expect(src).not.toContain('setMarketingOptIn')
    expect(src).toMatch(/signUpCustomer\(\{ firstName, lastName, agreedToTerms: true, legalReviewed: true \}/)
  })

  it.each([
    ['web', 'components/auth/onboarding/OnboardingWizard.tsx', 'components/auth/onboarding/UpdatesStep.tsx', "''"],
    ['app', 'landly-mobile/src/auth/onboarding/OnboardingWizard.tsx', 'landly-mobile/src/auth/onboarding/UpdatesStep.tsx', 'API_BASE_URL'],
  ])('%s: the updates card starts unticked, never gates Continue, and is recorded only when ticked', async (_, wizardPath, stepPath, base) => {
    const wizard = await read(wizardPath)
    const step = await read(stepPath)
    expect(wizard).toContain("phoneSkipped: false, verifiedPhone: '', marketingOptIn: false }")
    expect(wizard).toContain("updates: { title: 'onb_updates_title', subtitle: 'onb_updates_subtitle' }")
    expect(wizard).toContain("checked={data.marketingOptIn} onChange={(v) => set('marketingOptIn', v)}")
    // No validation rule for the card: Continue moves on ticked or not.
    expect(wizard).not.toMatch(/step === 'updates' && !data\.marketingOptIn/)
    // Saved through the server (its time and source are server-only), and only for a tick, once setup finishes.
    expect(wizard).toContain(`if (data.marketingOptIn && (await requestMarketingPreference(() => user.getIdToken(), true, ${base}, 'onboarding')))`)
    expect(wizard.indexOf('await completeOnboardingProfile(')).toBeLessThan(wizard.indexOf('requestMarketingPreference(() =>'))
    expect(step).toContain("t('signup_marketing_optin')")
    expect(step).toContain("t('onb_updates_note')")
  })

  it('records an onboarding tick with its own source; anything else is the Settings switch', async () => {
    const { marketingOptInSource } = await import('@/lib/newsletter/marketingPreference.server')
    expect(marketingOptInSource('onboarding')).toBe('onboarding')
    for (const value of [undefined, null, 'settings', 'signup', 'admin', 1, true]) expect(marketingOptInSource(value)).toBe('settings')
    const route = await read('app/api/account/marketing/route.ts')
    expect(route).toContain('marketingOptInSource(body?.source)')
    expect(route).toContain('requireVerifiedCustomer(request)')
  })

  it('sends the source only from setup, so the Settings switch keeps its request shape', async () => {
    const calls: unknown[] = []
    const realFetch = globalThis.fetch
    globalThis.fetch = (async (_url: string, init: RequestInit) => {
      calls.push(JSON.parse(init.body as string))
      return new Response('{}', { status: 200 })
    }) as typeof fetch
    try {
      const { requestMarketingPreference } = await import('@/lib/account/marketingPreferenceClient')
      expect(await requestMarketingPreference(async () => 't', true)).toBe(true)
      expect(await requestMarketingPreference(async () => 't', true, '', 'onboarding')).toBe(true)
    } finally {
      globalThis.fetch = realFetch
    }
    expect(calls).toEqual([{ optIn: true }, { optIn: true, source: 'onboarding' }])
  })

  it('renders the web checkbox unticked with its label', async () => {
    const { default: Checkbox } = await import('@/components/auth/entrance/Checkbox')
    const html = renderToStaticMarkup(createElement(Checkbox, { label: translations.he.signup_marketing_optin, checked: false, onChange: () => {} }))
    expect(html).toContain('type="checkbox"')
    expect(html).not.toContain('checked=""')
    expect(html).toContain('אשמח לקבל עדכונים')
  })
})
