import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearFiltersOnUnload, isReloadNavigation, readFilters, readModal, rememberModal, writeFilters } from '@/lib/offers/raayonitFilterMemory'

const saved = { category: 'food', region: 'all', near: null }

function stubStorage() {
  const store = new Map<string, string>()
  vi.stubGlobal('sessionStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  })
}
const navType = (type?: string, legacy?: number) => ({
  getEntriesByType: () => (type ? [{ type }] : []),
  navigation: legacy === undefined ? undefined : { type: legacy },
})

beforeEach(stubStorage)
afterEach(() => vi.unstubAllGlobals())

describe('isReloadNavigation', () => {
  it('detects reload from Navigation Timing 2 and the legacy API', () => {
    expect(isReloadNavigation(navType('reload') as never)).toBe(true)
    expect(isReloadNavigation(navType(undefined, 1) as never)).toBe(true)
  })
  it('does not treat back_forward, navigate or legacy 2 as a reload', () => {
    expect(isReloadNavigation(navType('back_forward') as never)).toBe(false)
    expect(isReloadNavigation(navType('navigate') as never)).toBe(false)
    expect(isReloadNavigation(navType(undefined, 2) as never)).toBe(false)
    expect(isReloadNavigation(undefined)).toBe(false)
  })
})

describe('readFilters', () => {
  it('restores on back_forward', () => {
    vi.stubGlobal('performance', navType('back_forward'))
    writeFilters(saved)
    expect(readFilters()).toEqual(saved)
  })
  it('resets and forgets on reload (filters written by an earlier page load)', () => {
    vi.stubGlobal('performance', navType('reload'))
    sessionStorage.setItem('landly_raayonit_filters', JSON.stringify({ ...saved, doc: -1 }))
    expect(readFilters()).toBeNull()
    vi.stubGlobal('performance', navType('back_forward'))
    expect(readFilters()).toBeNull()
  })
})

describe('after a refresh, the same page load keeps its own memory', () => {
  it('filters written in this page load come back on in-app Back although the load type stays "reload"', () => {
    vi.stubGlobal('performance', navType('reload'))
    writeFilters(saved)
    expect(readFilters()).toEqual(saved)
  })
  it('reading filters on a refresh never takes the Show all ticket with it', () => {
    vi.stubGlobal('performance', navType('reload'))
    sessionStorage.setItem('landly_raayonit_filters', JSON.stringify({ ...saved, doc: -1 }))
    rememberModal({ showAllCategoryId: 'cafes-restaurants', showAllSearch: '' })
    expect(readFilters()).toBeNull()
    expect(readModal()).toMatchObject({ showAllCategoryId: 'cafes-restaurants' })
  })
})

describe('clearFiltersOnUnload', () => {
  function fakeWindow() {
    const handlers: Array<(e: Event) => void> = []
    return {
      handlers,
      addEventListener: (_: string, h: (e: Event) => void) => void handlers.push(h),
      removeEventListener: (_: string, h: (e: Event) => void) => void handlers.splice(handlers.indexOf(h), 1),
    }
  }
  it('clears on pagehide with persisted: false', () => {
    const w = fakeWindow(); clearFiltersOnUnload(w as never); writeFilters(saved)
    w.handlers[0]({ persisted: false } as never)
    vi.stubGlobal('performance', navType('back_forward'))
    expect(readFilters()).toBeNull()
  })
  it('keeps them on pagehide with persisted: true (bfcache)', () => {
    const w = fakeWindow(); clearFiltersOnUnload(w as never); writeFilters(saved)
    w.handlers[0]({ persisted: true } as never)
    vi.stubGlobal('performance', navType('back_forward'))
    expect(readFilters()).toEqual(saved)
  })
  it('unsubscribes', () => {
    const w = fakeWindow(); clearFiltersOnUnload(w as never)()
    expect(w.handlers).toHaveLength(0)
  })
})
