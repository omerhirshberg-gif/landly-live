import type { Lang } from '../i18n/translations'

// Push notifications: the token schema, shared by the website, the Expo app and
// the server. Pure; no Firebase imports.
//
//   users/{uid}/pushTokens/{sha256(token)}   the member's devices
//   pushTokenOwners/{sha256(token)}          who a token belongs to (server only)
//
// Both are written only by /api/push/tokens (lib/push/pushTokens.server.ts): the
// owner document is what keeps a phone that changes hands from receiving the
// previous member's notifications, and Security Rules can't enforce that.
//
// iOS registers an Expo push token (Expo's push service delivers through APNs).
// Android registers its FCM device token and the website an FCM web token; both
// are sent to with the Admin SDK of the deployment's own Firebase project.

export type PushPlatform = 'ios' | 'android' | 'web'
export type PushProvider = 'expo' | 'fcm'

export interface PushTokenDocument {
  token: string
  platform: PushPlatform
  provider: PushProvider
  /** The device's session id (lib/account/sessionList.ts): a rotated token replaces the old one. */
  deviceId: string
  /** The device's language when registered, so a push is written in it. */
  lang: Lang
  createdAt: Date
  updatedAt: Date
}

export const PUSH_TOKEN_OWNERS = 'pushTokenOwners'
export const PUSH_DELIVERIES = 'pushDeliveries'

/** The Android notification channel v1's messages are posted to. */
export const PUSH_CHANNEL_ID = 'vouchers'

export const PROVIDER_FOR_PLATFORM: Record<PushPlatform, PushProvider> = { ios: 'expo', android: 'fcm', web: 'fcm' }

const EXPO_TOKEN = /^(?:ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]{8,256}\]$/
const FCM_TOKEN = /^[A-Za-z0-9_:.-]{32,4096}$/
const DEVICE_ID = /^[A-Za-z0-9_-]{16,64}$/
const LANGS: readonly string[] = ['en', 'he', 'ru', 'fr', 'es']

export interface PushRegistration {
  token: string
  platform: PushPlatform
  provider: PushProvider
  deviceId: string
  lang: Lang
}

export function isPushDeviceId(value: unknown): value is string {
  return typeof value === 'string' && DEVICE_ID.test(value)
}

/** The registration a client asked for, or null if any part of it isn't one we accept. The provider follows the platform. */
export function parsePushRegistration(body: unknown): PushRegistration | null {
  if (!body || typeof body !== 'object') return null
  const { token, platform, deviceId, lang } = body as Record<string, unknown>
  if (platform !== 'ios' && platform !== 'android' && platform !== 'web') return null
  const provider = PROVIDER_FOR_PLATFORM[platform]
  if (typeof token !== 'string' || !(provider === 'expo' ? EXPO_TOKEN : FCM_TOKEN).test(token)) return null
  if (!isPushDeviceId(deviceId)) return null
  if (typeof lang !== 'string' || !LANGS.includes(lang)) return null
  return { token, platform, provider, deviceId, lang: lang as Lang }
}

export function pushTokenPath(uid: string, tokenHash: string): string {
  return `users/${uid}/pushTokens/${tokenHash}`
}
