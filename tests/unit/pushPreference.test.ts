import { describe, expect, it } from 'vitest'
import { nextPushRowVisit, pushControlState, pushRowLayout, pushRowState, relaidPushRowVisit, type PushPermission, type PushRowFacts, type PushRowState, type PushSupport } from '@/lib/push/pushPreference'

describe('pushRowState', () => {
  const cases: [boolean | null, PushSupport, PushPermission, boolean, PushRowState][] = [
    [null, 'supported', 'granted', true, 'hidden'],
    [false, 'supported', 'granted', true, 'hidden'],
    [false, 'ios-install', 'unsupported', false, 'hidden'],
    [true, 'unsupported', 'granted', true, 'hidden'],
    [true, 'supported', 'unsupported', false, 'hidden'],
    [true, 'ios-install', 'unsupported', false, 'install'],
    [true, 'supported', 'denied', false, 'blocked'],
    [true, 'supported', 'denied', true, 'blocked'],
    [true, 'supported', 'default', false, 'off'],
    [true, 'supported', 'default', true, 'off'],
    [true, 'supported', 'granted', false, 'off'],
    [true, 'supported', 'granted', true, 'on'],
  ]
  it.each(cases)('enabled %s, %s, permission %s, registered %s -> %s', (enabled, support, permission, registered, expected) => {
    expect(pushRowState({ enabled, support, permission, registered })).toBe(expected)
  })
})

const facts = (over: Partial<PushRowFacts> = {}): PushRowFacts => ({ enabled: true, support: 'supported', permission: 'granted', registered: true, ...over })

describe('pushRowLayout', () => {
  it.each<[string, Partial<PushRowFacts>, string]>([
    ['flag not heard yet', { enabled: null }, 'switch'],
    ['permission not read yet', { permission: null }, 'switch'],
    ['registration not read yet', { registered: null }, 'switch'],
    ['push off', { enabled: false }, 'none'],
    ['browser without push', { enabled: null, support: 'unsupported' }, 'none'],
    ['no notifications API', { permission: 'unsupported' }, 'none'],
    ['iOS Safari before the flag', { enabled: null, support: 'ios-install', permission: 'unsupported' }, 'install'],
    ['denied', { permission: 'denied' }, 'blocked'],
  ])('%s -> %s', (_, over, expected) => {
    expect(pushRowLayout(facts(over))).toBe(expected)
  })
})

describe('pushControlState', () => {
  it.each<[string, Partial<PushRowFacts>, 'switch' | 'blocked', string]>([
    ['flag not heard yet', { enabled: null }, 'switch', 'checking'],
    ['flag turned off mid-visit', { enabled: false }, 'switch', 'checking'],
    ['permission not read yet', { permission: null }, 'switch', 'checking'],
    ['registration not read yet', { registered: null }, 'switch', 'checking'],
    ['denied, notice laid out', { permission: 'denied' }, 'blocked', 'blocked'],
    ['denied after layout: tappable until the tap opens the notice', { permission: 'denied' }, 'switch', 'off'],
    ['granted and registered', {}, 'switch', 'on'],
    ['granted, not registered', { registered: false }, 'switch', 'off'],
    ['not asked yet', { permission: 'default' }, 'switch', 'off'],
  ])('%s -> %s', (_, over, layout, expected) => {
    expect(pushControlState(facts(over), layout)).toBe(expected)
  })
})

describe('the layout lock', () => {
  const warm = nextPushRowVisit(null, facts())
  const cold = nextPushRowVisit(null, facts({ enabled: null }))

  it('keeps a warm row when the deployment turns push off mid-visit', () => {
    expect(nextPushRowVisit(warm, facts({ enabled: false }))).toBe(warm)
  })

  it('does not insert a row when the deployment turns push on mid-visit', () => {
    const none = nextPushRowVisit(null, facts({ enabled: false }))
    expect(nextPushRowVisit(none, facts()).layout).toBe('none')
    expect(relaidPushRowVisit(none, facts()).layout).toBe('none')
  })

  it('collapses only a cold placeholder whose first answer is off', () => {
    expect(nextPushRowVisit(cold, facts({ enabled: false }))).toEqual({ layout: 'switch', cold: false, collapsing: true })
  })

  it('keeps a cold placeholder in place when the first answer is on, and after that is no longer cold', () => {
    const answered = nextPushRowVisit(cold, facts())
    expect(answered).toEqual({ layout: 'switch', cold: false, collapsing: false })
    expect(nextPushRowVisit(answered, facts({ enabled: false }))).toBe(answered)
  })

  it('stays cold while the request keeps failing', () => {
    expect(nextPushRowVisit(cold, facts({ enabled: null }))).toBe(cold)
  })

  it('does not grow the blocked notice from a background read', () => {
    expect(nextPushRowVisit(warm, facts({ permission: 'denied' }))).toBe(warm)
  })

  it('resizes after a tap or a return from system settings', () => {
    const blocked = relaidPushRowVisit(warm, facts({ permission: 'denied' }))
    expect(blocked.layout).toBe('blocked')
    expect(relaidPushRowVisit(blocked, facts()).layout).toBe('switch')
  })
})
