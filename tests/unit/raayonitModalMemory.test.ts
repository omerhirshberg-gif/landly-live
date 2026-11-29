import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearFilters, clearFiltersOnUnload, clearModal, isModalTrip, MODAL_TTL_MS, modalIsFresh, readModal, rememberModal } from '@/lib/offers/raayonitFilterMemory'
import { clearModalTicket, peekModalTicket, rememberModalTicket } from '../../landly-mobile/src/lib/raayonitModalMemory'

function stubStorage() {
  const store = new Map<string, string>()
  vi.stubGlobal('sessionStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) })
  return store
}
/** Makes the stored ticket look as if a previous page load had written it. */
const fromEarlierLoad = () => { const m = JSON.parse(sessionStorage.getItem('landly_raayonit_modal')!); sessionStorage.setItem('landly_raayonit_modal', JSON.stringify({ ...m, doc: -1 })) }
const navType = (type: string) => ({ getEntriesByType: () => [{ type }] })
const NOW = 1_700_000_000_000

beforeEach(() => { stubStorage(); vi.stubGlobal('performance', navType('back_forward')) })
afterEach(() => vi.unstubAllGlobals())

describe('web: the open "Show all" list across a trip into a business', () => {
  it('open list -> tap a business -> Back: the same list and search come back', () => {
    rememberModal({ showAllCategoryId: 'hotels', showAllSearch: 'bro' }, NOW)
    expect(readModal(NOW + 5_000)).toMatchObject({ showAllCategoryId: 'hotels', showAllSearch: 'bro' })
  })
  it('a Next.js SPA Back (router.back / router.push, reported as "navigate") restores it too', () => {
    rememberModal({ showAllCategoryId: 'spa', showAllSearch: '' }, NOW)
    vi.stubGlobal('performance', navType('navigate'))
    expect(readModal(NOW + 1_000)).toMatchObject({ showAllCategoryId: 'spa' })
  })
  it('closing the list clears it at once', () => {
    rememberModal({ showAllCategoryId: 'hotels', showAllSearch: '' }, NOW)
    clearModal()
    expect(readModal(NOW)).toBeNull()
  })
  it('a refresh drops a ticket from the earlier page load, and it stays dropped afterwards', () => {
    rememberModal({ showAllCategoryId: 'hotels', showAllSearch: '' }, NOW)
    fromEarlierLoad()
    vi.stubGlobal('performance', navType('reload'))
    expect(readModal(NOW)).toBeNull()
    vi.stubGlobal('performance', navType('back_forward'))
    expect(readModal(NOW)).toBeNull()
  })
  it('a real unload (pagehide, not persisted) clears it; a bfcache hide keeps it', () => {
    const handlers: ((e: Event) => void)[] = []
    const w = { addEventListener: (_: string, h: (e: Event) => void) => void handlers.push(h), removeEventListener: () => {} }
    clearFiltersOnUnload(w as never)
    rememberModal({ showAllCategoryId: 'hotels', showAllSearch: '' }, NOW)
    handlers[0]!({ persisted: true } as unknown as Event)
    expect(readModal(NOW)).not.toBeNull()
    handlers[0]!({ persisted: false } as unknown as Event)
    expect(readModal(NOW)).toBeNull()
  })
  it('clearing the hub\'s filters clears the list too', () => {
    rememberModal({ showAllCategoryId: 'hotels', showAllSearch: '' }, NOW)
    clearFilters()
    expect(readModal(NOW)).toBeNull()
  })
  it('a stale, malformed or empty ticket reads as none', () => {
    rememberModal({ showAllCategoryId: 'hotels', showAllSearch: '' }, NOW)
    expect(readModal(NOW + MODAL_TTL_MS + 1)).toBeNull()
    sessionStorage.setItem('landly_raayonit_modal', '{not json')
    expect(readModal(NOW)).toBeNull()
    sessionStorage.setItem('landly_raayonit_modal', JSON.stringify({ showAllCategoryId: '', savedAt: NOW }))
    expect(readModal(NOW)).toBeNull()
    expect(modalIsFresh({ savedAt: NOW }, NOW - 1)).toBe(false)
  })
  it('private mode (no storage) never throws', () => {
    vi.stubGlobal('sessionStorage', { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('denied') }, removeItem: () => { throw new Error('denied') } })
    expect(() => { rememberModal({ showAllCategoryId: 'hotels', showAllSearch: '' }); clearModal() }).not.toThrow()
    expect(readModal()).toBeNull()
  })
})

describe('native: the same ticket, in memory', () => {
  afterEach(() => clearModalTicket())
  it('open -> tap a business -> Back (focus): the sheet, search and pill come back, on every focus', () => {
    rememberModalTicket('cafes', '', 'all', NOW)
    rememberModalTicket('cafes', 'cap', 'bars', NOW + 500)
    expect(peekModalTicket(NOW + 1_000)).toMatchObject({ showAllCategoryId: 'cafes', showAllSearch: 'cap', showAllSub: 'bars' })
    expect(peekModalTicket(NOW + 1_500)).not.toBeNull()
  })
  it('closing the sheet clears it; a stale ticket is ignored', () => {
    rememberModalTicket('cafes', '', 'all', NOW)
    clearModalTicket()
    expect(peekModalTicket(NOW)).toBeNull()
    rememberModalTicket('cafes', '', 'all', NOW)
    expect(peekModalTicket(NOW + MODAL_TTL_MS + 1)).toBeNull()
  })
})

describe('the exact flow: Cafes & Restaurants -> a business -> Back', () => {
  it('the page can mount twice on the way back and both mounts see the list', () => {
    rememberModal({ showAllCategoryId: 'cafes-restaurants', showAllSearch: '' }, NOW) // opening "Show all"
    rememberModal({ showAllCategoryId: 'cafes-restaurants', showAllSearch: 'cap', showAllSub: 'bars' }, NOW + 2_000) // tapping CAPTAIN HOOK
    vi.stubGlobal('performance', navType('navigate')) // the in-app Back is an SPA navigation
    expect(readModal(NOW + 4_000)).toMatchObject({ showAllCategoryId: 'cafes-restaurants', showAllSearch: 'cap', showAllSub: 'bars' }) // first mount
    expect(readModal(NOW + 4_100)).toMatchObject({ showAllCategoryId: 'cafes-restaurants', showAllSearch: 'cap', showAllSub: 'bars' }) // remount
  })
  it('the ticket belongs to the hub and the business pages only', () => {
    expect(['/raayonit', '/raayonit/card', '/offers/abc'].map(isModalTrip)).toEqual([true, true, true])
    expect(['/', '/perks', '/wallet', '/offers', '/raayonitx'].map(isModalTrip)).toEqual([false, false, false, false, false])
  })
  it('X / Escape / backdrop (clearModal) and a reload both end it', () => {
    rememberModal({ showAllCategoryId: 'cafes-restaurants', showAllSearch: '' }, NOW)
    clearModal()
    expect(readModal(NOW)).toBeNull()
    rememberModal({ showAllCategoryId: 'cafes-restaurants', showAllSearch: '' }, NOW)
    fromEarlierLoad()
    vi.stubGlobal('performance', navType('reload'))
    expect(readModal(NOW)).toBeNull()
  })
  it('after a refresh, a list opened in the refreshed page still comes back on in-app Back (the load type stays "reload")', () => {
    vi.stubGlobal('performance', navType('reload'))
    rememberModal({ showAllCategoryId: 'cafes-restaurants', showAllSearch: '' }, NOW)
    rememberModal({ showAllCategoryId: 'cafes-restaurants', showAllSearch: 'bar', showAllSub: 'all' }, NOW + 1_000)
    expect(readModal(NOW + 3_000)).toMatchObject({ showAllCategoryId: 'cafes-restaurants', showAllSearch: 'bar' })
  })
})

describe('wiring', () => {
  const read = (f: string) => readFileSync(f, 'utf8')
  it('web: the list leaves a ticket on a business tap, the hub restores and clears it, closing clears it', () => {
    const tab = read('components/raayonit/RaayonitTab.tsx')
    expect(tab).toContain('readModal()')
    expect(tab).not.toMatch(/useEffect\(\(\) => \{ clearModal\(\) \}, \[\]\)/) // a mount must never clear the ticket
    expect(tab).toContain('isModalTrip(window.location.pathname)')
    expect(tab).toContain('rememberModal({ showAllCategoryId: row.id, showAllSearch: \'\' })') // written when the list opens
    expect(tab).toContain('rememberModal({ showAllCategoryId: openRow.id')
    expect(tab).toMatch(/onClose=\{\(\) => \{ clearModal\(\)/)
    expect(tab).toContain('initialIds.length > 0 || initialQuery ? null : readModal()')
    expect(read('components/raayonit/RaayonitCategoryDialog.tsx')).toContain('onOpen={() => onLeave?.(query, category)}')
    expect(read('components/raayonit/ChainTile.tsx')).toContain('onClick={onOpen}')
  })
  it('native: the sheet leaves a ticket through the tile\'s dismiss, the tab restores it on focus, closing clears it', () => {
    const sheet = read('landly-mobile/src/components/RaayonitCategorySheet.tsx')
    expect(sheet).toContain('rememberModalTicket(id, query, category)')
    expect(sheet).toContain('dismiss={leave}')
    expect(sheet).toMatch(/const onClose = \(\) => \{ clearModalTicket\(\)/)
    const tab = read('landly-mobile/src/components/RaayonitTab.tsx')
    expect(tab).toContain('useFocusEffect')
    expect(tab).toContain('peekModalTicket()')
    expect(tab).toContain('rememberModalTicket(row.id, \'\')')
    expect(tab).toContain('<RaayonitCategorySheet id={openRow.id}')
  })
  it('the filters\' own refresh rule is unchanged: filters still come back on back_forward', () => {
    expect(read('lib/offers/raayonitFilterMemory.ts')).toContain('export function readFilters')
  })
})
