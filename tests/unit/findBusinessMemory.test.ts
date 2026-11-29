import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearFindBusiness, clearFindBusinessOnUnload, readFindBusiness, rememberFindBusiness, MODAL_TTL_MS } from '@/lib/offers/findBusinessMemory'
import { clearFindBusinessTicket, peekFindBusinessTicket, rememberFindBusinessTicket } from '../../landly-mobile/src/lib/findBusinessMemory'

const NOW = 1_700_000_000_000
const navType = (type: string) => ({ getEntriesByType: () => [{ type }], timeOrigin: 1 })
beforeEach(() => {
  const store = new Map<string, string>()
  vi.stubGlobal('sessionStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) })
  vi.stubGlobal('performance', navType('back_forward'))
})
afterEach(() => vi.unstubAllGlobals())

describe('web: Find your business across a trip into a business page', () => {
  it('restores the category and search for the same voucher', () => {
    rememberFindBusiness({ voucherId: 'v1', categoryId: 'chef-restaurants', query: 'her' }, NOW)
    expect(readFindBusiness('v1', NOW + 5_000)).toMatchObject({ categoryId: 'chef-restaurants', query: 'her' })
  })
  it('never hands one voucher\'s ticket to another', () => {
    rememberFindBusiness({ voucherId: 'v1', categoryId: 'spa', query: '' }, NOW)
    expect(readFindBusiness('v2', NOW)).toBeNull()
  })
  it('closing (X, backdrop, Escape) clears it', () => {
    rememberFindBusiness({ voucherId: 'v1', categoryId: 'spa', query: '' }, NOW)
    clearFindBusiness()
    expect(readFindBusiness('v1', NOW)).toBeNull()
  })
  it('a reload clears a ticket from the earlier page load', () => {
    rememberFindBusiness({ voucherId: 'v1', categoryId: 'spa', query: '' }, NOW)
    const m = JSON.parse(sessionStorage.getItem('landly_find_business')!)
    sessionStorage.setItem('landly_find_business', JSON.stringify({ ...m, doc: -1 }))
    vi.stubGlobal('performance', navType('reload'))
    expect(readFindBusiness('v1', NOW)).toBeNull()
  })
  it('a real unload clears it, a bfcache hide keeps it', () => {
    const handlers: ((e: Event) => void)[] = []
    clearFindBusinessOnUnload({ addEventListener: (_: string, h: (e: Event) => void) => void handlers.push(h), removeEventListener: () => {} } as never)
    rememberFindBusiness({ voucherId: 'v1', categoryId: 'spa', query: '' }, NOW)
    handlers[0]!({ persisted: true } as unknown as Event)
    expect(readFindBusiness('v1', NOW)).not.toBeNull()
    handlers[0]!({ persisted: false } as unknown as Event)
    expect(readFindBusiness('v1', NOW)).toBeNull()
  })
  it('a stale or malformed ticket reads as none', () => {
    rememberFindBusiness({ voucherId: 'v1', categoryId: 'spa', query: '' }, NOW)
    expect(readFindBusiness('v1', NOW + MODAL_TTL_MS + 1)).toBeNull()
    sessionStorage.setItem('landly_find_business', '{nope')
    expect(readFindBusiness('v1', NOW)).toBeNull()
  })
})

describe('native: the same ticket in memory', () => {
  it('restores for its voucher, expires, and clears', () => {
    rememberFindBusinessTicket('v1', 'spa', 'ho', NOW)
    expect(peekFindBusinessTicket('v1', NOW + 1_000)).toMatchObject({ categoryId: 'spa', query: 'ho' })
    expect(peekFindBusinessTicket('v2', NOW + 1_000)).toBeNull()
    clearFindBusinessTicket()
    expect(peekFindBusinessTicket('v1', NOW)).toBeNull()
    rememberFindBusinessTicket('v1', 'spa', '', NOW)
    expect(peekFindBusinessTicket('v1', NOW + MODAL_TTL_MS + 1)).toBeNull()
  })
})
