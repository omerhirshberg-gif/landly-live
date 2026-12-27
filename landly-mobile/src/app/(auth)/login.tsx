import { useEffect, useRef, useState } from 'react'
import { Keyboard, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, type TextInput, View, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as WebBrowser from 'expo-web-browser'
import Animated, { Easing, FadeIn, LinearTransition, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated'
import { inMemoryPersistence, setPersistence, signOut } from 'firebase/auth'
import {
  firstInvalidSignUpField,
  greetingName,
  isOnboardingComplete,
  signUpFieldErrors,
  type OnboardingDraft,
  type SignUpField,
  type SignUpFieldErrors,
} from '@shared/auth/onboarding'
import { EASE_FADE, EASE_SILK, ONB } from '@shared/brand/onboardingMotion'
import { isAppleMobileWeb, providerOrder } from '@shared/auth/appleDevice'
import { resumeCustomerSession, signInCustomerWithCustomToken, signInCustomerWithEmail, type CustomerSignInResult } from '@shared/auth/signInCustomer'
import { requestProfileDiscard } from '@shared/auth/requestConsentRecord'
import { signUpCustomer, type PendingVerification } from '@shared/auth/signUpCustomer'
import { signupOtpStatus } from '@shared/account/contactChange'
import { OTP_RESEND_SECONDS } from '@shared/auth/otp'
import { isStrongPassword } from '@shared/auth/passwordValidation'
import { authBack } from '@shared/navigation/backGuard'
import { auth, devicePersistence } from '@shared/firebase/config'
import { describeAuthError, isAuthCancellation, logAuthError, withIsolatedCode, type AuthErrorDescription, type AuthErrorProvider } from '@shared/firebase/authErrors'
import { getUserDocument } from '@shared/firebase/users'
import { useAuth } from '@shared/firebase/useAuth'
import type { Lang } from '@shared/i18n/translations'
import { CARD_DELAY_MS, CARD_FADE_MS, CURVES, FROM } from '@shared/brand/entranceTimeline'
import AppText from '../../components/AppText'
import Button from '../../components/Button'
import Checkbox from '../../components/Checkbox'
import EmailTypoHint from '../../components/EmailTypoHint'
import { consentPlainText } from '@shared/legal/consentText'
import ConsentText from '../../components/ConsentText'
import LegalReaderSheet from '../../components/legal/LegalReaderSheet'
import { clearLegalReview, markLegalReviewed } from '@shared/legal/legalReview'
import type { LegalStep } from '@shared/legal/scrollGate'
import OtpSheet from '../../components/OtpSheet'
import { ENTRANCE_SPRING, useEntrance } from '../../components/Entrance'
import Notice from '../../components/Notice'
import ProviderTile from '../../components/ProviderTile'
import BrandCanvas from '../../components/BrandCanvas'
import { BrandLockup, LOCKUP_SCALE } from '../../components/BrandHero'
import SegmentedControl from '../../components/SegmentedControl'
import TextField from '../../components/TextField'
import { useAppLock } from '../../auth/AppLock'
import { useSignInGate } from '../../auth/SignInGate'
import { isAppleSignInAvailable, signInWithApple } from '../../auth/appleSignIn'
import { GOOGLE_SIGN_IN_CONFIGURED, signInWithGoogle } from '../../auth/googleSignIn'
import OnboardingWizard from '../../auth/onboarding/OnboardingWizard'
import { loadOnboardingDraft } from '../../auth/onboarding/draftStorage'
import PasswordRequirements from '../../auth/onboarding/PasswordRequirements'
import { useLang } from '../../i18n/LangProvider'
import { API_BASE_URL } from '../../lib/env'
import { warning as warningHaptic } from '../../lib/haptics'
import { useBackGuard } from '../../lib/useBackGuard'
import { formFactor, usesPanes } from '../../lib/layout'
import { VIEWPORT_HEIGHT, isWeb, webOnly } from '../../lib/webStyles'
import { canvas, colors } from '../../theme'

// Password reset and business login stay on the website for now.
const openWeb = (path: string) => Linking.openURL(`${API_BASE_URL}${path}`)

// Forgot password opens in an in-app browser sheet (SFSafariViewController /
// Chrome Custom Tabs), so closing it lands back on this screen. Business
// login keeps the system browser above, where business users' web session
// lives. If a sheet can't open (one is already showing), fall back to that.
const openWebSheet = (path: string) =>
  WebBrowser.openBrowserAsync(`${API_BASE_URL}${path}`, {
    controlsColor: colors.brand,
    toolbarColor: colors.white,
    dismissButtonStyle: 'close',
  }).catch(() => openWeb(path))

type Mode = 'signIn' | 'signUp'

const EASE_OUT = Easing.bezier(...CURVES.easeOut)
const SILK = Easing.bezier(...EASE_SILK)
const FADE = Easing.bezier(...EASE_FADE)
// First and last name sit side by side from this window width up.
const NAME_ROW_MIN_WIDTH = 360
// The floating card (wide screens) rises this far as the splash logo settles into the header spot; the phone's
// sheet rises from below the screen's edge, by this much, on the same spring.
const CARD_RISE = FROM.cardRise
const SHEET_RISE = 120
// Switching Sign In / Sign Up: the incoming fields fade in and everything under them glides to its new place on
// one critically damped spring instead of snapping. Reduce Motion skips both (Reanimated's ReduceMotion.System).
const MODE_IN = FadeIn.duration(180).easing(Easing.bezier(...CURVES.easeOut))
const MODE_LAYOUT = LinearTransition.springify().damping(22).stiffness(260).mass(0.8)

/**
 * A gap in the sheet. Every gap above the footer is fixed at its `min` on both tabs, so the first field sits at the same
 * offset under the tabs and Sign In / Sign Up share one rhythm (zero jump on switching). Only the last gap, above the
 * footer, grows (`grow`): the sheet runs to the foot of the screen and the spare height collects there, above the
 * bottom-anchored accessibility link, never between controls. On the floating card (tablet, wide web) the card hugs its content and each gap is its `min`.
 */
function SheetGap({ min, max, grow = 1 }: { min: number; max?: number; grow?: number }) {
  return <Animated.View layout={MODE_LAYOUT} style={{ flexGrow: grow, flexShrink: 0, minHeight: min, maxHeight: max }} />
}

// Both tabs share one hero above the card and one tab control inside it, so
// switching never re-mounts either (the splash logo may still be landing on
// the hero). Sign Up asks for the name and credentials; the
// OnboardingWizard (welcome, language, persona, origin, WhatsApp, notifications,
// celebration) replaces the card after a sign-in that hasn't finished it,
// with the hero hidden so every card fits the screen without scrolling. The
// card fades out before the wizard appears and again before the tabs do.
//
// Launching with a saved session whose onboarding isn't finished (the root
// layout keeps the tabs closed) lands here too, and goes straight back into
// the wizard at the card the member left (its draft on this device).

export default function LoginScreen() {
  const { t, lang, setLang } = useLang()
  const { setChecking, setOnboarding } = useSignInGate()
  const { user, onboardingComplete, setOnboardingComplete } = useAuth()
  const { phase, setHeroRect } = useEntrance()
  const reduced = useReducedMotion()
  const heroRef = useRef<View>(null)
  // Arriving after launch (e.g. after signing out) there's no entrance to play.
  // Fixed at mount, like the shared values it seeds.
  const [entering] = useState(() => phase !== 'done')
  const insets = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  // Sign Up's five fields are `dense` (44pt) so the form fits a standard phone without scrolling; a tall phone (Pro Max,
  // Plus: 830pt or more between the safe-area insets) has the room for the regular 50pt fields, and the sheet's gaps take the rest.
  const denseFields = height - insets.top - insets.bottom < 830
  // An unfolded foldable or a tablet (600pt and up; src/lib/layout.ts), or a wide browser window: the header and
  // a floating card sit in one centred 440pt column instead of a sheet running to the screen's bottom edge.
  const floating = (!isWeb && usesPanes(formFactor(width))) || (isWeb && width >= 600)
  const cardY = useSharedValue(entering && !reduced ? (floating ? CARD_RISE : SHEET_RISE) : 0)
  const cardOpacity = useSharedValue(entering ? 0 : 1)
  const heroOpacity = useSharedValue(1)
  const [mode, setMode] = useState<Mode>('signIn')
  const [rememberMe, setRememberMe] = useState(true)
  // Back from the lock screen's "Sign in with password instead": the member's
  // email is already filled in, so only the password is left to type.
  const { prefillEmail, clearPrefillEmail } = useAppLock()
  const [email, setEmail] = useState(() => prefillEmail ?? '')
  // The sign-up typo hint waits until the email field is left.
  const [emailLeft, setEmailLeft] = useState(false)
  const [password, setPassword] = useState('')
  // Kept as a key so the message follows a language switch.
  const [error, setError] = useState<AuthErrorDescription | null>(null)
  // The address was confirmed, but nothing here can sign in (no password held, no token): Sign In says so.
  const [verifiedNotice, setVerifiedNotice] = useState(false)
  const showAuthError = (err: unknown, provider?: AuthErrorProvider) => {
    logAuthError(err)
    setError(describeAuthError(err, { provider }))
  }
  const [submitting, setSubmitting] = useState(false)
  const [businessAccount, setBusinessAccount] = useState(false)
  const [pending, setPending] = useState<PendingVerification | null>(null)
  // The provider whose sign-in is under way; every button waits on it.
  const [oauthBusy, setOAuthBusy] = useState<'google' | 'apple' | null>(null)
  // Apple's button shows only where it can work: iOS, and the browser build.
  // Never on Android, which has no Apple sheet. Assumed on iOS until the
  // check answers (every supported iOS has it), so the button's row is there
  // from the first frame: appearing later, it grew the card and moved the
  // centred hero after the splash logo had landed on it.
  const [appleAvailable, setAppleAvailable] = useState(Platform.OS === 'ios')
  // iPhone and iPad (native, or a browser on one) lead with Apple; everywhere
  // else Google comes first.
  const appleFirst = Platform.OS === 'ios' || (isWeb && isAppleMobileWeb(globalThis.navigator?.userAgent, globalThis.navigator?.maxTouchPoints))
  const [confirm, setConfirm] = useState('')
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  // One error per field, all shown at once after a submit; typing in a field
  // clears its own (web: AuthScreen.tsx). Each failed submit shakes them.
  const [signUpErrors, setSignUpErrors] = useState<SignUpFieldErrors>({})
  const [signUpShake, setSignUpShake] = useState(0)
  const signUpRefs = useRef<Partial<Record<Exclude<SignUpField, 'terms'>, TextInput | null>>>({})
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
  // happens once it's gone: 'form' creates the account if the form is complete, 'view' only closes.
  const [legalAccepted, setLegalAccepted] = useState(false)
  const [reader, setReader] = useState<{ intent: 'form' | 'view' | 'google' | 'apple'; step: LegalStep }>({ intent: 'view', step: 'terms' })
  const [readerOpen, setReaderOpen] = useState(false)
  const [passwordFocused, setPasswordFocused] = useState(false)
  // The gate closes (`onboarding`) the moment sign-in finds onboarding
  // unfinished; the wizard itself only replaces the card once it has faded out.
  const [wizardShown, setWizardShown] = useState(false)
  const [wizard, setWizard] = useState<{ uid: string; draft: OnboardingDraft | null } | null>(null)
  // A restored session headed for the wizard: the card (and the hero) stay
  // away while its name and draft load, so the form never flashes.
  // The root layout only mounts this screen once that answer is known.
  const [restoring, setRestoring] = useState(() => !!user?.emailVerified && onboardingComplete === false)
  const [onboardingName, setOnboardingName] = useState<string | null>(null)
  const fadeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const nameRow = width >= NAME_ROW_MIN_WIDTH
  // A mode switch has happened: from then on the incoming fields fade in (not on the first render).
  const [switched, setSwitched] = useState(false)

  useEffect(() => () => clearTimeout(fadeTimer.current), [])

  // Used once: a later visit to this screen starts empty again.
  useEffect(() => {
    if (prefillEmail) clearPrefillEmail()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on mount only
  }, [])

  // Fade the card (and footer) out, rising slightly, then switch what it shows.
  const fadeOutThen = (next: () => void) => {
    const duration = reduced ? ONB.reducedMs : ONB.screenOutMs
    cardOpacity.set(withTiming(0, { duration, easing: FADE }))
    heroOpacity.set(withTiming(0, { duration, easing: FADE }))
    if (!reduced) cardY.set(withTiming(-ONB.screenRisePx, { duration, easing: SILK }))
    clearTimeout(fadeTimer.current)
    fadeTimer.current = setTimeout(next, duration)
  }

  const switchMode = (next: Mode) => {
    if (next !== mode) setSwitched(true)
    setMode(next)
    setError(null)
    setVerifiedNotice(false)
    setBusinessAccount(false)
    setSignUpErrors({})
  }

  // A signed-in member who hasn't finished onboarding stays behind the gate
  // and gets the wizard; everyone else is let through to the tabs. Runs while
  // the gate is still held closed by `checking`, and closes it for good
  // (`onboarding`) before that's released.
  const afterSignIn = async (uid: string, preferredLanguage: Lang | null) => {
    if (preferredLanguage) setLang(preferredLanguage)
    const doc = await getUserDocument(uid)
    const complete = isOnboardingComplete(doc)
    // The doc may have only just been created, so this read is the one the root layout goes by.
    setOnboardingComplete(complete)
    if (complete) return
    setOnboarding(true)
    setOnboardingName(greetingName(doc, auth.currentUser?.displayName))
    const draft = await loadOnboardingDraft(uid)
    fadeOutThen(() => {
      setWizard({ uid, draft })
      setWizardShown(true)
      setSubmitting(false)
    })
  }

  // Once, for the session the app launched with.
  useEffect(() => {
    if (!restoring || !user) return
    const uid = user.uid
    setOnboarding(true)
    let cancelled = false
    // A Google or Apple member whose profile was never written gets it now (resumeCustomerSession).
    Promise.all([resumeCustomerSession(user, lang), loadOnboardingDraft(uid)])
      .then(([resumed, draft]) => {
        if (cancelled) return
        if (resumed.status === 'businessAccount') {
          // Already signed back out: the form shows the business notice.
          setBusinessAccount(true)
          setOnboarding(false)
          setRestoring(false)
          return
        }
        setOnboardingName(greetingName(resumed.doc, user.displayName))
        setWizard({ uid, draft })
        setWizardShown(true)
        setRestoring(false)
      })
      .catch((err) => {
        if (cancelled) return
        showAuthError(err)
        setOnboarding(false)
        setRestoring(false)
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs for the launch session only
  }, [])

  const handleSubmit = async () => {
    clearLegalReview()
    setError(null)
    setBusinessAccount(false)
    setSubmitting(true)
    setChecking(true)
    try {
      // Same contract as the web login: unchecked keeps the session in memory
      // only, so it ends when the app is closed.
      await setPersistence(auth, rememberMe ? devicePersistence : inMemoryPersistence)
      // The account's saved language is applied only if it differs from the current one.
      const result = await signInCustomerWithEmail(email.trim(), password, lang)
      if (result.status === 'businessAccount') {
        setBusinessAccount(true)
        setSubmitting(false)
      } else if (result.status === 'unverified') {
        // The code dialog opens at once; whether a code is already on its way (and its cooldown) is looked up, nothing is sent.
        setPending({ variant: 'login', email: result.email, idToken: result.idToken, send: signupOtpStatus(result.idToken, lang, API_BASE_URL) })
        setSubmitting(false)
      } else {
        await afterSignIn(result.user.uid, result.preferredLanguage)
      }
      // On success the root layout swaps this screen for the tabs once the gate opens.
    } catch (err) {
      showAuthError(err)
      setSubmitting(false)
    } finally {
      setChecking(false)
    }
  }

  // Credentials only. Email+password accounts stay locked until the emailed
  // 6-digit code is typed back: signUpCustomer creates the account and signs
  // straight back out, and the code sheet opens at once while the code is
  // still on its way (that request also creates the profile doc). The code
  // verifies the account; the password still in this form signs the member
  // back in (handleOtpVerified), and the wizard runs on that first verified
  // sign-in.
  const openReader = (intent: 'form' | 'view' | 'google' | 'apple', step: LegalStep = 'terms') => {
    Keyboard.dismiss()
    setReader({ intent: intent === 'form' && legalAccepted ? 'view' : intent, step })
    setReaderOpen(true)
  }

  // A Terms or Privacy link on the sign-up form: the reader, not the browser (which loses the gate).
  const openLegalLink = (path: string) => openReader('form', legalAccepted && path === '/privacy' ? 'privacy' : 'terms')

  const formErrors = (agreed: boolean) => signUpFieldErrors({ firstName, lastName, email, password, confirm, agreedToTerms: agreed })

  const handleSignUp = () => {
    setError(null)
    // Until the reader has been accepted, the checkbox isn't the member's job: only the typed fields are checked.
    const errors = formErrors(legalAccepted ? agreedToTerms : true)
    setSignUpErrors(errors)
    const first = firstInvalidSignUpField(errors)
    if (first) {
      setSignUpShake((n) => n + 1)
      warningHaptic()
      if (first !== 'terms') signUpRefs.current[first]?.focus()
      return
    }
    if (!legalAccepted) return openReader('form')
    void createAccount()
  }

  const createAccount = async () => {
    markLegalReviewed()
    setSubmitting(true)
    // Keeps the root layout from reacting to the brief unverified session.
    setChecking(true)
    try {
      const result = await signUpCustomer({ firstName, lastName, agreedToTerms: true, legalReviewed: true }, email.trim(), password, lang, API_BASE_URL)
      setPending({ variant: 'signup', email: result.email, idToken: result.idToken, send: result.send })
    } catch (err) {
      showAuthError(err)
    } finally {
      setChecking(false)
      setSubmitting(false)
    }
  }

  useEffect(() => {
    let cancelled = false
    isAppleSignInAvailable().then((available) => {
      if (!cancelled) setAppleAvailable(available)
    })
    return () => {
      cancelled = true
    }
  }, [])

  // Google or Apple from either tab: a new (or never finished) account
  // continues in the wizard; everyone else goes on in.
  const handleOAuth = async (provider: 'google' | 'apple', signIn: (lang: Lang) => Promise<CustomerSignInResult>) => {
    if (mode === 'signUp') markLegalReviewed()
    else clearLegalReview()
    setError(null)
    setBusinessAccount(false)
    setOAuthBusy(provider)
    setChecking(true)
    try {
      await setPersistence(auth, rememberMe ? devicePersistence : inMemoryPersistence)
      const result = await signIn(lang)
      if (result.status === 'businessAccount') setBusinessAccount(true)
      else if (result.status === 'signedIn') await afterSignIn(result.user.uid, result.preferredLanguage)
    } catch (err) {
      // Backing out of Google's or Apple's sheet isn't an error.
      if (!isAuthCancellation(err)) showAuthError(err, provider)
    } finally {
      setChecking(false)
      setOAuthBusy(null)
    }
  }

  // Native builds need a Google OAuth client ID per platform (see
  // auth/googleSignIn.ts); until then the button explains why.
  const startGoogle = () => handleOAuth('google', signInWithGoogle)
  const handleApple = () => handleOAuth('apple', signInWithApple)

  // On the sign-up tab the reader comes first; a member signing in is never asked.
  const handleGoogle = () => {
    if (!GOOGLE_SIGN_IN_CONFIGURED) {
      setError({ key: 'onb_googleUnavailable', code: null })
      return
    }
    if (mode === 'signUp' && !legalAccepted) return openReader('google')
    return startGoogle()
  }

  const pressApple = () => (mode === 'signUp' && !legalAccepted ? openReader('apple') : handleApple())

  const runAccepted = () => {
    if (reader.intent === 'google') void startGoogle()
    else if (reader.intent === 'apple') void handleApple()
    else if (reader.intent === 'form' && !firstInvalidSignUpField(formErrors(true))) void createAccount()
  }

  const handleLegalAccept = () => {
    setLegalAccepted(true)
    setAgreedToTerms(true)
    clearSignUpError('terms')
    setReaderOpen(false)
    // The web build's provider popup opens only from the tap itself; native waits for the sheet to be gone.
    if (Platform.OS === 'web') runAccepted()
  }

  // A new Google or Apple account that closes the reader before onboarding doesn't stay signed in.
  const declineTerms = async () => {
    const user = auth.currentUser
    if (user) await requestProfileDiscard(() => user.getIdToken(), API_BASE_URL)
    await signOut(auth)
    setWizard(null)
    setWizardShown(false)
    setRestoring(false)
    setOnboarding(false)
    cardOpacity.set(1)
    cardY.set(0)
    heroOpacity.set(1)
    switchMode('signIn')
  }

  // The celebration's "Let's explore": fade out, then open the gate; the
  // tabs fade in (root layout).
  const handleWizardComplete = () => fadeOutThen(() => setOnboarding(false))

  // The wizard rises and fades in once the card behind it has faded out.
  useEffect(() => {
    if (!wizardShown) return
    if (reduced) {
      cardY.set(0)
      cardOpacity.set(withTiming(1, { duration: ONB.reducedMs }))
      return
    }
    cardY.set(ONB.screenRisePx)
    cardY.set(withTiming(0, { duration: ONB.screenInMs, easing: SILK }))
    cardOpacity.set(withTiming(1, { duration: ONB.screenInMs, easing: SILK }))
  }, [wizardShown, reduced, cardY, cardOpacity])

  // The card and top bar rise in while the splash logo glides into the hero.
  useEffect(() => {
    if (!entering || phase !== 'settling') return
    cardY.set(withDelay(CARD_DELAY_MS, withSpring(0, ENTRANCE_SPRING)))
    cardOpacity.set(withDelay(CARD_DELAY_MS, withTiming(1, { duration: CARD_FADE_MS, easing: EASE_OUT })))
  }, [entering, phase, cardY, cardOpacity])

  const riseStyle = useAnimatedStyle(() => ({
    opacity: cardOpacity.get(),
    transform: [{ translateY: cardY.get() }],
  }))
  const fadeStyle = useAnimatedStyle(() => ({ opacity: cardOpacity.get() }))
  const heroFadeStyle = useAnimatedStyle(() => ({ opacity: heroOpacity.get() }))

  // Tell the splash where the hero sits so its logo can land exactly on it.
  // Measured again whenever anything that moves it lays out: the hero, the
  // card under it (the column is centred, so a taller card lifts the hero)
  // and the screen's frame (safe-area insets settling). A changed spot bends
  // the splash's glide to it (SplashScreen.tsx); an unchanged one is dropped.
  const lastHeroRect = useRef<string | null>(null)
  const reportHero = () => {
    if (phase === 'done') return
    heroRef.current?.measureInWindow((x, y, width, height) => {
      const key = [x, y, width, height].map((n) => Math.round(n * 2) / 2).join(',')
      if (key === lastHeroRect.current) return
      lastHeroRect.current = key
      setHeroRect({ x, y, width, height })
    })
  }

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
    setChecking(true)
    try {
      await setPersistence(auth, rememberMe ? devicePersistence : inMemoryPersistence)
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
      await afterSignIn(result.user.uid, result.preferredLanguage)
    } catch (err) {
      logAuthError(err)
      setEmail(verified.email)
      setPassword('')
      setConfirm('')
      switchMode('signIn')
      setError({ key: 'signupOtp_signInFailed', code: null })
      setSubmitting(false)
    } finally {
      setChecking(false)
    }
  }

  // Back from the code sheet: land on Sign In with the email filled in.
  const handleBackToSignIn = () => {
    if (pending) setEmail(pending.email)
    setPassword('')
    setConfirm('')
    setPending(null)
    switchMode('signIn')
  }

  // Android's back button: the email check and sign-up return to sign-in, sign-in stays (nothing is
  // behind it). While the onboarding wizard is up it answers first (it registers after this one).
  useBackGuard(() => {
    if (authBack({ pending: !!pending, mode }) === 'to-sign-in') handleBackToSignIn()
    return true
  })

  const signUp = mode === 'signUp'
  const busy = submitting || oauthBusy !== null
  // Google and Apple only: passkeys are website-only for now.
  const providers = providerOrder({ appleFirst, apple: appleAvailable })

  return (
    <View style={styles.safe}>
      {/* The entry screens' shared blue canvas: the splash fades off this same surface, so there is no seam. */}
      <BrandCanvas />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined} onLayout={reportHero}>
        {/* Sign In and Sign Up both fit one standard phone screen without scrolling (Sign Up's fields are `dense` below
            830pt of safe height); only the smallest phones (iPhone SE, 3-button Android in Russian or French) scroll Sign Up a little. The onboarding cards are sized to fit too. Scrolling remains as a fallback for very large accessibility
            text, and never bounces. */}
        <ScrollView
          showsVerticalScrollIndicator={false}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={[
            styles.content,
            { paddingTop: insets.top + canvas.headerTop, paddingLeft: insets.left, paddingRight: insets.right },
            floating && [styles.contentFloating, { paddingBottom: insets.bottom + 24 }],
            wizardShown && styles.contentCompact,
          ]}
          keyboardShouldPersistTaps="handled"
          alwaysBounceVertical={false}
        >
          <View style={[styles.main, floating && styles.boundedColumn]}>
            {/* The compact white lockup on the canvas, where the splash logo lands (the app lock's header sits in the
                same spot). Hidden until the splash hands over. */}
            {!wizardShown && !restoring && (
              <View
                ref={heroRef}
                collapsable={false}
                onLayout={reportHero}
                style={[styles.header, phase !== 'done' && styles.hidden]}
                accessible
                accessibilityRole="image"
                accessibilityLabel="GoLandly"
              >
                {/* Fades out with the card when the wizard takes over. */}
                <Animated.View style={heroFadeStyle}>
                  <BrandLockup scale={LOCKUP_SCALE} tone="onDark" />
                </Animated.View>
              </View>
            )}

            {!restoring && (
              <Animated.View
                style={[styles.card, floating ? styles.cardFloating : [styles.cardSheet, { paddingBottom: insets.bottom }], riseStyle]}
                onLayout={reportHero}
              >
                {wizardShown && wizard ? (
                  <OnboardingWizard uid={wizard.uid} name={onboardingName} draft={wizard.draft} onComplete={handleWizardComplete} onDecline={declineTerms} />
                ) : (
                  <>
                    <SegmentedControl
                      options={[
                        { value: 'signIn', label: t('login_title') },
                        { value: 'signUp', label: t('signup_title') },
                      ]}
                      value={mode}
                      onChange={switchMode}
                      style={styles.modeSwitch}
                    />
                    <SheetGap min={floating ? 18 : 10} grow={0} />

                    {error && <Notice message={withIsolatedCode(t(error.key), error.code)} />}
                    {verifiedNotice && !error && <Notice tone="info" message={t('signupOtp_verifiedSignIn')} />}
                    {businessAccount && (
                      <View style={styles.businessNotice}>
                        <Notice message={t('login_businessAccountError')} />
                        <Pressable accessibilityRole="link" onPress={() => openWeb('/business/login')} hitSlop={8} style={styles.pointer}>
                          <AppText style={[styles.link, styles.center]}>{t('login_businessAccountLink')}</AppText>
                        </Pressable>
                      </View>
                    )}

                    {/* Fields enter with a short fade on a mode switch; everything below glides to its new place (MODE_LAYOUT). */}
                    <Animated.View key={mode} entering={switched ? MODE_IN : undefined}>
                      {signUp ? (
                        <>
                          {/* Side by side from 360px up, stacked on the narrowest phones. */}
                          <View style={nameRow && styles.nameRow}>
                            <View style={nameRow && styles.nameCell}>
                              <TextField
                                label={t('onb_firstNameLabel')}
                                icon="user"
                                natural
                                value={firstName}
                                onChangeText={(v) => {
                                  setFirstName(v)
                                  clearSignUpError('firstName')
                                }}
                                ref={(el) => {
                                  signUpRefs.current.firstName = el
                                }}
                                error={signUpErrorText('firstName')}
                                shake={signUpShake}
                                dense={denseFields}
                                autoCapitalize="words"
                                autoComplete="given-name"
                                textContentType="givenName"
                                returnKeyType="next"
                                maxLength={50}
                              />
                            </View>
                            <View style={nameRow && styles.nameCell}>
                              <TextField
                                label={t('onb_lastNameLabel')}
                                natural
                                value={lastName}
                                onChangeText={(v) => {
                                  setLastName(v)
                                  clearSignUpError('lastName')
                                }}
                                ref={(el) => {
                                  signUpRefs.current.lastName = el
                                }}
                                error={signUpErrorText('lastName')}
                                shake={signUpShake}
                                dense={denseFields}
                                autoCapitalize="words"
                                autoComplete="family-name"
                                textContentType="familyName"
                                returnKeyType="next"
                                maxLength={50}
                              />
                            </View>
                          </View>
                          <TextField
                            label={t('signup_emailLabel')}
                            icon="mail"
                            value={email}
                            onChangeText={(v) => {
                              setEmail(v)
                              setEmailLeft(false)
                              clearSignUpError('email')
                            }}
                            onBlur={() => setEmailLeft(true)}
                            ref={(el) => {
                              signUpRefs.current.email = el
                            }}
                            error={signUpErrorText('email')}
                            shake={signUpShake}
                            dense={denseFields}
                            autoCapitalize="none"
                            autoComplete="email"
                            keyboardType="email-address"
                            textContentType="emailAddress"
                            returnKeyType="next"
                          />
                          <EmailTypoHint
                            value={emailLeft ? email : ''}
                            message={t('email_didYouMean')}
                            actionLabel={t('email_useSuggestion')}
                            onApply={(fixed) => {
                              setEmail(fixed)
                              setEmailLeft(false)
                            }}
                          />
                          <TextField
                            label={t('onb_createPasswordLabel')}
                            showLabel
                            icon="lock"
                            value={password}
                            onChangeText={(v) => {
                              setPassword(v)
                              clearSignUpError('password')
                            }}
                            ref={(el) => {
                              signUpRefs.current.password = el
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
                            dense={denseFields}
                            secureTextEntry
                            autoComplete="new-password"
                            textContentType="newPassword"
                            returnKeyType="next"
                          />
                          <PasswordRequirements password={password} visible={passwordFocused} />
                          <TextField
                            label={t('onb_confirmPasswordLabel')}
                            showLabel
                            icon="lock"
                            value={confirm}
                            onChangeText={(v) => {
                              setConfirm(v)
                              clearSignUpError('confirm')
                            }}
                            ref={(el) => {
                              signUpRefs.current.confirm = el
                            }}
                            error={signUpErrorText('confirm')}
                            shake={signUpShake}
                            dense={denseFields}
                            secureTextEntry
                            autoComplete="new-password"
                            textContentType="newPassword"
                            returnKeyType="go"
                            onSubmitEditing={handleSignUp}
                          />
                          <View style={styles.consent}>
                            <Checkbox
                              label={<ConsentText template={t('signup_terms_agree')} t={t} onOpen={openLegalLink} />}
                              accessibilityLabel={consentPlainText(t('signup_terms_agree'), { terms: t('legal_terms_link'), privacy: t('legal_privacy_link') })}
                              checked={agreedToTerms}
                              onChange={(checked) => {
                                if (checked && !legalAccepted) return openReader('form')
                                setAgreedToTerms(checked)
                                if (checked) clearSignUpError('terms')
                              }}
                              invalid={!!signUpErrors.terms}
                            />
                            {signUpErrors.terms && (
                              <AppText accessibilityRole="alert" style={styles.consentError}>{t('signup_termsRequired')}</AppText>
                            )}
                            {/* The optional marketing email opt-in is not asked here: it has its own unticked card in
                                setup (OnboardingWizard 'updates'), apart from the mandatory Terms consent. */}
                          </View>
                          <View style={styles.cta}>
                            <Button
                              label={submitting ? t('onb_createAccountBusy') : t('onb_createAccount')}
                              onPress={handleSignUp}
                              busy={submitting}
                              // Always pressable: an incomplete form says what's missing instead of greying out.
                              disabled={oauthBusy !== null}
                              large
                              arrow
                            />
                          </View>
                        </>
                      ) : (
                        <>
                          <TextField
                            label={t('login_emailLabel')}
                            icon="mail"
                            value={email}
                            onChangeText={setEmail}
                            autoCapitalize="none"
                            autoComplete="email"
                            keyboardType="email-address"
                            textContentType="emailAddress"
                            returnKeyType="next"
                          />
                          <TextField
                            label={t('login_passwordLabel')}
                            icon="lock"
                            value={password}
                            onChangeText={setPassword}
                            secureTextEntry
                            autoComplete="current-password"
                            textContentType="password"
                            returnKeyType="go"
                            onSubmitEditing={handleSubmit}
                          />
                          <View style={styles.actionRow}>
                            <Checkbox label={t('login_rememberMe')} checked={rememberMe} onChange={setRememberMe} />
                            <Pressable
                              accessibilityRole="link"
                              onPress={() => openWebSheet('/forgot-password')}
                              hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
                              style={styles.pointer}
                            >
                              <AppText style={styles.forgotText}>{t('login_forgotLink')}</AppText>
                            </Pressable>
                          </View>
                          <Button
                            label={submitting ? t('login_submitBtnBusy') : t('login_submitBtn')}
                            onPress={handleSubmit}
                            busy={submitting}
                            disabled={!email || !password || oauthBusy !== null}
                            large
                            arrow
                          />
                        </>
                      )}
                    </Animated.View>

                    <SheetGap min={floating ? 16 : 10} grow={0} />
                    <Animated.View layout={MODE_LAYOUT} style={styles.divider}>
                      <View style={styles.rule} />
                      <AppText style={styles.or}>{t('login_orDivider')}</AppText>
                      <View style={styles.rule} />
                    </Animated.View>
                    <SheetGap min={floating ? 14 : 8} grow={0} />
                    {/* Two equal 48pt buttons side by side, in render order (VoiceOver and TalkBack follow it): the
                        provider's own name shows, the full localized action is what a screen reader says. Apple keeps
                        its black fill and is never smaller than Google (Apple HIG). */}
                    <Animated.View layout={MODE_LAYOUT} style={styles.providerRow}>
                      {providers.map((provider) => (
                        <View key={provider} style={styles.providerCell}>
                          {provider === 'apple' ? (
                            <ProviderTile
                              provider={provider}
                              compact
                              shortLabel="Apple"
                              label={t(signUp ? 'signup_appleBtn' : 'login_appleBtn')}
                              busy={oauthBusy === 'apple'}
                              disabled={busy}
                              onPress={pressApple}
                            />
                          ) : (
                            <ProviderTile
                              provider={provider}
                              compact
                              shortLabel="Google"
                              label={t(signUp ? 'signup_googleBtn' : 'login_googleBtn')}
                              busy={oauthBusy === 'google'}
                              disabled={busy}
                              onPress={handleGoogle}
                            />
                          )}
                        </View>
                      ))}
                    </Animated.View>

                    {/* The footer, the same on both tabs: the Google / Apple disclosure (either can create an account), then
                        the accessibility statement. No "Sign up" / "Sign in" prompt: the segmented control above switches
                        tabs. It rests at the foot of the sheet; the gap above it (SheetGap) takes what the others leave. */}
                    <SheetGap min={floating ? 18 : 10} grow={1.5} />
                    {!pending && (
                      <Animated.View layout={MODE_LAYOUT} style={[styles.footer, fadeStyle]}>
                        <AppText style={styles.disclosure}>
                          <ConsentText template={t('auth_google_disclosure')} t={t} onOpen={signUp ? openLegalLink : openWebSheet} />
                        </AppText>
                        <View style={styles.footerRow}>
                          <Pressable accessibilityRole="link" onPress={() => openWebSheet(`/accessibility?lang=${lang}`)} style={[styles.footerLink, styles.pointer]}>
                            <AppText style={styles.a11yLinkText}>{t('a11y_title')}</AppText>
                          </Pressable>
                        </View>
                      </Animated.View>
                    )}
                  </>
                )}
              </Animated.View>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
      <LegalReaderSheet
        visible={readerOpen}
        initialStep={reader.step}
        acceptLabel={t(reader.intent === 'google' || reader.intent === 'apple' ? 'legal_reader_accept_oauth' : 'legal_reader_accept')}
        onAccept={handleLegalAccept}
        onClosed={Platform.OS === 'web' ? undefined : runAccepted}
        onClose={() => setReaderOpen(false)}
      />
      {pending && (
        <OtpSheet
          signup={{ getIdToken: () => Promise.resolve(pending.idToken), initialSend: pending.send }}
          target={{ kind: 'email', email: pending.email }}
          resendIn={OTP_RESEND_SECONDS}
          onClose={handleBackToSignIn}
          onVerified={handleOtpVerified}
          onEnded={handleBackToSignIn}
        />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: canvas.mid },
  flex: { flex: 1 },
  // A phone: the column runs edge to edge and the sheet reaches the bottom edge (its padding clears the home indicator).
  content: { flexGrow: 1 },
  // A tablet, an unfolded foldable or a wide browser window: one 440pt column, the sheet a floating card in it.
  contentFloating: { justifyContent: 'center', paddingHorizontal: 24, ...webOnly({ minHeight: VIEWPORT_HEIGHT }) },
  // Onboarding: no header, so the sheet starts just under the status bar.
  contentCompact: {},
  main: { flexGrow: 1 },
  boundedColumn: { flexGrow: 0, width: '100%', maxWidth: 440, alignSelf: 'center', ...webOnly({ marginHorizontal: 'auto' }) },
  // The compact lockup (LOCKUP_SCALE), with room under it before the sheet.
  header: { alignSelf: 'center', marginBottom: 12 },
  hidden: { opacity: 0 },
  // The white sheet over the canvas. Layered shadow lifting it off the blue; boxShadow renders natively on the New
  // Architecture and on web alike.
  card: {
    backgroundColor: canvas.sheet,
    paddingHorizontal: 20,
    paddingTop: 16,
    borderCurve: 'continuous',
    boxShadow: '0 -12px 40px rgba(0, 16, 64, 0.28)',
  },
  // A phone: rounded top corners, filling the rest of the screen.
  cardSheet: { flexGrow: 1, borderTopLeftRadius: canvas.sheetRadius, borderTopRightRadius: canvas.sheetRadius },
  // Wide: a floating card with all four corners rounded.
  cardFloating: {
    borderRadius: canvas.sheetRadius,
    padding: 28,
    boxShadow: '0 1px 2px rgba(0, 16, 64, 0.10), 0 24px 56px -12px rgba(0, 16, 64, 0.45)',
    ...webOnly({ padding: 32 }),
  },
  modeSwitch: {},
  nameRow: { flexDirection: 'row', gap: 12 },
  nameCell: { flex: 1, minWidth: 0 },
  cta: { marginTop: 0 },
  consent: { marginTop: 2, marginBottom: 14 },
  consentError: { marginTop: 8, fontSize: 13, fontWeight: '600', color: colors.danger },
  center: { textAlign: 'center' },
  businessNotice: { marginBottom: 16 },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
    marginTop: -2,
    marginBottom: 20,
  },
  forgotText: { fontSize: 13, fontWeight: '700', color: colors.brand },
  pointer: webOnly({ cursor: 'pointer' }),
  link: { fontSize: 14, fontWeight: '700', color: colors.brand },
  divider: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  providerRow: { flexDirection: 'row', gap: 12, alignSelf: 'stretch' },
  providerCell: { flex: 1, minWidth: 0 },
  rule: { flex: 1, height: 1, backgroundColor: colors.border },
  or: { fontSize: 12, fontWeight: '600', color: colors.textFaint, textTransform: 'uppercase' },
  footer: { alignItems: 'center' },
  // Centred in both directions (overrides AppText's reading-side alignment).
  disclosure: { fontSize: 12, lineHeight: 16, color: colors.textMuted, textAlign: 'center' },
  // The accessibility statement, centred on its own row, a 44pt target.
  footerRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: 2 },
  footerLink: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 2 },
  a11yLinkText: { fontSize: 13, color: colors.textMuted, textDecorationLine: 'underline', textAlign: 'center' },
})
