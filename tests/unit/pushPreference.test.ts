import { describe, expect, it } from 'vitest'
import { pushSwitchState, type PushPermission, type PushSwitchState } from '@/lib/push/pushPreference'

describe('pushSwitchState', () => {
  const cases: [boolean, PushPermission, PushSwitchState][] = [
    [false, 'unsupported', { on: false, tap: 'none', notice: 'unsupported' }],
    [true, 'unsupported', { on: false, tap: 'none', notice: 'unsupported' }],
    [false, 'denied', { on: false, tap: 'none', notice: 'blocked' }],
    [true, 'denied', { on: false, tap: 'none', notice: 'blocked' }],
    [false, 'default', { on: false, tap: 'request', notice: null }],
    [true, 'default', { on: false, tap: 'request', notice: null }],
    [false, 'granted', { on: false, tap: 'enable', notice: null }],
    [true, 'granted', { on: true, tap: 'disable', notice: null }],
  ]
  it.each(cases)('optIn %s, permission %s', (optIn, permission, expected) => {
    expect(pushSwitchState(optIn, permission)).toEqual(expected)
  })
})
