import { unregisterPushBeforeSignOut } from '../lib/push/pushDevice'
import { createContext, memo, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { AppState, Pressable, StyleSheet, View, useWindowDimensions, type AppStateStatus, type StyleProp, type ViewStyle } from 'react-native'
import Animated, { Easing, Extrapolation, interpolate, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { signOut } from 'firebase/auth'
import { appLockOn, DEFAULT_APP_LOCK_DELAY, entryExpired, isLongerDelay, shouldRelock, type AppLockDelay } from '@shared/auth/appLockPolicy'
import { formatLastEntry, greetingKey, greetingPeriod, resolveLastEntry } from '@shared/auth/greeting'
import { greetingName } from '@shared/auth/names'
import { LOCK_RISE, UNLOCK } from '@shared/brand/onboardingMotion'
import { auth } from '@shared/firebase/config'
import { useBackGuard } from '../lib/useBackGuard'
import { useAuth } from '@shared/firebase/useAuth'
import { useMemberProfile } from '@shared/firebase/useMemberProfile'
import type { TranslationKey } from '@shared/i18n/translations'
import AppText from '../components/AppText'
import BiometricGlyph from '../components/BiometricGlyph'
import BrandCanvas from '../components/BrandCanvas'
import { BrandLockup, LOCKUP_SCALE } from '../components/BrandHero'
import Button from '../components/Button'
import { EmblemToneProvider, StaticEmblem } from '../components/Emblem'
import { useEntrance } from '../components/Entrance'
import { LOCK_RISE_PROGRESS } from '../lib/splashMotion'
import Notice from '../components/Notice'
import { useLang } from '../i18n/LangProvider'
import { impact, success as successHaptic } from '../lib/haptics'
import { webOnly } from '../lib/webStyles'
import { canvas, colors } from '../theme'
import {
  APP_LOCK_SUPPORTED,
  authenticate,
  biometricStatus,
  getAppLockDelay,
  getAppLockSetting,
  getLastEntry,
  recordLastEntry,
  setAppLockDelay,
  setAppLockEnabled,
  type BiometricKind,
  type BiometricStatus,
} from './biometricLock'

// The app lock (on by default wherever the device has biometrics set up; the
// member can turn it off in Privacy & Security): with it on, a session
// restored at launch, or one coming back after longer in the background than
// the member's chosen delay (immediately, 1 minute by default, or 5 minutes),
// waits behind the lock screen until Face ID / Touch ID / the
// fingerprint (or the device passcode) confirms the member. A saved session
// unused for more than 30 days (SESSION_MAX_IDLE_MS) ends at launch instead:
// the login form opens with the email filled in. The tabs stay mounted under
// it, so unlocking is instant. Whenever the app isn't active the privacy
// cover hides the screen, so the app switcher's snapshot never shows a pass.
// The lock screen greets the member by first name for the time of day above
// one card (the biometric glyph, "Unlock with Face ID" and the password
// link) and waits: the system prompt opens only when the member taps the
// button or the glyph (a light haptic either way), a cancelled prompt leaves
// the screen up to try again, and after three cancelled or failed tries a notice
// points to "Sign in with password instead", which signs out to the login
// screen with the email filled in. A sign-in made on the login screen is
// never locked: the member just proved who they are. Every unlock, sign-in
// here, and opening of the app unlocked is recorded on the device as the
// last entry, which restarts the 30-day clock.

export const APP_LOCK_MAX_TRIES = 3

interface AppLockContextValue {
  /** Hardware, enrolment and the kind of biometrics; null until read (or on web). */
  status: BiometricStatus | null
  /** The lock is on for the signed-in member on this device. */
  enabled: boolean
  /** How long the app may stay in the background before coming back asks again. */
  delay: AppLockDelay
  /** Changes the delay; a longer one asks for a biometric check first (false if the member cancelled). */
  setDelay: (next: AppLockDelay) => Promise<boolean>
  /** Turns the lock on or off after a successful biometric check; false if the member cancelled. */
  setEnabled: (on: boolean) => Promise<boolean>
  /** Reads hardware and enrolment again (after a visit to the device settings). */
  refreshStatus: () => Promise<void>
  /** "Sign out of all devices": the lock comes off for this account too. */
  clearForSignOutEverywhere: () => Promise<void>
  /** Whether the launch session's lock state has been read (the navigator waits for it). */
  known: boolean
  locked: boolean
  covered: boolean
  tries: number
  /** When the screen locked: the greeting is for that time of day. */
  lockedAt: Date | null
  /** The member's last entry on this device before the lock engaged (ISO), for "Last sign-in". */
  lastEntry: string | null
  /** The system prompt is open (the glyph's ring pulses). */
  promptOpen: boolean
  unlock: () => Promise<void>
  signInWithPasswordInstead: () => Promise<void>
  /** The email of the member who chose "Sign in with password instead", for the login form. */
  prefillEmail: string | null
  clearPrefillEmail: () => void
}

const AppLockContext = createContext<AppLockContextValue | null>(null)

export function methodKey(kind: BiometricKind): TranslationKey {
  return `applock_method_${kind}`
}

export function AppLockProvider({ children }: { children: ReactNode }) {
  const { t } = useLang()
  const { user, loading } = useAuth()
  const uid = user?.emailVerified ? user.uid : null
  const [status, setStatus] = useState<BiometricStatus | null>(null)
  const [enabledFor, setEnabledFor] = useState<{ uid: string; on: boolean } | null>(null)
  const [delayFor, setDelayFor] = useState<{ uid: string; delay: AppLockDelay } | null>(null)
  const [locked, setLocked] = useState(false)
  const [covered, setCovered] = useState(false)
  const [tries, setTries] = useState(0)
  const [lockedAt, setLockedAt] = useState<Date | null>(null)
  const [promptOpen, setPromptOpen] = useState(false)
  const [lastEntry, setLastEntry] = useState<string | null>(null)
  const [prefillEmail, setPrefillEmail] = useState<string | null>(null)
  // The uid restored at launch (null: nobody); undefined until auth has loaded.
  const launchUid = useRef<string | null | undefined>(undefined)
  const backgroundedAt = useRef<number | null>(null)
  // The system prompt itself makes iOS report "inactive"; that's not leaving the app.
  const prompting = useRef(false)
  const enabled = !!uid && enabledFor?.uid === uid && enabledFor.on
  const delay = uid && delayFor?.uid === uid ? delayFor.delay : DEFAULT_APP_LOCK_DELAY
  const enabledRef = useRef(enabled)
  const delayRef = useRef(delay)
  const lockedRef = useRef(locked)
  const uidRef = useRef(uid)
  useEffect(() => {
    enabledRef.current = enabled
    delayRef.current = delay
    lockedRef.current = locked
    uidRef.current = uid
  }, [enabled, delay, locked, uid])

  // Declared before the flag read below, so it has run by the time that reads it.
  useEffect(() => {
    if (!loading && launchUid.current === undefined) launchUid.current = uid
  }, [loading, uid])

  const engageLock = useCallback(() => {
    setLocked(true)
    setLockedAt(new Date())
  }, [])

  // Read whenever the lock engages, before the unlock records a new one.
  useEffect(() => {
    if (!locked || !uid || !APP_LOCK_SUPPORTED) return
    let cancelled = false
    getLastEntry(uid).then((at) => {
      if (!cancelled) setLastEntry(at)
    })
    return () => {
      cancelled = true
    }
  }, [locked, lockedAt, uid])

  const refreshStatus = useCallback(async () => {
    if (!APP_LOCK_SUPPORTED) return
    setStatus(await biometricStatus())
  }, [])

  useEffect(() => {
    if (!APP_LOCK_SUPPORTED) return
    let cancelled = false
    biometricStatus().then((next) => {
      if (!cancelled) setStatus(next)
    })
    return () => {
      cancelled = true
    }
  }, [])

  // Each account's choice, the device's biometrics and its last entry, read
  // when it signs in. The launch session ends if it's been idle too long
  // (`known` stays false meanwhile, so the tabs never show), otherwise locks
  // at once if the lock is on; any other sign-in starts unlocked. (Signed
  // out, `enabled` is false, so a leftover lock never shows.)
  useEffect(() => {
    if (!uid || !APP_LOCK_SUPPORTED) return
    let cancelled = false
    Promise.all([getAppLockSetting(uid), biometricStatus(), getLastEntry(uid), getAppLockDelay(uid)]).then(([setting, current, lastEntry, savedDelay]) => {
      if (cancelled) return
      setStatus(current)
      const launchSession = launchUid.current === uid
      // Only the first read can be the launch session's.
      launchUid.current = null
      const on = appLockOn(setting, current)
      const proceed = () => {
        setDelayFor({ uid, delay: savedDelay })
        setEnabledFor({ uid, on })
        if (on && launchSession) engageLock()
        else setLocked(false)
        // A sign-in made here, or a launch with nothing to unlock (or no entry
        // yet), is an entry; a locked launch's comes with its unlock.
        if (!launchSession || !on || !lastEntry) recordLastEntry(uid)
      }
      if (launchSession && entryExpired(lastEntry, Date.now())) {
        setPrefillEmail(auth.currentUser?.email ?? null)
        unregisterPushBeforeSignOut(auth.currentUser)
          .then(() => signOut(auth))
          .catch(proceed)
        return
      }
      proceed()
    })
    return () => {
      cancelled = true
    }
  }, [uid, engageLock])

  useEffect(() => {
    if (!APP_LOCK_SUPPORTED) return
    const onChange = (next: AppStateStatus) => {
      if (next === 'active') {
        setCovered(false)
        const away = backgroundedAt.current
        backgroundedAt.current = null
        if (enabledRef.current && away !== null && shouldRelock(Date.now() - away, delayRef.current)) {
          setTries(0)
          engageLock()
        } else if (uidRef.current && !lockedRef.current) {
          // Back in the app unlocked: an entry, like a launch without the lock.
          recordLastEntry(uidRef.current)
        }
        refreshStatus()
        return
      }
      if (prompting.current) return
      setCovered(true)
      if (next === 'background' && backgroundedAt.current === null) backgroundedAt.current = Date.now()
    }
    const sub = AppState.addEventListener('change', onChange)
    return () => sub.remove()
  }, [refreshStatus, engageLock])

  const prompt = useCallback(
    async (promptMessage: string) => {
      prompting.current = true
      setPromptOpen(true)
      try {
        return await authenticate({ promptMessage, cancelLabel: t('applock_cancel'), fallbackLabel: t('applock_usePasscode') })
      } finally {
        prompting.current = false
        setPromptOpen(false)
      }
    },
    [t]
  )

  const unlock = useCallback(async () => {
    if (prompting.current) return
    const result = await prompt(t('applock_unlockPrompt'))
    if (result.success) {
      setLocked(false)
      setTries(0)
      successHaptic()
      if (uid) recordLastEntry(uid)
      return
    }
    // The system took the prompt away (another app, a call): not the member's try.
    if (result.error === 'app_cancel' || result.error === 'system_cancel') return
    // Locked out, or nothing left to check with: only the password route is left.
    const deadEnd = ['lockout', 'passcode_not_set', 'not_enrolled', 'not_available'].includes(result.error)
    setTries((n) => (deadEnd ? APP_LOCK_MAX_TRIES : n + 1))
  }, [prompt, t, uid])

  // The lock stays on for this account; the login form opens with its email filled in.
  // (A session idle for more than 30 days ends the same way, at launch.)
  const signInWithPasswordInstead = useCallback(async () => {
    setPrefillEmail(auth.currentUser?.email ?? null)
    setLocked(false)
    setTries(0)
    await unregisterPushBeforeSignOut(auth.currentUser)
    await signOut(auth).catch(() => {})
  }, [])

  const clearPrefillEmail = useCallback(() => setPrefillEmail(null), [])

  const setEnabled = useCallback(
    async (on: boolean) => {
      if (!uid) return false
      const current = await biometricStatus()
      setStatus(current)
      if (on && (!current.hardware || !current.enrolled)) return false
      const label = t(methodKey(current.kind))
      const result = await prompt(t(on ? 'applock_enablePrompt' : 'applock_disablePrompt').replace('{method}', label))
      if (!result.success) return false
      try {
        await setAppLockEnabled(uid, on)
      } catch {
        return false
      }
      setEnabledFor({ uid, on })
      if (on) successHaptic()
      return true
    },
    [uid, prompt, t]
  )

  const setDelay = useCallback(
    async (next: AppLockDelay) => {
      if (!uid) return false
      // A longer delay weakens the lock, so it asks like turning the lock off does.
      if (isLongerDelay(delay, next)) {
        const current = await biometricStatus()
        setStatus(current)
        const label = t(methodKey(current.kind))
        const result = await prompt(t('applock_delayPrompt').replace('{method}', label))
        if (!result.success) return false
      }
      try {
        await setAppLockDelay(uid, next)
      } catch {
        return false
      }
      setDelayFor({ uid, delay: next })
      return true
    },
    [uid, delay, prompt, t]
  )

  // Recorded as the member's choice, so the next sign-in doesn't turn it back on by default.
  const clearForSignOutEverywhere = useCallback(async () => {
    if (!uid) return
    await setAppLockEnabled(uid, false).catch(() => {})
    setEnabledFor({ uid, on: false })
  }, [uid])

  // Known once the launch session's lock is decided (or there's nothing to read).
  const known = !loading && (!uid || !APP_LOCK_SUPPORTED || enabledFor?.uid === uid)

  return (
    <AppLockContext.Provider
      value={{
        status,
        enabled,
        delay,
        setDelay,
        setEnabled,
        refreshStatus,
        clearForSignOutEverywhere,
        known,
        locked: locked && enabled,
        covered: covered && enabled,
        tries,
        lockedAt,
        lastEntry,
        promptOpen,
        unlock,
        signInWithPasswordInstead,
        prefillEmail,
        clearPrefillEmail,
      }}
    >
      {children}
    </AppLockContext.Provider>
  )
}

export function useAppLock() {
  const ctx = useContext(AppLockContext)
  if (!ctx) throw new Error('useAppLock must be used within an AppLockProvider')
  return ctx
}

const UNLOCK_EASE = Easing.bezier(...UNLOCK.curve)
// However the exit animation ends, the lock screen is unmounted by then.
const EXIT_MAX_MS = UNLOCK.ms + 400

/**
 * The lock screen and the privacy cover, drawn above every screen by the
 * root navigator. The system prompt opens only when the member taps the
 * glyph or the unlock button.
 *
 * At launch it mounts under the splash as soon as the launch is known to be
 * locked (during the intro, not on the glide's first frame), reports where
 * its header lockup sits (the splash logo glides onto it) and keeps the
 * lockup hidden until the glide lands; the hub, greeting and actions rise
 * in off the glide's own progress. Both are read on the UI thread
 * (Entrance.tsx `glide`, `landed`), so nothing here re-renders mid-glide.
 * `settled`: the app's screens are mounted under it (_layout.tsx); the
 * hub's breathing waits for that, so it never stutters through their mount.
 */
export function AppLockOverlay({ settled }: { settled: boolean }) {
  const { t, ready: langReady } = useLang()
  const { user } = useAuth()
  const { status, locked, covered, tries, lockedAt, lastEntry, promptOpen, unlock, signInWithPasswordInstead } = useAppLock()
  const insets = useSafeAreaInsets()
  const reduced = useReducedMotion()
  const { phase, setLockRect, landed } = useEntrance()
  const lockupRef = useRef<View>(null)
  // A tablet or an unfolded foldable: the sheet floats as a card instead of reaching the bottom edge.
  const wide = useWindowDimensions().width >= 600

  // Locked, or under the privacy cover: Android's back button does nothing (it would pop the
  // screens underneath, or leave the app, around the lock).
  useBackGuard(() => true, locked || covered)

  // The lock screen stays mounted through its exit: `shown` turns on with the
  // lock and off only once the exit has played (or the privacy cover takes
  // over), so it leaves as one piece, logo and all, and nothing of it stays
  // over the app. Leaving, it ignores touches.
  const [shown, setShown] = useState(false)
  if (locked && langReady && !shown) setShown(true)
  if (covered && !locked && shown) setShown(false)
  const leaving = shown && !locked
  const exit = useSharedValue(0)
  useEffect(() => {
    if (!leaving) {
      exit.set(0)
      return
    }
    // The dissolve and the drift: UNLOCK.ms on UNLOCK's curve, while the
    // screens under it rise in (_layout.tsx). Reduced motion: gone at once.
    const done = () => setShown(false)
    exit.set(withTiming(1, { duration: reduced ? 0 : UNLOCK.ms, easing: UNLOCK_EASE }, (fin) => fin && scheduleOnRN(done)))
    const timer = setTimeout(done, EXIT_MAX_MS)
    return () => clearTimeout(timer)
  }, [leaving, reduced, exit])
  const exitStyle = useAnimatedStyle(() => ({
    opacity: 1 - exit.get(),
    transform: [{ scale: 1 + (UNLOCK.scaleTo - 1) * exit.get() }],
  }))
  // The header lockup shows in the very frame the splash logo lands on it.
  const lockupStyle = useAnimatedStyle(() => ({ opacity: landed.get() }))

  if (!shown) {
    if (!locked && !covered) return null
    // The privacy cover; until the saved language is read, a lock shows it too
    // (wordless, never English text first).
    return (
      <View style={[StyleSheet.absoluteFill, styles.cover]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <BrandCanvas />
        <View style={styles.coverMark}>
          <EmblemToneProvider tone="onDark">
            <StaticEmblem />
          </EmblemToneProvider>
        </View>
      </View>
    )
  }

  const kind = status?.kind ?? 'biometrics'
  const method = t(methodKey(kind))
  const exhausted = tries >= APP_LOCK_MAX_TRIES
  // The entry stored on this device, else Firebase's last sign-in; hidden without either.
  const lastAt = resolveLastEntry(lastEntry, user?.metadata.lastSignInTime)
  const lastLine = lastAt && t('applock_lastEntry').replace('{time}', formatLastEntry(lastAt))
  const unlockTapped = () => {
    impact()
    unlock()
  }
  // Under the splash, tell it where the lockup sits.
  const reportLockup = () => {
    if (phase === 'done') return
    lockupRef.current?.measureInWindow((x, y, width, height) => setLockRect({ x, y, width, height }))
  }

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, styles.lock, exitStyle]}
      pointerEvents={leaving ? 'none' : 'auto'}
      accessibilityViewIsModal={!leaving}
      accessibilityElementsHidden={leaving}
      importantForAccessibility={leaving ? 'no-hide-descendants' : 'auto'}
    >
      {/* The entry screens' shared blue canvas (the splash fades off this same surface). */}
      <BrandCanvas />
      <View style={styles.screen}>
        {/* The blue band: the brand where the splash logo lands (the login screen's header spot), then the hub. */}
        <View style={[styles.band, { paddingTop: insets.top + 12, paddingLeft: insets.left + 24, paddingRight: insets.right + 24 }]}>
          <View
            ref={lockupRef}
            collapsable={false}
            onLayout={reportLockup}
            style={styles.brand}
            accessible
            accessibilityRole="image"
            accessibilityLabel="GoLandly"
          >
            <Animated.View style={lockupStyle}>
              <BrandLockup scale={LOCKUP_SCALE} tone="onDark" />
            </Animated.View>
          </View>

          <Rise reduced={reduced} style={styles.hub}>
            <BiometricGlyph
              kind={kind}
              tone="onDark"
              pulsing={promptOpen}
              breathing={settled}
              onPress={unlock}
              label={t('applock_glyphLabel').replace('{method}', method)}
            />
          </Rise>
        </View>

        {/* The white sheet: the greeting, when the member last came in, unlock, then the password route. */}
        <Rise reduced={reduced}
          style={[
            styles.sheet,
            wide
              ? [styles.sheetFloating, { marginBottom: insets.bottom + 24 }]
              : { paddingBottom: insets.bottom + 16, paddingLeft: insets.left + 24, paddingRight: insets.right + 24 },
          ]}
        >
          <View style={styles.sheetColumn}>
            <LockGreeting lockedAt={lockedAt} />
            {lastLine && <AppText style={styles.lastEntry}>{lastLine}</AppText>}
            <View style={styles.actions}>
              {exhausted && <Notice message={t('applock_tooMany')} />}
              <Button label={t('applock_unlock')} onPress={unlockTapped} busy={promptOpen} height={50} />
              <Pressable onPress={signInWithPasswordInstead} accessibilityRole="button" style={styles.link} hitSlop={8}>
                <AppText style={styles.linkText}>{t('applock_passwordInstead')}</AppText>
              </Pressable>
            </View>
          </View>
        </Rise>
      </View>
    </Animated.View>
  )
}

// Hidden under the splash, rising in off the splash glide's own progress
// (LOCK_RISE_PROGRESS of it), so it moves frame for frame with the logo on
// the UI thread; shown in full once the splash has landed or crossfaded
// (`landed`), so it's already in place whenever the lock engages later.
// Reduced motion: no travel, it only fades with the crossfade.
function Rise({ reduced, style, children }: { reduced: boolean; style: StyleProp<ViewStyle>; children: ReactNode }) {
  const { glide, landed } = useEntrance()
  const riseStyle = useAnimatedStyle(() => {
    const shown = Math.max(interpolate(glide.get(), LOCK_RISE_PROGRESS, [0, 1], Extrapolation.CLAMP), landed.get())
    return { opacity: shown, transform: [{ translateY: reduced ? 0 : LOCK_RISE.risePx * (1 - shown) }] }
  })
  return <Animated.View style={[style, riseStyle]}>{children}</Animated.View>
}

// The greeting, on its own: the member's profile (and so the first name)
// often arrives after the lock screen is up, and only this line re-renders
// for it. Profile first, then the account's own name (on the device, so it
// works offline at launch).
const LockGreeting = memo(function LockGreeting({ lockedAt }: { lockedAt: Date | null }) {
  const { t } = useLang()
  const { user } = useAuth()
  const { profile } = useMemberProfile(user)
  const name = greetingName(profile, user?.displayName)
  const greeting = t(greetingKey(greetingPeriod((lockedAt ?? new Date()).getHours()), !!name)).replace('{name}', name ?? '')
  return (
    <AppText accessibilityRole="header" style={styles.greeting} numberOfLines={2}>
      {greeting}
    </AppText>
  )
})

const styles = StyleSheet.create({
  cover: { backgroundColor: canvas.mid, alignItems: 'center', justifyContent: 'center', zIndex: 1000 },
  coverMark: { width: 72, height: 69 },
  lock: { backgroundColor: canvas.mid, zIndex: 1000 },
  // Split like the login screen: the blue band above (brand, hub), the white sheet below (greeting, actions).
  screen: { flex: 1 },
  band: { flex: 1, alignItems: 'center' },
  // The compact lockup, in the login header's spot (splashMotion.ts lockupTarget).
  brand: { alignItems: 'center', marginBottom: 8 },
  hub: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 16 },
  sheet: {
    backgroundColor: canvas.sheet,
    borderTopLeftRadius: canvas.sheetRadius,
    borderTopRightRadius: canvas.sheetRadius,
    borderCurve: 'continuous',
    paddingTop: 28,
    alignItems: 'center',
    boxShadow: '0 -12px 40px rgba(0, 16, 64, 0.28)',
  },
  // Wide: a floating card in a 440pt column.
  sheetFloating: { alignSelf: 'center', width: '100%', maxWidth: 440, borderRadius: canvas.sheetRadius, paddingHorizontal: 28, paddingBottom: 24 },
  sheetColumn: { width: '100%', maxWidth: 420 },
  greeting: { fontSize: 26, lineHeight: 34, fontWeight: '700', letterSpacing: -0.3, color: colors.heading, textAlign: 'center' },
  lastEntry: { fontSize: 14, lineHeight: 20, color: colors.textMuted, textAlign: 'center', marginTop: 6, fontVariant: ['tabular-nums'] },
  actions: { gap: 8, marginTop: 24 },
  link: { alignSelf: 'center', minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, ...webOnly({ cursor: 'pointer' }) },
  linkText: { fontSize: 15, fontWeight: '600', color: colors.brand, textAlign: 'center' },
})
