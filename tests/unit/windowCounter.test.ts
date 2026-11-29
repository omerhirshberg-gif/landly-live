import { describe, expect, it } from 'vitest'
import { createWindowCounter } from '@/lib/auth/windowCounter'

describe('createWindowCounter', () => {
  it('counts within a window and starts over after it', () => {
    const c = createWindowCounter(1000)
    expect([c.hit('a', 0), c.hit('a', 10), c.hit('a', 999)]).toEqual([1, 2, 3])
    expect(c.hit('a', 1000)).toBe(1)
    expect(c.hit('b', 5)).toBe(1)
  })
  it('does not walk the whole map on every call: a sweep runs at most every 30 seconds', () => {
    const c = createWindowCounter(1000)
    for (let i = 0; i < 100; i++) c.hit(`k${i}`, 0)
    // All 100 are expired at t=5s, but no sweep is due yet (the first call at t=0 swept), so they linger until one is.
    c.hit('late', 5000)
    expect(c.size).toBe(101)
    c.hit('later', 31_000)
    expect(c.size).toBe(1)
  })
  it('stays bounded under a flood of unique keys', () => {
    const c = createWindowCounter(60_000)
    for (let i = 0; i < 25_000; i++) c.hit(`k${i}`, 1)
    expect(c.size).toBeLessThanOrEqual(10_000)
    expect(c.hit('new', 2)).toBe(1)
  })
  it('reports when a key\'s window ends', () => {
    const c = createWindowCounter(1000)
    c.hit('a', 100)
    expect(c.resetAtOf('a')).toBe(1100)
    expect(c.resetAtOf('missing')).toBeNull()
  })
})
