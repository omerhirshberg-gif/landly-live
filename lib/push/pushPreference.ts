// What the push row shows, on /settings/notifications, in the app's Settings > Notifications and on the onboarding
// card. The choice is per device: the row is on only when this device is registered for the signed-in member AND the
// system still allows notifications. Pure; each platform supplies the four facts.

export type PushPermission = 'unsupported' | 'default' | 'granted' | 'denied'

/** Whether this device can do push at all: 'ios-install' is an iPhone or iPad browser that can once the site is on the Home Screen. */
export type PushSupport = 'supported' | 'ios-install' | 'unsupported'

export type PushRowState = 'hidden' | 'install' | 'blocked' | 'off' | 'on'

export function pushRowState(facts: {
  /** LANDLY_PUSH_ENABLED on the deployment; null until /api/push/tokens has answered. */
  enabled: boolean | null
  support: PushSupport
  permission: PushPermission
  registered: boolean
}): PushRowState {
  if (facts.enabled !== true || facts.support === 'unsupported') return 'hidden'
  if (facts.support === 'ios-install') return 'install'
  if (facts.permission === 'unsupported') return 'hidden'
  if (facts.permission === 'denied') return 'blocked'
  return facts.permission === 'granted' && facts.registered ? 'on' : 'off'
}

/** How an attempt to turn push on ended: 'dismissed' is a prompt closed without an answer. */
export type PushEnableResult = 'on' | 'blocked' | 'dismissed' | 'error'
