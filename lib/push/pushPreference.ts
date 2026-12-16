// What the push switch on /settings/notifications shows and does. Two facts decide it: `optIn` is the member's one
// account-wide choice (users/{uid}.notificationsOptIn), `permission` is this browser's own answer. It reads as on only
// when both say yes, and nothing here follows from just looking: a browser that blocks notifications never turns the
// account's choice off for the member's other devices.

export type PushPermission = 'unsupported' | 'default' | 'granted' | 'denied'

/** What a tap does: ask the browser first, save a new choice, or nothing. */
export type PushTap = 'request' | 'enable' | 'disable' | 'none'

export interface PushSwitchState {
  on: boolean
  tap: PushTap
  notice: 'blocked' | 'unsupported' | null
}

export function pushSwitchState(optIn: boolean, permission: PushPermission): PushSwitchState {
  switch (permission) {
    case 'unsupported':
      return { on: false, tap: 'none', notice: 'unsupported' }
    case 'denied':
      return { on: false, tap: 'none', notice: 'blocked' }
    case 'default':
      return { on: false, tap: 'request', notice: null }
    case 'granted':
      return { on: optIn, tap: optIn ? 'disable' : 'enable', notice: null }
  }
}
