import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearLegalReview, legalReviewed, markLegalReviewed } from '@/lib/legal/legalReview'
import { LEGAL_STEPS, reachedEnd, SCROLL_END_SLACK } from '@/lib/legal/scrollGate'
import { translations, type Lang } from '@/lib/i18n/translations'
import { requestConsentRecord } from '@/lib/auth/requestConsentRecord'

const read = (path: string) => readFileSync(path, 'utf8')

describe('scroll gate', () => {
  it('unlocks at the end, or at once when the text fits', () => {
    expect(reachedEnd(600, 2000, 0)).toBe(false)
    expect(reachedEnd(600, 2000, 2000 - 600 - SCROLL_END_SLACK - 1)).toBe(false)
    expect(reachedEnd(600, 2000, 2000 - 600 - SCROLL_END_SLACK)).toBe(true)
    expect(reachedEnd(600, 580, 0)).toBe(true)
  })
  it('never unlocks before layout', () => {
    expect(reachedEnd(0, 0, 0)).toBe(false)
    expect(reachedEnd(600, 0, 0)).toBe(false)
    expect(reachedEnd(0, 500, 0)).toBe(false)
  })
  it('reads the Terms first', () => expect(LEGAL_STEPS).toEqual(['terms', 'privacy']))
})

describe('reviewed flag', () => {
  beforeEach(clearLegalReview)
  it('is carried to the consent request, and dropped by a sign-in', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response())
    vi.stubGlobal('fetch', fetchMock)
    const sent = async () => {
      await requestConsentRecord(async () => 'token')
      return JSON.parse(fetchMock.mock.calls.at(-1)![1].body as string)
    }
    expect(await sent()).toEqual({ legalReviewed: false })
    markLegalReviewed()
    expect(await sent()).toEqual({ legalReviewed: true })
    clearLegalReview()
    expect(legalReviewed()).toBe(false)
    vi.unstubAllGlobals()
  })
})

describe.each([
  ['web', 'components/auth/entrance/AuthScreen.tsx', 'components/auth/onboarding/OnboardingWizard.tsx'],
  ['app', 'landly-mobile/src/app/(auth)/login.tsx', 'landly-mobile/src/auth/onboarding/OnboardingWizard.tsx'],
])('%s sign-up', (_, screen, wizard) => {
  it('opens the reader instead of submitting or signing in until it has been accepted', () => {
    const src = read(screen)
    expect(src).toContain('agreedToTerms: agreed')
    expect(src).toContain("if (!legalAccepted) return openReader('form')")
    expect(src).toMatch(/mode === 'signUp' && !legalAccepted/)
    expect(src).toContain("if (checked && !legalAccepted) return openReader('form')")
  })
  it('gates a new account that skipped it before onboarding, and signs out a refusal', () => {
    const src = read(wizard)
    expect(src).toContain('!reviewed && live.loaded && !live.profile?.termsScrolled')
    expect(src).toContain('onClose={onDecline}')
    expect(read(screen)).toMatch(/const declineTerms = async \(\) => \{[^}]*?await requestProfileDiscard\([\s\S]{0,120}?await signOut\(auth\)/)
  })
})

it('the app reader is a React Native Modal, not the SwipeSheet that crashes the shipped binary', () => {
  const src = read('landly-mobile/src/components/legal/LegalReaderSheet.tsx')
  expect(src).not.toMatch(/import [^\n]*SwipeSheet/)
  expect(src).toContain('<Modal')
  expect(src).toContain('onDismiss={finishClose}')
})

it('has the reader strings in all five languages, and the policy says the scroll is recorded', () => {
  const keys = ['legal_reader_step', 'legal_reader_next', 'legal_reader_accept', 'legal_reader_accept_oauth', 'legal_reader_hint', 'legal_reader_unlocked'] as const
  for (const lang of ['en', 'he', 'ru', 'es', 'fr'] as Lang[]) for (const key of keys) expect(translations[lang][key], `${lang}.${key}`).toBeTruthy()
  expect(translations.en.pp_collect_orders_3).toContain('scrolled to the end')
})
