import { describe, expect, it } from 'vitest'
import { hasKashrut, kashrutIn, kashrutOffered, kashrutScopes } from '@/lib/offers/kosher'

const hotel = { kosherBranchCount: 0, branches: [{}] }
const cafe = { kosherBranchCount: 2, mehadrinBranchCount: 1, branches: [{}, {}, {}] }

describe('Kashrut filter scope', () => {
  it('a list without a kosher venue has no Kashrut', () => {
    expect(hasKashrut([hotel, hotel])).toBe(false)
    expect(hasKashrut([hotel, cafe])).toBe(true)
    expect(hasKashrut([])).toBe(false)
  })
  it('a pick never applies to a list without a kosher venue', () => {
    expect(kashrutIn([hotel], 'mehadrin')).toBe('all')
    expect(kashrutIn([hotel, cafe], 'kosher')).toBe('kosher')
  })
  it('lists the categories that offer Kashrut, and the whole directory when any does', () => {
    const scopes = kashrutScopes([{ id: 'hotels', offers: [hotel] }, { id: 'spa', offers: [hotel] }, { id: 'cafes-restaurants', offers: [cafe, hotel] }, { id: 'networks', offers: [hotel, cafe] }])
    expect([...scopes].sort()).toEqual(['all', 'cafes-restaurants', 'networks'])
    expect(kashrutOffered(scopes, ['hotels'])).toBe(false)
    expect(kashrutOffered(scopes, ['spa'])).toBe(false)
    expect(kashrutOffered(scopes, ['networks'])).toBe(true)
    expect(kashrutOffered(scopes, ['hotels', 'cafes-restaurants'])).toBe(true)
    expect(kashrutOffered(scopes, ['all'])).toBe(true)
    expect(kashrutOffered(kashrutScopes([{ id: 'hotels', offers: [hotel] }]), ['all'])).toBe(false)
  })
})
