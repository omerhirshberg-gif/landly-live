'use client'

import EmailTypoHint from '@/components/forms/EmailTypoHint'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { browserLocalPersistence, browserSessionPersistence, setPersistence, signOut } from 'firebase/auth'
import { auth } from '@/lib/firebase/config'
import { describeAuthError, logAuthError, type AuthErrorDescription, type AuthErrorProvider } from '@/lib/firebase/authErrors'
import { resumeCustomerSession, signInCustomerWithCustomToken, signInCustomerWithEmail, type CustomerSignInResult } from '@/lib/auth/signInCustomer'
import { requestProfileDiscard } from '@/lib/auth/requestConsentRecord'
import { isAppleMobileWeb, providerOrder, type AuthProvider } from '@/lib/auth/appleDevice'
import {
  completeOAuthRedirect,
  isEmbeddedBrowser,
  pendingOAuthRedirect,
  startOAuthWebSignIn,
  type OAuthWebProvider,
} from '@/lib/auth/oauthWebSignIn'
import { markPasskeyOfferDue } from '@/lib/auth/passkeyPrompt'
import {
  cancelPasskeyRequest,
  passkeySupport,
  signInWithPasskey,
  type PasskeyErrorCode,
  type PasskeySignInOutcome,
  type PasskeySupport,
} from '@/lib/auth/passkeyClient'
import {
  greetingName,
  isOnboardingComplete,
  parseOnboardingDraft,
  firstInvalidSignUpField,
  signUpFieldErrors,
  type OnboardingDraft,
  type OnboardingStep,
  type SignUpField,
  type SignUpFieldErrors,
} from '@/lib/auth/onboarding'
import { ONB } from '@/lib/brand/onboardingMotion'
import { signUpCustomer, type PendingVerification } from '@/lib/auth/signUpCustomer'
import LegalReaderDialog from '@/components/legal/LegalReaderDialog'
import { clearLegalReview, markLegalReviewed } from '@/lib/legal/legalReview'
import type { LegalStep } from '@/lib/legal/scrollGate'
import { signupOtpStatus } from '@/lib/account/contactChange'
import { OTP_RESEND_SECONDS } from '@/lib/auth/otp'
import { safeRedirectPath } from '@/lib/auth/safeRedirect'
import { isStrongPassword } from '@/lib/auth/passwordValidation'
import type { SignInMethod } from '@/lib/auth/brandPanelSteps'
import { getUserDocument } from '@/lib/firebase/users'
import { useAuth } from '@/lib/firebase/useAuth'
import type { Lang, TranslationKey } from '@/lib/i18n/translations'
import { useLang } from '@/lib/i18n/useLang'
import BackToHomeLink from '../BackToHomeLink'
import BusinessAccountNotice from '../BusinessAccountNotice'
import OtpDialog from '@/components/profile/OtpDialog'
import OnboardingWizard, { readOnboardingDraft } from '../onboarding/OnboardingWizard'
import PasswordRequirements from '../onboarding/PasswordRequirements'
import AuthBrandPanel from './AuthBrandPanel'
import BrandHero, { type EntranceMode } from './BrandHero'
import Button from './Button'
import Checkbox from './Checkbox'
import Notice from './Notice'
import ProviderRow from './ProviderRow'
import ProviderTile from './ProviderTile'
import SegmentedControl from './SegmentedControl'
import TextField from './TextField'
import ConsentText from './ConsentText'
import { ENTRANCE_VARS } from './entranceVars'
import { ONBOARDING_VARS } from '../onboarding/onboardingVars'
import styles from './entrance.module.css'

type Mode = 'signIn' | 'signUp'

const PATHS: Record<Mode, string> = { signIn: '/login', signUp: '/signup' }
// Where a finished sign-in (or the wizard after it) goes: the page's
// ?redirect= when it's a same-site path (e.g. an
// offer's member gate), else home. Read when needed, so it is always the URL
// the browser is on.
const redirectParam = () => new URLSearchParams(window.location.search).get('redirect')
const destination = () => safeRedirectPath(redirectParam())

const PASSKEY_ERRORS: Record<PasskeyErrorCode, TranslationKey> = {
  unknown_credential: 'passkey_err_unknown',
  unverified: 'passkey_err_unverified',
  account_disabled: 'passkey_err_disabled',
  already_registered: 'passkey_err_failed',
  rate_limited: 'passkey_err_rateLimited',
  unavailable: 'passkey_err_unavailable',
  blocked: 'passkey_err_blocked',
  failed: 'passkey_err_failed',
}
// After this many cancelled or failed passkey attempts in a row, the row gets
// a nudge towards email and password.
const PASSKEY_TROUBLE_AFTER = 3

// Web counterpart of the Expo login screen (landly-mobile/src/app/(auth)/
// login.tsx): brand hero, a floating card with Sign In / Sign Up tabs, and a
// footer link, in the site language and direction. /login and /signup both
// render it; switching tabs only rewrites the URL, so the hero never replays.
// Both tabs share one hero above the card and one tab control inside it, so
// switching never re-mounts either. Sign Up asks for the name and
// credentials; the OnboardingWizard (welcome, language, persona, WhatsApp,
// notifications, celebration) runs after a sign-in that hasn't finished it, in
// a compact layout with no hero so every card fits a phone screen without
// scrolling. The screen fades out before switching to the wizard and before
// leaving for home, so neither change is a cut.
//
// From 1024px wide (or an unfolded foldable held landscape, from 600px) it's
// a split screen: AuthBrandPanel (logo, promises, the step list) on one side,
// the same card on the other, for the tabs and the wizard alike; below that
// it's the phone layout above, unchanged.
//
// Arriving already signed in (a reload mid-wizard, or a member page sending
// a member back): unfinished onboarding reopens the wizard at the card the
// member left (its draft on this browser); otherwise it goes home.
export default function AuthScreen({ initialMode }: { initialMode: Mode }) {
  const { t, lang, isRtl, setLang } = useLang()
  const router = useRouter()
  const [entrance, setEntrance] = useState<EntranceMode>('pending')
  const [mode, setMode] = useState<Mode>(initialMode)
  const [rememberMe, setRememberMe] = useState(true)
  const [email, setEmail] = useState('')
  // The sign-up typo hint ("Did you mean ...?") waits until the email field is left.
  const [emailLeft, setEmailLeft] = useState(false)
  const [password, setPassword] = useState('')
  // Kept as a key so the message follows a language switch.
  const [error, setError] = useState<AuthErrorDescription | null>(null)
  // The address was confirmed, but nothing here can sign in (no password held, no token): Sign In says so.
  const [verifiedNotice, setVerifiedNotice] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [businessAccount, setBusinessAccount] = useState(false)
  const showAuthError = (err: unknown, provider?: AuthErrorProvider | null) => {
    logAuthError(err)
    setError(describeAuthError(err, { provider }))
  }
  const [pending, setPending] = useState<PendingVerification | null>(null)
  // The provider whose popup (or redirect) is under way; every button waits on it.
  const [oauthBusy, setOAuthBusy] = useState<OAuthWebProvider | null>(null)
  // Neither Google nor Apple works inside in-app browsers (Instagram,
  // Facebook, ...): tapping either button there explains how to open the page
  // in a real browser, naming the provider that was tapped.
  const [inAppNotice, setInAppNotice] = useState<OAuthWebProvider | null>(null)
  // iPhone and iPad browsers lead with Apple; everywhere else Google comes
  // first. Decided after mount, from the user agent.
  const [appleFirst, setAppleFirst] = useState(false)
  const [linkCopied, setLinkCopied] = useState(false)
  // A Google or Apple redirect sign-in (the popup fallback) lands back here; its result
  // is handled before the restore below looks at the session, so a new
  // member goes through the same customer rules and into the wizard.
  const [redirectChecked, setRedirectChecked] = useState(false)
  const redirectStarted = useRef(false)
  // Back from a Google or Apple redirect started here: the card says sign-in
  // is being finished instead of staying hidden while the result is fetched
  // (capped by REDIRECT_RESULT_TIMEOUT_MS, then the form returns with an error).
  const [finishingOAuth, setFinishingOAuth] = useState<OAuthWebProvider | null>(null)
  // A Google or Apple sign-up skips verification, so the brand panel's journey moves straight to Personalize.
  const [via, setVia] = useState<SignInMethod>('email')
  const [confirm, setConfirm] = useState('')
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  // One error per field, all shown at once after a submit; typing in a field clears its own.
  const [signUpErrors, setSignUpErrors] = useState<SignUpFieldErrors>({})
  // Goes up on each submit that fails validation: the invalid fields shake.
  const [signUpShake, setSignUpShake] = useState(0)
  const signUpRefs = useRef<Partial<Record<SignUpField, HTMLInputElement | null>>>({})
  const termsRef = useRef<HTMLDivElement>(null)
  const clearSignUpError = (field: SignUpField) =>
    setSignUpErrors((prev) => {
      if (!prev[field]) return prev
      const next = { ...prev }
      delete next[field]
      return next
    })
  const signUpErrorText = (field: SignUpField) => (signUpErrors[field] ? t(signUpErrors[field]) : undefined)
  const [agreedToTerms, setAgreedToTerms] = useState(false)
  // The legal reader, scrolled through and accepted on this screen. What it was opened for decides what
  // happens next: 'form' creates the account if the form is complete, 'view' only closes. Null: closed.
  const [legalAccepted, setLegalAccepted] = useState(false)
  const [reader, setReader] = useState<{ intent: 'form' | 'view' | 'google' | 'apple'; step: LegalStep } | null>(null)
  // Optional and unticked by default (Israeli Spam Law / GDPR consent).
  const [marketingOptIn, setMarketingOptIn] = useState(false)
  const [passwordFocused, setPasswordFocused] = useState(false)
  const { user, loading: authLoading, onboardingComplete, setOnboardingComplete } = useAuth()
  // Signed in, but onboarding isn't finished: the card becomes the wizard,
  // starting from the member's saved progress, if any.
  const [wizard, setWizard] = useState<{ uid: string; draft: OnboardingDraft | null } | null>(null)
  const onboarding = wizard !== null
  // The card on screen in the wizard, for the desktop brand panel.
  const [onbStep, setOnbStep] = useState<OnboardingStep>('welcome')
  // Until an existing session has been looked at, nothing but the page shows,
  // so a member who's on their way into the wizard (or home) never sees the form.
  const [restoring, setRestoring] = useState(true)
  const restoreDecided = useRef(false)
  // The member's first name for the wizard's welcome and celebration (null: greet without one).
  const [onboardingName, setOnboardingName] = useState<string | null>(null)
  // The screen is fading out ahead of a switch (into the wizard, or to home).
  const [leaving, setLeaving] = useState(false)
  const leaveTimer = useRef<number | undefined>(undefined)
  // Passkeys (Sign In tab only): the button, shown when the browser supports
  // WebAuthn, and the email field's autofill, armed in the background where
  // the browser offers passkeys among its suggestions. A browser that made or
  // used a GoLandly passkey before puts the button above the form.
  const [passkey, setPasskey] = useState<PasskeySupport>({ webauthn: false, autofill: false })
  const [passkeyBusy, setPasskeyBusy] = useState(false)
  const [passkeyFailures, setPasskeyFailures] = useState(0)
  // Bumped to arm the autofill request again (after the button, or an expired challenge).
  const [autofillRound, setAutofillRound] = useState(0)
  // Read when a passkey sign-in completes, which can be long after it was armed.
  const rememberRef = useRef(rememberMe)
  rememberRef.current = rememberMe

  useEffect(() => () => window.clearTimeout(leaveTimer.current), [])

  const openWizard = (uid: string) => {
    const draft = parseOnboardingDraft(readOnboardingDraft(uid))
    setOnbStep(draft?.step ?? 'welcome')
    setWizard({ uid, draft })
  }

  // Decided once, on the session the page loaded with; sign-ins made here go through afterSignIn.
  useEffect(() => {
    if (redirectStarted.current) return
    redirectStarted.current = true
    const redirectProvider = pendingOAuthRedirect()
    setFinishingOAuth(redirectProvider)
    completeOAuthRedirect(lang)
      .then(async (outcome) => {
        if (!outcome) return
        restoreDecided.current = true
        await handleOAuthResult(outcome.provider, outcome.result, { fade: false })
        setRestoring(false)
      })
      .catch((err) => {
        restoreDecided.current = true
        showAuthError(err, redirectProvider)
        setRestoring(false)
      })
      .finally(() => {
        setRedirectChecked(true)
        setFinishingOAuth(null)
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per page load, in the language it loaded with
  }, [])

  useEffect(() => {
    if (restoreDecided.current || authLoading) return
    // Nobody signed in: the form can show without waiting on the redirect
    // check; a result that still arrives goes through handleOAuthResult.
    if (!user?.emailVerified) {
      restoreDecided.current = true
      setRestoring(false)
      return
    }
    if (!redirectChecked) return
    if (onboardingComplete === null) return
    restoreDecided.current = true
    if (onboardingComplete) {
      router.replace(destination())
      return
    }
    const uid = user.uid
    // A Google or Apple member whose profile was never written gets it now (resumeCustomerSession).
    resumeCustomerSession(user, lang)
      .then((resumed) => {
        if (resumed.status === 'businessAccount') {
          setBusinessAccount(true)
          setRestoring(false)
          return
        }
        setOnboardingName(greetingName(resumed.doc, user.displayName))
        openWizard(uid)
        setRestoring(false)
      })
      .catch((err) => {
        showAuthError(err)
        setRestoring(false)
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- openWizard only reads storage and sets state
  }, [authLoading, user, onboardingComplete, router, redirectChecked])

  const fadeOutThen = (next: () => void) => {
    setLeaving(true)
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    window.clearTimeout(leaveTimer.current)
    leaveTimer.current = window.setTimeout(next, reduced ? ONB.reducedMs : ONB.screenOutMs)
  }

  // The staged intro plays every time the screen opens (each arrival at
  // /login or /signup); switching tabs never re-mounts it, so it never
  // replays mid-visit. It starts after mount: until then the hero and card
  // stay hidden, and the intro's first frame is blank anyway.
  useEffect(() => {
    setEntrance('intro')
  }, [])

  useEffect(() => {
    setAppleFirst(isAppleMobileWeb(navigator.userAgent, navigator.maxTouchPoints))
  }, [])

  // In-app browsers (Instagram, Facebook, ...) can't reach the member's
  // password manager, so they get no passkey controls.
  useEffect(() => {
    if (isEmbeddedBrowser(navigator.userAgent)) return
    let cancelled = false
    passkeySupport().then((support) => {
      if (cancelled) return
      setPasskey(support)
    })
    return () => {
      cancelled = true
    }
  }, [])

  // Back from a ?redirect= page should return to where the guest was, not to
  // this screen (which would only bounce a signed-in member onwards), so that
  // trip replaces it in history.
  const goToDestination = () => {
    if (redirectParam()) router.replace(destination())
    else router.push(destination())
  }

  // Switching Sign In / Sign Up: the form's height glides from the old to the new (everything under it follows)
  // and the new fields fade in, instead of snapping (Expo: login.tsx MODE_LAYOUT / MODE_IN). Reduced motion: no glide.
  const formRef = useRef<HTMLDivElement>(null)
  const formHeightBefore = useRef<number | null>(null)
  const [modeSwitched, setModeSwitched] = useState(false)
  useLayoutEffect(() => {
    const el = formRef.current
    const from = formHeightBefore.current
    formHeightBefore.current = null
    if (!el || from === null || typeof el.animate !== 'function') return
    const to = el.offsetHeight
    if (Math.abs(from - to) < 1 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    el.animate([{ height: `${from}px`, overflow: 'clip' }, { height: `${to}px`, overflow: 'clip' }], { duration: 320, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' })
  }, [mode])

  const switchMode = (next: Mode) => {
    if (next !== mode) {
      formHeightBefore.current = formRef.current?.offsetHeight ?? null
      setModeSwitched(true)
    }
    setMode(next)
    setError(null)
    setVerifiedNotice(false)
    setBusinessAccount(false)
    setSignUpErrors({})
    // The query (?redirect=) carries over to the other tab.
    window.history.replaceState(null, '', PATHS[next] + window.location.search)
  }

  // Where a successful sign-in goes: destination(), or the wizard first if
  // onboarding was never finished (new accounts always start there).
  // `fade: false` after a redirect, where there's no form on screen to fade from.
  const afterSignIn = async (uid: string, preferredLanguage: Lang | null, { fade = true } = {}) => {
    if (preferredLanguage) setLang(preferredLanguage)
    const doc = await getUserDocument(uid)
    const complete = isOnboardingComplete(doc)
    // The doc may have only just been created, so this read is the one the guards go by.
    setOnboardingComplete(complete)
    if (complete) {
      goToDestination()
      return
    }
    setOnboardingName(greetingName(doc, auth.currentUser?.displayName))
    if (!fade) {
      openWizard(uid)
      return
    }
    fadeOutThen(() => {
      openWizard(uid)
      setLeaving(false)
    })
  }

  // The popup and redirect paths end the same way, for Google and Apple alike.
  const handleOAuthResult = async (provider: OAuthWebProvider, result: CustomerSignInResult, options?: { fade: boolean }) => {
    if (result.status === 'businessAccount') setBusinessAccount(true)
    else if (result.status === 'signedIn') {
      setVia(provider)
      // The landing page offers a passkey (components/auth/PasskeyPrompt.tsx).
      markPasskeyOfferDue(result.user.uid)
      await afterSignIn(result.user.uid, result.preferredLanguage, options)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    clearLegalReview()
    setError(null)
    setBusinessAccount(false)
    setSubmitting(true)
    try {
      await setPersistence(auth, rememberMe ? browserLocalPersistence : browserSessionPersistence)
      // The account's saved language is applied only if it differs from the current one.
      const result = await signInCustomerWithEmail(email.trim(), password, lang)
      if (result.status === 'businessAccount') {
        setBusinessAccount(true)
        setSubmitting(false)
        return
      }
      if (result.status === 'unverified') {
        // The code dialog opens at once; whether a code is already on its way (and its cooldown) is looked up, nothing is sent.
        setPending({ variant: 'login', email: result.email, idToken: result.idToken, send: signupOtpStatus(result.idToken, lang) })
        setSubmitting(false)
        return
      }
      markPasskeyOfferDue(result.user.uid)
      await afterSignIn(result.user.uid, result.preferredLanguage)
      setSubmitting(false)
    } catch (err) {
      showAuthError(err)
      setSubmitting(false)
    }
  }

  // Credentials only. Email+password accounts stay locked until the emailed
  // 6-digit code is typed back: signUpCustomer creates the account and signs
  // straight back out, and the code dialog opens at once while the code is
  // still on its way (that request also creates the profile doc). The code
  // verifies the account; the password still in this form signs the member
  // back in (handleOtpVerified), and the wizard runs on that first verified
  // sign-in.
  const openReader = (intent: 'form' | 'view' | 'google' | 'apple', step: LegalStep = 'terms') =>
    setReader({ intent: intent === 'form' && legalAccepted ? 'view' : intent, step })

  // A Terms or Privacy link on the sign-up form opens the reader.
  const openLegalLink = (path: string) => openReader('form', legalAccepted && path === '/privacy' ? 'privacy' : 'terms')

  const formErrors = (agreed: boolean) => signUpFieldErrors({ firstName, lastName, email, password, confirm, agreedToTerms: agreed })

  const handleSignUp = (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    // Until the reader has been accepted, the checkbox isn't the member's job: only the typed fields are checked.
    const errors = formErrors(legalAccepted ? agreedToTerms : true)
    setSignUpErrors(errors)
    const first = firstInvalidSignUpField(errors)
    if (first) {
      setSignUpShake((n) => n + 1)
      if (first === 'terms') termsRef.current?.querySelector('input')?.focus()
      else signUpRefs.current[first]?.focus()
      return
    }
    if (!legalAccepted) return openReader('form')
    void createAccount()
  }

  const createAccount = async () => {
    markLegalReviewed()
    setSubmitting(true)
    try {
      const result = await signUpCustomer({ firstName, lastName, agreedToTerms: true, marketingOptIn, legalReviewed: true }, email.trim(), password, lang)
      setPending({ variant: 'signup', email: result.email, idToken: result.idToken, send: result.send })
    } catch (err) {
      showAuthError(err)
    } finally {
      setSubmitting(false)
    }
  }

  // Google or Apple from either tab: a new (or never finished) account
  // continues in the wizard; everyone else goes home.
  const handleOAuth = async (provider: OAuthWebProvider) => {
    if (mode === 'signUp') markLegalReviewed()
    else clearLegalReview()
    setError(null)
    setBusinessAccount(false)
    if (isEmbeddedBrowser(navigator.userAgent)) {
      setInAppNotice(provider)
      return
    }
    setOAuthBusy(provider)
    let redirecting = false
    try {
      const outcome = await startOAuthWebSignIn(provider, lang, rememberMe ? browserLocalPersistence : browserSessionPersistence)
      if (outcome.kind === 'redirecting') redirecting = true
      else await handleOAuthResult(provider, outcome.result)
    } catch (err) {
      // A second tap while the popup opens supersedes the first: nothing to report.
      if ((err as { code?: unknown } | null)?.code !== 'auth/cancelled-popup-request') showAuthError(err, provider)
    } finally {
      // Leaving for the provider: keep the buttons disabled until the page unloads.
      if (!redirecting) setOAuthBusy(null)
    }
  }

  // On the sign-up tab the reader comes first; a member signing in is never asked. An in-app browser gets its
  // "open in your browser" notice (handleOAuth) without reading anything.
  const startProvider = (provider: OAuthWebProvider) => {
    if (mode === 'signUp' && !legalAccepted && !isEmbeddedBrowser(navigator.userAgent)) return openReader(provider)
    void handleOAuth(provider)
  }

  const handleLegalAccept = () => {
    const intent = reader?.intent
    setLegalAccepted(true)
    setAgreedToTerms(true)
    clearSignUpError('terms')
    setReader(null)
    if (intent === 'google' || intent === 'apple') void handleOAuth(intent)
    else if (intent === 'form' && !firstInvalidSignUpField(formErrors(true))) void createAccount()
  }

  // A new Google or Apple account that closes the reader before onboarding doesn't stay signed in.
  const declineTerms = async () => {
    const user = auth.currentUser
    if (user) await requestProfileDiscard(() => user.getIdToken())
    await signOut(auth)
    setWizard(null)
    setLeaving(false)
    switchMode('signIn')
  }

  const passkeyPersistence = () => (rememberRef.current ? browserLocalPersistence : browserSessionPersistence)

  const noteFailedPasskey = () => setPasskeyFailures((n) => n + 1)

  // The button and the autofill end the same way.
  const handlePasskeyOutcome = async (outcome: PasskeySignInOutcome) => {
    if (outcome.kind === 'error') {
      setError({ key: PASSKEY_ERRORS[outcome.code], code: null })
      noteFailedPasskey()
      return
    }
    if (outcome.kind !== 'signedIn') return
    if (outcome.result.status === 'businessAccount') {
      setBusinessAccount(true)
      return
    }
    if (outcome.result.status === 'signedIn') {
      setPasskeyFailures(0)
      await afterSignIn(outcome.result.user.uid, outcome.result.preferredLanguage)
    }
  }

  const handlePasskey = async () => {
    clearLegalReview()
    setError(null)
    setBusinessAccount(false)
    // The email field's pending autofill request gives way to the button's.
    cancelPasskeyRequest()
    setPasskeyBusy(true)
    try {
      const outcome = await signInWithPasskey({ autofill: false, lang, persistence: passkeyPersistence })
      if (outcome.kind === 'cancelled') noteFailedPasskey()
      else await handlePasskeyOutcome(outcome)
    } catch (err) {
      showAuthError(err)
      noteFailedPasskey()
    } finally {
      setPasskeyBusy(false)
      // Still signed out: offer passkeys in the email field again.
      if (!auth.currentUser) setAutofillRound((r) => r + 1)
    }
  }

  // Armed while the sign-in form is on screen and idle. The request waits
  // until the member picks a passkey from the email field's suggestions; it
  // is cancelled when the form goes away or another sign-in starts. The
  // button cancels it itself (above) and re-arms it when it's done.
  const autofillArmed =
    passkey.autofill && !restoring && !finishingOAuth && mode === 'signIn' && !pending && !wizard && !submitting && !oauthBusy
  useEffect(() => {
    if (!autofillArmed) return
    let active = true
    signInWithPasskey({ autofill: true, lang, persistence: passkeyPersistence })
      .then(async (outcome) => {
        if (!active || outcome.kind === 'cancelled') return
        if (outcome.kind === 'expired') {
          setAutofillRound((r) => r + 1)
          return
        }
        setError(null)
        setBusinessAccount(false)
        await handlePasskeyOutcome(outcome)
        if (outcome.kind === 'error') setAutofillRound((r) => r + 1)
      })
      .catch((err) => {
        if (active) showAuthError(err)
      })
    return () => {
      active = false
      cancelPasskeyRequest()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-armed by autofillRound; the handlers read refs and current state
  }, [autofillArmed, autofillRound])

  const copyPageLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setLinkCopied(true)
    } catch {
      // Clipboard blocked (common in in-app browsers): the notice still says what to do.
    }
  }

  // The celebration's "Let's explore": fade the screen out, then go home
  // (whose greeting fades in on arrival), or back to the ?redirect= page.
  const handleWizardComplete = () => fadeOutThen(goToDestination)

  // The code was right, so the account is verified. The password still in the form signs in again
  // (a real password session, so changing the password or the email later works); an unverified
  // sign-in retry may not hold it, and then the custom token the server minted for a matching code
  // does it. An account that was already verified (a second tab) gets no token: with no password
  // either, the member lands on Sign In, told the address is confirmed. A sign-in that fails lands
  // there with an error.
  const handleOtpVerified = async (customToken?: string) => {
    const verified = pending
    if (!verified) return
    setPending(null)
    setError(null)
    if (!password && !customToken) {
      setEmail(verified.email)
      setConfirm('')
      switchMode('signIn')
      setVerifiedNotice(true)
      return
    }
    setSubmitting(true)
    try {
      await setPersistence(auth, rememberMe ? browserLocalPersistence : browserSessionPersistence)
      const result = password
        ? await signInCustomerWithEmail(verified.email, password, lang)
        : customToken
          ? await signInCustomerWithCustomToken(customToken, lang)
          : null
      if (!result || result.status === 'unverified') throw new Error('sign-in after verification failed')
      if (result.status === 'businessAccount') {
        setBusinessAccount(true)
        setSubmitting(false)
        return
      }
      markPasskeyOfferDue(result.user.uid)
      await afterSignIn(result.user.uid, result.preferredLanguage)
      setSubmitting(false)
    } catch (err) {
      logAuthError(err)
      setEmail(verified.email)
      setPassword('')
      setConfirm('')
      switchMode('signIn')
      setError({ key: 'signupOtp_signInFailed', code: null })
      setSubmitting(false)
    }
  }

  // Back from the code dialog: land on Sign In with the email filled in.
  const handleBackToSignIn = () => {
    if (pending) setEmail(pending.email)
    setPassword('')
    setConfirm('')
    setPending(null)
    switchMode('signIn')
  }

  const signUp = mode === 'signUp'
  const busy = submitting || oauthBusy !== null || passkeyBusy
  const divider = (
    <div className="flex items-center gap-3 mt-4 mb-3 lg:mt-3 lg:mb-2.5">
      <div className="h-px flex-1 bg-slate-200" />
      <span className="text-xs font-semibold text-slate-500 uppercase">{t('login_orDivider')}</span>
      <div className="h-px flex-1 bg-slate-200" />
    </div>
  )

  // Google and Apple on both tabs (either can create an account); the
  // passkey on Sign In only, where the browser supports it.
  const providers = providerOrder({ appleFirst, passkey: passkey.webauthn && !signUp })
  const providerTile = (provider: AuthProvider) =>
    provider === 'passkey' ? (
      <ProviderTile
        key={provider}
        provider={provider}
        label={t('login_passkeyBtn')}
        busyLabel={t('login_passkeyBusy')}
        busy={passkeyBusy}
        disabled={submitting || oauthBusy !== null}
        onClick={handlePasskey}
      />
    ) : (
      <ProviderTile
        key={provider}
        provider={provider}
        compact
        shortLabel={provider === 'apple' ? 'Apple' : 'Google'}
        label={t(provider === 'apple' ? (signUp ? 'signup_appleBtn' : 'login_appleBtn') : signUp ? 'signup_googleBtn' : 'login_googleBtn')}
        busy={oauthBusy === provider}
        disabled={busy}
        onClick={() => startProvider(provider)}
      />
    )

  const shown: EntranceMode = restoring && !finishingOAuth ? 'pending' : entrance

  return (
    <div
      className={`${styles.root} ${onboarding ? styles.compact : ''}`}
      data-entrance={shown}
      style={{ ...ENTRANCE_VARS, ...ONBOARDING_VARS }}
      dir={isRtl ? 'rtl' : 'ltr'}
      lang={lang}
    >
      <AuthBrandPanel context={onboarding ? onbStep : pending ? 'verify' : mode} via={via} entrance={shown} />

      <main className={styles.main} data-leaving={leaving ? '' : undefined}>
        {!onboarding && (
          <div className={`${styles.chrome} ${styles.backSlot}`}>
            <BackToHomeLink label={t('auth_backHome')} />
          </div>
        )}

        <div className={styles.heroSlot}>
          <BrandHero mode={shown} />
        </div>

        <div className={styles.card}>
          {finishingOAuth ? (
            <div role="status" aria-live="polite" className="flex flex-col items-center gap-4 py-10 text-center">
              <span aria-hidden="true" className="h-8 w-8 rounded-full border-[3px] border-brand border-r-transparent animate-spin" />
              <p className="text-copy font-semibold text-slate-600">{t(finishingOAuth === 'apple' ? 'auth_appleFinishing' : 'auth_googleFinishing')}</p>
            </div>
          ) : wizard ? (
            <OnboardingWizard uid={wizard.uid} name={onboardingName} draft={wizard.draft} onStepChange={setOnbStep} onComplete={handleWizardComplete} onDecline={declineTerms} />
          ) : (
            <>
              <SegmentedControl
                options={[
                  { value: 'signIn', label: t('login_title') },
                  { value: 'signUp', label: t('signup_title') },
                ]}
                value={mode}
                onChange={switchMode}
                className="mb-4 lg:mb-3"
              />

              {error && (
                <Notice>
                  {t(error.key)}
                  {error.code && (
                    <>
                      {' '}
                      <bdi dir="ltr">({error.code})</bdi>
                    </>
                  )}
                </Notice>
              )}
              {verifiedNotice && !error && <Notice tone="info">{t('signupOtp_verifiedSignIn')}</Notice>}
              {businessAccount && (
                <BusinessAccountNotice message={t('login_businessAccountError')} linkLabel={t('login_businessAccountLink')} />
              )}

              <div ref={formRef} key={mode} className={`${styles.fields} ${modeSwitched ? styles.modeIn : ''}`}>
              {signUp ? (
                <form noValidate onSubmit={handleSignUp}>
                  {/* Side by side from 360px up, stacked on the narrowest phones. */}
                  <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-x-3">
                    <TextField
                      label={t('onb_firstNameLabel')}
                      icon="user"
                      value={firstName}
                      ref={(el) => {
                        signUpRefs.current.firstName = el
                      }}
                      onChange={(e) => {
                        setFirstName(e.target.value)
                        clearSignUpError('firstName')
                      }}
                      error={signUpErrorText('firstName')}
                      shake={signUpShake}
                      required
                      autoComplete="given-name"
                      autoCapitalize="words"
                      enterKeyHint="next"
                      maxLength={50}
                    />
                    <TextField
                      label={t('onb_lastNameLabel')}
                      value={lastName}
                      ref={(el) => {
                        signUpRefs.current.lastName = el
                      }}
                      onChange={(e) => {
                        setLastName(e.target.value)
                        clearSignUpError('lastName')
                      }}
                      error={signUpErrorText('lastName')}
                      shake={signUpShake}
                      required
                      autoComplete="family-name"
                      autoCapitalize="words"
                      enterKeyHint="next"
                      maxLength={50}
                    />
                  </div>
                  <TextField
                    label={t('signup_emailLabel')}
                    icon="mail"
                    type="email"
                    value={email}
                    ref={(el) => {
                      signUpRefs.current.email = el
                    }}
                    onChange={(e) => {
                      setEmail(e.target.value)
                      setEmailLeft(false)
                      clearSignUpError('email')
                    }}
                    onBlur={() => setEmailLeft(true)}
                    error={signUpErrorText('email')}
                    shake={signUpShake}
                    required
                    autoCapitalize="none"
                    autoComplete="email"
                    enterKeyHint="next"
                  />
                  <EmailTypoHint
                    value={emailLeft ? email : ''}
                    message={t('email_didYouMean')}
                    actionLabel={t('email_useSuggestion')}
                    onApply={(fixed) => {
                      setEmail(fixed)
                      setEmailLeft(false)
                    }}
                    className="-mt-2 mb-3"
                  />
                  {/* Desktop: the password pair side by side (like the name row), the checklist spanning both underneath;
                      each field's own error stays under it, in its column. The DOM order (create, checklist, confirm)
                      is the phone's stacked order and the focus order; grid columns mirror in Hebrew. */}
                  <div className="lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-3">
                  <div className="lg:col-start-1 lg:row-start-1 min-w-0">
                  <TextField
                    label={t('onb_createPasswordLabel')}
                    showLabel
                    icon="lock"
                    type="password"
                    value={password}
                    ref={(el) => {
                      signUpRefs.current.password = el
                    }}
                    onChange={(e) => {
                      setPassword(e.target.value)
                      clearSignUpError('password')
                    }}
                    // The checklist replaces the one-line error while focused, and
                    // the error comes back on blur if the password is still weak.
                    onFocus={() => {
                      setPasswordFocused(true)
                      if (signUpErrors.password === 'onb_passwordWeak') clearSignUpError('password')
                    }}
                    onBlur={() => {
                      setPasswordFocused(false)
                      if (password && !isStrongPassword(password)) setSignUpErrors((prev) => ({ ...prev, password: 'onb_passwordWeak' }))
                    }}
                    error={signUpErrorText('password')}
                    shake={signUpShake}
                    required
                    autoComplete="new-password"
                    enterKeyHint="next"
                  />
                  </div>
                  <div className="lg:col-span-2 lg:row-start-2">
                    <PasswordRequirements password={password} visible={passwordFocused} />
                  </div>
                  <div className="lg:col-start-2 lg:row-start-1 min-w-0">
                  <TextField
                    label={t('onb_confirmPasswordLabel')}
                    showLabel
                    icon="lock"
                    type="password"
                    value={confirm}
                    ref={(el) => {
                      signUpRefs.current.confirm = el
                    }}
                    onChange={(e) => {
                      setConfirm(e.target.value)
                      clearSignUpError('confirm')
                    }}
                    error={signUpErrorText('confirm')}
                    shake={signUpShake}
                    required
                    autoComplete="new-password"
                    enterKeyHint="go"
                  />
                  </div>
                  </div>

                  <div ref={termsRef} className={`mb-4 ${styles.consents}`}>
                    <Checkbox
                      label={<span className="leading-5"><ConsentText template={t('signup_terms_agree')} t={t} onOpen={openLegalLink} /></span>}
                      checked={agreedToTerms}
                      onChange={(checked) => {
                        if (checked && !legalAccepted) return openReader('form')
                        setAgreedToTerms(checked)
                        if (checked) clearSignUpError('terms')
                      }}
                      invalid={!!signUpErrors.terms}
                      describedBy={signUpErrors.terms ? 'signup-terms-error' : undefined}
                    />
                    {signUpErrors.terms && (
                      <p id="signup-terms-error" role="alert" className="mt-2 text-meta font-semibold text-red-600">
                        {t('signup_termsRequired')}
                      </p>
                    )}
                    {/* 24px apart (12px on desktop, where each box's padded hit area is 6px: entrance.module.css
                        .consents), so the two boxes' hit areas never overlap. */}
                    <div className="mt-6 lg:mt-3">
                      <Checkbox
                        label={<span className="leading-5">{t('signup_marketing_optin')}</span>}
                        checked={marketingOptIn}
                        onChange={setMarketingOptIn}
                      />
                    </div>
                  </div>

                  <div>
                    <Button
                      type="submit"
                      label={submitting ? t('onb_createAccountBusy') : t('onb_createAccount')}
                      busy={submitting}
                      // Always pressable: an incomplete form says what's missing instead of greying out.
                      disabled={oauthBusy !== null || passkeyBusy}
                      large
                      arrow
                    />
                  </div>
                </form>
              ) : (
                <form noValidate onSubmit={handleSubmit}>
                  {/* "webauthn" last, so the browser offers saved passkeys in this field's suggestions. */}
                  <TextField
                    label={t('login_emailLabel')}
                    icon="mail"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoCapitalize="none"
                    autoComplete="username webauthn"
                    enterKeyHint="next"
                  />
                  <TextField
                    label={t('login_passwordLabel')}
                    icon="lock"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    enterKeyHint="go"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-3 -mt-1 mb-4">
                    <Checkbox label={t('login_rememberMe')} checked={rememberMe} onChange={setRememberMe} />
                    <Link href="/forgot-password" className="py-3 -my-3 text-meta font-bold text-brand hover:underline">
                      {t('login_forgotLink')}
                    </Link>
                  </div>

                  <Button
                    type="submit"
                    label={submitting ? t('login_submitBtnBusy') : t('login_submitBtn')}
                    busy={submitting}
                    disabled={!email || !password || oauthBusy !== null || passkeyBusy}
                    large
                    arrow
                  />
                </form>
              )}
              </div>

              {divider}
              {inAppNotice && (
                <Notice tone="info">
                  <p>{t(inAppNotice === 'apple' ? 'auth_inAppBrowser_appleBody' : 'auth_inAppBrowser_body')}</p>
                  <button type="button" onClick={copyPageLink} className="mt-2 underline underline-offset-2">
                    {t(linkCopied ? 'auth_inAppBrowser_copied' : 'auth_inAppBrowser_copy')}
                  </button>
                </Notice>
              )}
              {/* Ordered in the DOM, not visually, so focus and screen readers follow what's on screen: Apple and Google
                  as two equal 48px buttons side by side (Apple keeps its black fill, never smaller than Google), the
                  passkey full width under them. */}
              <ProviderRow>
                <div className="grid grid-cols-2 gap-3">{providers.filter((p) => p !== 'passkey').map(providerTile)}</div>
                {providers.includes('passkey') && providerTile('passkey')}
              </ProviderRow>
              {!signUp && passkeyFailures >= PASSKEY_TROUBLE_AFTER && (
                <p role="status" className="mt-2 text-center text-meta font-semibold text-slate-500">
                  {t('login_passkeyTrouble')}
                </p>
              )}
              {/* The footer: the Google / Apple disclosure (on both tabs: either can create an account), then the other
                  tab's link and the accessibility statement on one row, each a 44px target. */}
              <p className="mt-3 text-center text-xs leading-[17px] text-slate-500">
                <ConsentText template={t('auth_google_disclosure')} t={t} onOpen={signUp ? openLegalLink : undefined} />
              </p>
              {!pending && (
                <div className="mt-1 flex flex-wrap items-center justify-center gap-x-4 lg:mt-0.5 lg:gap-x-3">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="text-sm text-slate-500">{t(signUp ? 'signup_haveAccount' : 'login_noAccount')}</span>
                    <button
                      type="button"
                      onClick={() => switchMode(signUp ? 'signIn' : 'signUp')}
                      className="inline-flex min-h-11 items-center text-sm font-bold text-brand cursor-pointer hover:underline"
                    >
                      {t(signUp ? 'signup_loginLink' : 'login_signupLink')}
                    </button>
                  </span>
                  <a href="/accessibility" className="inline-flex min-h-11 items-center text-[13px] text-slate-500 underline underline-offset-4 hover:text-brand">{t('a11y_title')}</a>
                </div>
              )}
            </>
          )}
        </div>

      </main>
      {reader && (
        <LegalReaderDialog
          initialStep={reader.step}
          acceptLabel={t(reader.intent === 'google' || reader.intent === 'apple' ? 'legal_reader_accept_oauth' : 'legal_reader_accept')}
          onAccept={handleLegalAccept}
          onClose={() => setReader(null)}
        />
      )}
      {pending && (
        <OtpDialog
          signup={{ getIdToken: () => Promise.resolve(pending.idToken), initialSend: pending.send }}
          target={{ kind: 'email', email: pending.email }}
          resendIn={OTP_RESEND_SECONDS}
          onClose={handleBackToSignIn}
          onVerified={handleOtpVerified}
          onEnded={handleBackToSignIn}
        />
      )}
    </div>
  )
}
