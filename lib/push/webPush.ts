'use client'

import type { User } from 'firebase/auth'
import { webSessionId } from '@/lib/account/webSession'
import type { Lang } from '@/lib/i18n/translations'
import { atMost, registerPushDevice, unregisterPushDevice } from './pushClient'
import type { PushEnableResult, PushPermission, PushSupport } from './pushPreference'

// This browser's push registration for the signed-in member (the app's counterpart: landly-mobile/src/lib/push/).
// firebase/messaging is loaded only when a token is actually needed, so no page pays for it.

const SW_URL = '/firebase-messaging-sw.js'
// Its own scope: the worker only receives pushes and never controls, or intercepts anything from, the site's pages.
const SW_SCOPE = '/firebase-cloud-messaging-push-scope'

const vapidKey = () => process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY?.trim() || ''

// Browsers inside other apps: no usable push, and no "Add to Home Screen" to suggest.
const IN_APP = /FBAN|FBAV|FB_IAB|Instagram|Line\/|MicroMessenger|LinkedInApp|Snapchat|TikTok|musical_ly|Twitter|GSA\/|; wv\)/i

export function detectPushSupport(env: {
  userAgent: string
  maxTouchPoints: number
  standalone: boolean
  hasApis: boolean
  hasVapidKey: boolean
}): PushSupport {
  if (!env.hasVapidKey || IN_APP.test(env.userAgent)) return 'unsupported'
  // iPadOS sends a Mac user agent; the touch points give it away.
  const ios = /iPhone|iPad|iPod/.test(env.userAgent) || (/Macintosh/.test(env.userAgent) && env.maxTouchPoints > 1)
  if (ios && !env.standalone) {
    // A WKWebView inside some app has no "Safari/" in its user agent.
    if (!/Safari\//.test(env.userAgent)) return 'unsupported'
    const version = env.userAgent.match(/OS (\d+)[._](\d+)/)
    if (version && (Number(version[1]) < 16 || (Number(version[1]) === 16 && Number(version[2]) < 4))) return 'unsupported'
    return 'ios-install'
  }
  return env.hasApis ? 'supported' : 'unsupported'
}

export function browserPushSupport(): PushSupport {
  if (typeof window === 'undefined') return 'unsupported'
  return detectPushSupport({
    userAgent: navigator.userAgent,
    maxTouchPoints: navigator.maxTouchPoints ?? 0,
    standalone: window.matchMedia?.('(display-mode: standalone)').matches === true || (navigator as { standalone?: boolean }).standalone === true,
    hasApis: 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window,
    hasVapidKey: vapidKey() !== '',
  })
}

export function browserPushPermission(): PushPermission {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported'
  return Notification.permission
}

const key = (uid: string) => `landly.push.on.${uid}`

export function isWebPushRegistered(uid: string): boolean {
  try {
    return localStorage.getItem(key(uid)) === '1'
  } catch {
    return false
  }
}

function remember(uid: string, on: boolean) {
  try {
    if (on) localStorage.setItem(key(uid), '1')
    else localStorage.removeItem(key(uid))
  } catch {}
}

async function activeRegistration(): Promise<ServiceWorkerRegistration> {
  const registration = await navigator.serviceWorker.register(SW_URL, { scope: SW_SCOPE })
  if (registration.active) return registration
  // navigator.serviceWorker.ready never settles for a worker that doesn't control this page, so wait for this one.
  const worker = registration.installing ?? registration.waiting
  if (!worker) throw new Error('No service worker to activate')
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Service worker did not activate')), 10_000)
    const check = () => {
      if (worker.state !== 'activated' && worker.state !== 'redundant') return
      clearTimeout(timer)
      worker.removeEventListener('statechange', check)
      if (worker.state === 'activated') resolve()
      else reject(new Error('Service worker was discarded'))
    }
    worker.addEventListener('statechange', check)
    check()
  })
  return registration
}

async function register(user: User, lang: Lang): Promise<boolean> {
  try {
    const [{ getMessaging, getToken }, registration] = await Promise.all([import('firebase/messaging'), activeRegistration()])
    const token = await getToken(getMessaging(), { vapidKey: vapidKey(), serviceWorkerRegistration: registration })
    if (!token) return false
    return await registerPushDevice(() => user.getIdToken(), { token, platform: 'web', deviceId: webSessionId(), lang })
  } catch (error) {
    console.error('Push registration failed', error)
    return false
  }
}

/**
 * From a tap. The permission prompt is the first thing awaited: Safari and Firefox only show it during the gesture
 * itself. `ask` is requestNotificationPermission, passed in by the two components allowed to prompt.
 */
export async function enableWebPush(user: User, lang: Lang, ask: () => Promise<PushPermission>): Promise<PushEnableResult> {
  const permission = await ask()
  if (permission === 'denied') return 'blocked'
  if (permission === 'default') return 'dismissed'
  if (permission !== 'granted' || !(await register(user, lang))) return 'error'
  remember(user.uid, true)
  return 'on'
}

/** The switch turned off. False (and still on) when the server couldn't be told. */
export async function disableWebPush(user: User): Promise<boolean> {
  if (!(await unregisterPushDevice(() => user.getIdToken(), webSessionId()))) return false
  remember(user.uid, false)
  void dropBrowserSubscription()
  return true
}

async function dropBrowserSubscription() {
  try {
    const registration = await navigator.serviceWorker.getRegistration(SW_SCOPE)
    await (await registration?.pushManager.getSubscription())?.unsubscribe()
  } catch {}
}

/** On load, on return to the tab and on a language change. Asks for nothing and does nothing unless push is already on. */
export async function refreshWebPush(user: User, lang: Lang): Promise<void> {
  if (!isWebPushRegistered(user.uid) || browserPushSupport() !== 'supported' || browserPushPermission() !== 'granted') return
  await register(user, lang)
}

/** Before an intentional signOut(), while the member's token still works. Never holds sign-out up for long, never throws. */
export async function unregisterWebPushBeforeSignOut(user: User | null): Promise<void> {
  if (!user || !isWebPushRegistered(user.uid)) return
  remember(user.uid, false)
  await atMost(Promise.all([unregisterPushDevice(() => user.getIdToken(), webSessionId()), dropBrowserSubscription()]))
}

/** After "Sign out of all devices": the server already removed every token. */
export function forgetWebPush(uid: string) {
  remember(uid, false)
  void dropBrowserSubscription()
}
