import { Platform } from 'react-native'
import { PUSH_CHANNEL_ID } from '@shared/push/pushTokens'
import type { PushPermission } from '@shared/push/pushPreference'

// The only place the app touches the system's notification permission. requestNotificationPermission is called from a
// tap (the Settings switch, the onboarding's Enable button) and nowhere else.

type NotificationsModule = typeof import('expo-notifications')
let loaded: NotificationsModule | null | undefined

/**
 * expo-notifications, or null where there is none: the web build, and a runtime without the native module (Expo Go on
 * Android). Loaded lazily, so importing this file never throws.
 */
export function notificationsModule(): NotificationsModule | null {
  if (loaded === undefined) {
    if (Platform.OS !== 'ios' && Platform.OS !== 'android') loaded = null
    else {
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        loaded = require('expo-notifications') as NotificationsModule
      } catch {
        loaded = null
      }
    }
  }
  return loaded
}

type Status = Awaited<ReturnType<NotificationsModule['getPermissionsAsync']>>

function toPermission(N: NotificationsModule, status: Status): PushPermission {
  const ios = status.ios?.status
  if (status.granted || ios === N.IosAuthorizationStatus.PROVISIONAL || ios === N.IosAuthorizationStatus.EPHEMERAL) return 'granted'
  // Android 13 reports "denied" before it has ever asked; canAskAgain is what tells the two apart.
  return status.canAskAgain ? 'default' : 'denied'
}

/** The system's current answer, without asking for anything. */
export async function readNotificationPermission(): Promise<PushPermission> {
  const N = notificationsModule()
  if (!N) return 'unsupported'
  try {
    return toPermission(N, await N.getPermissionsAsync())
  } catch {
    return 'unsupported'
  }
}

/** Android posts to a channel, and Android 13 only shows its prompt once one exists. */
export async function ensureNotificationChannel(name: string): Promise<void> {
  const N = notificationsModule()
  if (!N || Platform.OS !== 'android') return
  await N.setNotificationChannelAsync(PUSH_CHANNEL_ID, { name, importance: N.AndroidImportance.HIGH })
}

export async function requestNotificationPermission(channelName: string): Promise<PushPermission> {
  const N = notificationsModule()
  if (!N) return 'unsupported'
  await ensureNotificationChannel(channelName)
  const current = toPermission(N, await N.getPermissionsAsync())
  if (current !== 'default') return current
  return toPermission(N, await N.requestPermissionsAsync({ ios: { allowAlert: true, allowBadge: true, allowSound: true } }))
}
