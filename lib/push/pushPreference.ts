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

// Settings > Notifications draws its row before the answers above are all in, so it splits them in two: the layout
// (how much room the row takes, locked for the visit) and the control (what the switch shows, free to change).

/** The row's facts as a screen has them on any frame. null: not known yet, which is not the same as off. */
export type PushRowFacts = {
  enabled: boolean | null
  support: PushSupport
  permission: PushPermission | null
  registered: boolean | null
}

export type PushRowLayout = 'none' | 'switch' | 'blocked' | 'install'

export function pushRowLayout(facts: PushRowFacts): PushRowLayout {
  if (facts.enabled === false || facts.support === 'unsupported') return 'none'
  if (facts.support === 'ios-install') return 'install'
  if (facts.permission === 'unsupported') return 'none'
  return facts.permission === 'denied' ? 'blocked' : 'switch'
}

export type PushControlState = 'checking' | 'blocked' | 'off' | 'on'

export function pushControlState(facts: PushRowFacts, layout: PushRowLayout): PushControlState {
  const { enabled, permission, registered } = facts
  if (enabled !== true || permission === null || registered === null) return 'checking'
  // A denial that arrived after the row was laid out has no room for its notice: the switch stays tappable, and the
  // tap (which can't prompt) is what opens the notice.
  if (permission === 'denied') return layout === 'blocked' ? 'blocked' : 'off'
  return permission === 'granted' && registered ? 'on' : 'off'
}

/** One visit to the screen. `cold`: it opened before this device had ever heard whether the deployment offers push. */
export type PushRowVisit = { layout: PushRowLayout; cold: boolean; collapsing: boolean }

/**
 * The visit after these facts. A background answer never adds, removes or resizes the row, with one exception: a cold
 * visit whose first answer is "push is off" collapses the placeholder. Returns `visit` itself when nothing changes.
 */
export function nextPushRowVisit(visit: PushRowVisit | null, facts: PushRowFacts): PushRowVisit {
  if (!visit) return { layout: pushRowLayout(facts), cold: facts.enabled === null, collapsing: false }
  if (!visit.cold || facts.enabled === null) return visit
  return { ...visit, cold: false, collapsing: !facts.enabled && visit.layout !== 'none' }
}

/** After something the member did (a tap on the switch, coming back from the system's settings): the row may resize, but not come or go. */
export function relaidPushRowVisit(visit: PushRowVisit, facts: PushRowFacts): PushRowVisit {
  if (visit.layout === 'none' || visit.collapsing) return visit
  const layout = pushRowLayout({ ...facts, enabled: true })
  return layout === 'none' || layout === visit.layout ? visit : { ...visit, layout }
}
