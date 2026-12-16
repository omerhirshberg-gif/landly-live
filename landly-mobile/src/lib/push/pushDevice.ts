import { Platform } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import Constants from 'expo-constants'
import type { User } from 'firebase/auth'
import type { Lang, TranslationKey } from '@shared/i18n/translations'
import { atMost, registerPushDevice, unregisterPushDevice } from '@shared/push/pushClient'
import type { PushEnableResult } from '@shared/push/pushPreference'
import { deviceSessionId } from '../deviceSession'
import { API_BASE_URL } from '../env'
import { ensureNotificationChannel, notificationsModule, readNotificationPermission, requestNotificationPermission } from './notificationPermission'

// This phone's push registration for the signed-in member. Whether it is on is remembered per member on the device;
// the token itself lives on the server (/api/push/tokens), keyed by this install's session id.

const key = (uid: string) => `landly.push.on.${uid}`

export async function isPushRegistered(uid: string): Promise<boolean> {
  return (await AsyncStorage.getItem(key(uid)).catch(() => null)) === '1'
}

async function remember(uid: string, on: boolean): Promise<void> {
  await (on ? AsyncStorage.setItem(key(uid), '1') : AsyncStorage.removeItem(key(uid))).catch(() => undefined)
}

/** iOS: an Expo push token. Android: the FCM token itself, which the server sends to with its own project's credentials. */
async function currentToken(): Promise<string | null> {
  const N = notificationsModule()
  if (!N) return null
  if (Platform.OS === 'android') {
    const token = await N.getDevicePushTokenAsync()
    return typeof token.data === 'string' ? token.data : null
  }
  const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ?? Constants.easConfig?.projectId
  if (!projectId) return null
  return (await N.getExpoPushTokenAsync({ projectId })).data
}

async function register(user: User, lang: Lang): Promise<boolean> {
  try {
    const token = await currentToken()
    if (!token) return false
    return await registerPushDevice(() => user.getIdToken(), { token, platform: Platform.OS === 'ios' ? 'ios' : 'android', deviceId: await deviceSessionId(), lang }, API_BASE_URL)
  } catch {
    return false
  }
}

/** From a tap: asks the system if it hasn't been asked, then registers. */
export async function enablePush(user: User, lang: Lang, t: (key: TranslationKey) => string): Promise<PushEnableResult> {
  let permission
  try {
    permission = await requestNotificationPermission(t('push_channel_vouchers'))
  } catch {
    return 'error'
  }
  if (permission === 'denied') return 'blocked'
  if (permission === 'default') return 'dismissed'
  if (permission !== 'granted' || !(await register(user, lang))) return 'error'
  await remember(user.uid, true)
  return 'on'
}

/** The switch turned off. False (and still on) when the server couldn't be told. */
export async function disablePush(user: User): Promise<boolean> {
  if (!(await unregisterPushDevice(() => user.getIdToken(), await deviceSessionId(), API_BASE_URL))) return false
  await remember(user.uid, false)
  return true
}

/** On launch, foreground, a language change or a rotated token. Asks for nothing and does nothing unless push is already on. */
export async function refreshPush(user: User, lang: Lang, t: (key: TranslationKey) => string): Promise<void> {
  if (!notificationsModule() || !(await isPushRegistered(user.uid))) return
  if ((await readNotificationPermission()) !== 'granted') return
  await ensureNotificationChannel(t('push_channel_vouchers')).catch(() => undefined)
  await register(user, lang)
}

/** Before an intentional signOut(), while the member's token still works. Never holds sign-out up for long, never throws. */
export async function unregisterPushBeforeSignOut(user: User | null): Promise<void> {
  if (!user || !notificationsModule()) return
  await atMost(
    (async () => {
      if (!(await isPushRegistered(user.uid))) return
      await remember(user.uid, false)
      await unregisterPushDevice(() => user.getIdToken(), await deviceSessionId(), API_BASE_URL)
    })(),
  )
}

/** After "Sign out of all devices": the server already removed every token. */
export async function forgetPush(uid: string): Promise<void> {
  await remember(uid, false)
}
