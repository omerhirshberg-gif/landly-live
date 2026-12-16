import type { PushPermission } from '@/lib/push/pushPreference'

// Asks the browser for notification permission (the onboarding's "Enable Notifications" button, and the switch on
// /settings/notifications). Never throws. Call it first thing in the tap handler: Safari and Firefox only show the
// prompt during the gesture itself.
export async function requestNotificationPermission(): Promise<PushPermission> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported'
  if (Notification.permission !== 'default') return Notification.permission
  try {
    return await Notification.requestPermission()
  } catch {
    return 'default'
  }
}
