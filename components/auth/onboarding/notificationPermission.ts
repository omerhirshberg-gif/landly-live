import type { PushPermission } from '@/lib/push/pushPreference'

// Asks the browser for notification permission (the onboarding's "Enable
// Notifications" button, and the switch on /settings/notifications). Resolves to whether notifications are allowed;
// never throws. Browsers without the API (iOS Safari outside an installed
// web app) resolve false, and the sign-up just carries on.
export async function requestNotificationPermission(): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false
  if (Notification.permission !== 'default') return Notification.permission === 'granted'
  try {
    return (await Notification.requestPermission()) === 'granted'
  } catch {
    return false
  }
}

/**
 * This browser's current answer, without asking for anything. Push needs both Notification and PushManager: iOS Safari
 * outside a home-screen install and most in-app browsers are 'unsupported'.
 */
export function readNotificationPermission(): PushPermission {
  if (typeof window === 'undefined' || !('Notification' in window) || !('PushManager' in window)) return 'unsupported'
  return Notification.permission
}
