import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchOffersFromApi, OFFERS_API_TIMEOUT_MS } from '@/lib/offers/offersApi'
import { createOffersStore } from '@/lib/offers/offersStore'

// The catalogue's only path is /api/public/offers: a hung request must end by itself, and the store must keep its last good copy.
afterEach(() => { vi.useRealTimers() })

const hangingFetch = ((_url: string, init?: RequestInit) => new Promise((_resolve, reject) => {
  init?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
})) as unknown as typeof fetch

describe('fetchOffersFromApi', () => {
  it('aborts a request that never answers after the timeout', async () => {
    vi.useFakeTimers()
    const pending = fetchOffersFromApi(hangingFetch)
    const caught = pending.then(() => new Error('resolved'), (e: Error) => e)
    await vi.advanceTimersByTimeAsync(OFFERS_API_TIMEOUT_MS - 1)
    let settled = false
    void pending.catch(() => { settled = true })
    await Promise.resolve()
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(2)
    expect((await caught).name).toBe('AbortError')
  })
})

describe('the store when a refresh hangs or fails', () => {
  it('keeps serving its last good copy, and only reports failure when it has none', async () => {
    vi.useFakeTimers()
    let call = 0
    const store = createOffersStore({
      load: () => (++call === 1 ? Promise.resolve([{ id: 'a' }] as never) : fetchOffersFromApi(hangingFetch)),
      storageKey: null,
    })
    expect((await store.get()).map((o: { id: string }) => o.id)).toEqual(['a'])
    // Pull-to-refresh while the network hangs: the request is aborted, and the held list is still what the screens show.
    const refresh = store.get({ force: true }).catch((e: Error) => e)
    await vi.advanceTimersByTimeAsync(OFFERS_API_TIMEOUT_MS + 1)
    await refresh
    expect(store.getSnapshot().offers?.map((o: { id: string }) => o.id)).toEqual(['a'])
  })
})
