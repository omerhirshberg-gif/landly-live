import { type Href, router, Stack, usePathname } from 'expo-router'
import * as NativeSplash from 'expo-splash-screen'
import { StatusBar } from 'expo-status-bar'
import { useCallback, useEffect, useRef, useState } from 'react'
import { I18nManager, LogBox, StyleSheet, View } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { ONB, UNLOCK } from '@shared/brand/onboardingMotion'
import { AuthProvider } from '@shared/firebase/AuthProvider'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { setOffersApiBase } from '@shared/offers/offersApi'
import { offersStore } from '@shared/firebase/offers'
import { useWishlistErrors } from '@shared/firebase/useWishlist'
import { warning } from '../lib/haptics'
import { WishlistProvider } from '@shared/firebase/WishlistProvider'
import { VouchersProvider } from '@shared/firebase/VouchersProvider'
import { useAuth } from '@shared/firebase/useAuth'
import { AppLockOverlay, AppLockProvider, useAppLock } from '../auth/AppLock'
import { useDeviceSession } from '../lib/deviceSession'
import { usePushNotifications } from '../lib/push/usePushNotifications'
import { rootSignedIn, SignInGateProvider, useSignInGate } from '../auth/SignInGate'
import { AvatarPeekProvider } from '../components/AvatarViewer'
import DevEnvironmentBadge from '../components/DevEnvironmentBadge'
import { EntranceProvider } from '../components/Entrance'
import SplashScreen, { type Handoff } from '../components/SplashScreen'
import FatalErrorGate from '../components/FatalErrorGate'
import RouteErrorBoundary from '../components/RouteErrorBoundary'
import { type GlobalErrorUtils, installGlobalErrorHandler } from '../lib/fatalError'
import { LangProvider, useLang } from '../i18n/LangProvider'
import { API_BASE_URL } from '../lib/env'
import { clearPendingDeepLink, pendingDeepLink } from '../lib/deepLinks'
import { pageFlipOptions } from '../lib/pageFlip'
import { whenIdle } from '../lib/whenIdle'
import { colors } from '../theme'

// Native RTL is disabled (expo-localization plugin in app.json), so the app
// starts LTR even on a Hebrew device. Direction comes only from the chosen
// language: the root view below sets `direction`, which Yoga applies to the
// whole tree — rows, start/end margins and the tab bar flip together.
I18nManager.allowRTL(false)

// A fatal JavaScript error outside React's render is kept and answered with the retry card (FatalErrorGate), not handed to the native
// fatal handler that expo-updates' ErrorRecovery turns into a SIGABRT. Installed before anything else below runs.
installGlobalErrorHandler((globalThis as { ErrorUtils?: GlobalErrorUtils }).ErrorUtils)

// Dev-only notice from expo-router's own Linking.createURL('') call, which can't be
// given a scheme: app.config.js registers the Google sign-in reversed client IDs next to
// 'landly' (they must stay native URL schemes), and the library then picks 'landly', as
// intended. Release builds show no LogBox at all.
LogBox.ignoreLogs(['Linking found multiple possible URI schemes'])

// The live offers come from the CDN-cached /api/public/offers on this origin (Firestore is the fallback).
setOffersApiBase(API_BASE_URL)
// The last good catalog is saved on the device (lib/offers/offersStore.ts, keyed by Firebase project) and read
// while the splash plays, so Home and Perks draw it on their first frame; the network copy follows quietly.
offersStore.setStorage(AsyncStorage)
offersStore.get().catch(() => undefined)

// A render error anywhere below shows the retry card instead of closing the app (each route can also export its own).
export { RouteErrorBoundary as ErrorBoundary }

// The native launch screen holds, in the canvas colour (app.json), until the
// branded splash has drawn its first frame (SplashScreen.tsx hides it), then
// fades into it rather than cutting. Module scope, so it's in place before
// anything renders. A no-op on the web.
NativeSplash.setOptions({ fade: true, duration: 200 })
NativeSplash.preventAutoHideAsync().catch(() => undefined)

const UNLOCK_EASE = Easing.bezier(...UNLOCK.curve)

// A heart flips on the tap's frame; if its save then fails it flips back, with the error buzz so the change is felt.
function WishlistErrorHaptic() {
  useWishlistErrors(warning)
  return null
}

export default function RootLayout() {
  return (
    // Gesture Handler's root, for gestures outside modals (the avatar's long-press peek).
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <LangProvider>
          <FatalErrorGate>
          <AuthProvider>
            {/* The website's wishlist, live from the member's user document, so a
                perk saved on either side shows up on the other */}
            <WishlistProvider>
             <VouchersProvider>
              <SignInGateProvider>
                {/* The Face ID / fingerprint lock over a saved session: on by default, off in Privacy & Security. */}
                <AppLockProvider>
                  <EntranceProvider>
                    {/* Draws an avatar's long-press peek above every screen. */}
                    <AvatarPeekProvider>
                      <RootNavigator />
                      <WishlistErrorHaptic />
                    </AvatarPeekProvider>
                  </EntranceProvider>
                </AppLockProvider>
              </SignInGateProvider>
             </VouchersProvider>
            </WishlistProvider>
          </AuthProvider>
          </FatalErrorGate>
        </LangProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}

function RootNavigator() {
  const { user, loading, onboardingComplete } = useAuth()
  const { checking, onboarding } = useSignInGate()
  const { known: lockKnown, locked, covered } = useAppLock()
  const { isRtl, ready: langReady } = useLang()

  // signInCustomer already signs unverified accounts back out; checking
  // emailVerified here too keeps the tabs (whose Firestore reads require a
  // verified customer) from ever mounting without one. A member who hasn't
  // finished onboarding never gets them either: launching with such a saved
  // session opens the login screen, which resumes the wizard.
  const verified = !!user && user.emailVerified
  const signedIn = rootSignedIn({ verified, checking, onboarding, onboardingComplete })
  // This phone's row in Privacy & Security › Sessions.
  useDeviceSession(signedIn ? user : null)

  // At launch the navigator waits for that answer too, so neither the tabs
  // nor the sign-in form flashes first. Later sign-ins hold the gate with
  // `checking` instead, so the navigator never unmounts once it's up. With
  // the app lock on, it also waits to know the lock, so the tabs never show
  // before the lock screen covers them (or before a session idle for 30
  // days is signed out to the login form). Every screen also waits for the saved
  // language, so the login form and the tabs open in it, never in English first.
  const known = langReady && !loading && (!verified || (onboardingComplete !== null && lockKnown))
  // A latch: once known, the navigator stays up (set during render, not in an effect).
  const [booted, setBooted] = useState(false)
  if (known && !booted) setBooted(true)
  const ready = booted || known

  // The splash intro (0–2950ms) gets the UI thread to itself: the screens
  // mount only once it has played, so creating the tab bar, Home's cards and
  // their images never drops its frames. The lock is the exception (below).
  const [introDone, setIntroDone] = useState(false)
  const handleIntroDone = useCallback(() => setIntroDone(true), [])
  const screensUp = ready && introDone
  // Where the splash logo lands: the login hero, the lock's header, or (signed
  // in and unlocked) nowhere.
  const handoff: Handoff = !signedIn ? 'login' : locked ? 'lock' : 'none'

  // The splash plays its intro, waits for auth, hands over, then removes itself.
  const [splashDone, setSplashDone] = useState(false)
  const handleSplashDone = useCallback(() => setSplashDone(true), [])
  // Gliding into the lock screen, the tabs (hidden under the lock until it
  // opens) mount only once the splash is gone and the JS thread is idle, so
  // creating the tab bar and Home's cards never drops the glide's frames or
  // the lock screen's first ones; the login screen mounts with the screens as
  // before. Unlocking is still instant: nobody can pass Face ID that fast. A
  // latch, like `booted`.
  const [stackUp, setStackUp] = useState(false)
  if (screensUp && !stackUp && handoff !== 'lock') setStackUp(true)
  useEffect(() => {
    if (stackUp || !screensUp || handoff !== 'lock' || !splashDone) return
    return whenIdle(() => setStackUp(true))
  }, [stackUp, screensUp, handoff, splashDone])
  // The lock mounts under the splash as soon as the launch is known to be
  // locked, often mid-intro: laid out and measured before the glide, so the
  // glide never starts on the frames that create it (SplashScreen.tsx). It
  // draws nothing until it locks or covers, so `ready` alone is enough.
  const lockUp = ready

  // Push: keeps this phone's token fresh, and opens a tapped notification's voucher once the app lock has opened.
  usePushNotifications({ user, signedIn, stackUp, locked: locked || !lockKnown })

  // Unlocking: from UNLOCK.revealDelayMs the screens rise UNLOCK.risePx and
  // fade in, landing as the lock screen finishes dissolving (AppLock.tsx).
  // They're reset the moment the lock engages, under it, so nothing remounts.
  // The fade is a veil in the canvas colour lifting off the screens, never
  // their own opacity: UIKit's materials (the iOS tab bar's Liquid Glass)
  // render wrong or not at all under an ancestor with alpha below 1.
  const reveal = useSharedValue(1)
  const wasLocked = useRef(false)
  useEffect(() => {
    if (locked) reveal.set(0)
    else if (wasLocked.current) {
      const ms = UNLOCK.ms - UNLOCK.revealDelayMs
      reveal.set(withDelay(UNLOCK.revealDelayMs, withTiming(1, { duration: ms, easing: UNLOCK_EASE })))
    }
    wasLocked.current = locked
  }, [locked, reveal])
  const riseStyle = useAnimatedStyle(() => ({ transform: [{ translateY: UNLOCK.risePx * (1 - reveal.get()) }] }))
  const veilStyle = useAnimatedStyle(() => ({ opacity: 1 - reveal.get() }))

  // An offer or voucher link (app/+native-intent.tsx) that arrived signed out
  // was bounced to sign-in by Stack.Protected; open it once the member is in.
  // One that reached its screen directly is simply forgotten.
  const pathname = usePathname()
  useEffect(() => {
    if (pathname === pendingDeepLink()) clearPendingDeepLink()
  }, [pathname])
  const sawSignedOut = useRef(false)
  useEffect(() => {
    if (!stackUp) return
    if (!signedIn) {
      sawSignedOut.current = true
      return
    }
    const target = pendingDeepLink()
    clearPendingDeepLink()
    if (target && sawSignedOut.current) router.push(target as Href)
    sawSignedOut.current = false
  }, [stackUp, signedIn])

  return (
    <View style={[styles.root, { direction: isRtl ? 'rtl' : 'ltr' }]}>
      {/* Light content over the entry screens' blue canvas (splash, sign-in and onboarding, the lock and its privacy cover); dark over the app. */}
      <StatusBar style={!splashDone || !signedIn || locked || covered ? 'light' : 'dark'} />
      {/* Every pushed screen can be swiped back; the page-flip screens below add the full-screen drag. */}
      <Animated.View style={[styles.root, riseStyle]}>
        {stackUp && (
          <Stack screenOptions={{ headerShown: false, gestureEnabled: true, contentStyle: { backgroundColor: colors.background } }}>
            <Stack.Protected guard={signedIn}>
              {/* Signing in (or finishing onboarding) fades into the tabs instead of sliding. */}
              <Stack.Screen name="(tabs)" options={{ animation: 'fade', animationDuration: ONB.screenInMs }} />
              {/* The Profile tab's gear pushes Settings over the tabs; a swipe turns it back. */}
              <Stack.Screen name="settings" options={pageFlipOptions(isRtl)} />
              {/* The Profile tab's heart opens the saved perks (the Wishlist is no longer a tab). */}
              <Stack.Screen name="wishlist" options={pageFlipOptions(isRtl)} />
              {/* A category tile (Perks grid, Home rail) opens its folder the same way. */}
              <Stack.Screen name="category/[category]" options={pageFlipOptions(isRtl)} />
              {/* A My Pass card's "View Voucher" opens the voucher on its own screen. */}
              <Stack.Screen name="voucher/[voucherId]" options={pageFlipOptions(isRtl)} />
              <Stack.Screen name="voucher/cancel/[voucherId]" options={pageFlipOptions(isRtl)} />
              {/* A perk card opens its offer natively, never in the browser (lib/openOffer.ts). */}
              <Stack.Screen name="offer/[offerId]" options={pageFlipOptions(isRtl)} />
              {/* The offer's Buy opens checkout in the app too; a purchase replaces it with the confirmation. */}
              <Stack.Screen name="raayonit-card" options={pageFlipOptions(isRtl)} />
              <Stack.Screen name="checkout/[offerId]" options={pageFlipOptions(isRtl)} />
              <Stack.Screen name="order-success/[orderId]" options={pageFlipOptions(isRtl)} />
            </Stack.Protected>
            <Stack.Protected guard={!signedIn}>
              <Stack.Screen name="(auth)" />
            </Stack.Protected>
          </Stack>
        )}
      </Animated.View>
      <Animated.View pointerEvents="none" style={[styles.veil, veilStyle]} />
      {/* Above the screens, under the splash (its zIndex outranks the lock's). */}
      {lockUp && <AppLockOverlay settled={stackUp} />}
      {!splashDone && <SplashScreen ready={screensUp} handoff={handoff} onIntroDone={handleIntroDone} onDone={handleSplashDone} />}
      {__DEV__ && <DevEnvironmentBadge />}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  veil: { position: 'absolute', top: 0, end: 0, bottom: 0, start: 0, backgroundColor: colors.background },
})
