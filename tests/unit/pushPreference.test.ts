import { describe, expect, it } from 'vitest'
import { pushRowState, type PushPermission, type PushRowState, type PushSupport } from '@/lib/push/pushPreference'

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
