import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchPushEnabled, fetchPushFlag } from '@/lib/push/pushClient'

vi.mock('@/lib/account/webSession', () => ({ webSessionId: () => 'a'.repeat(32) }))

// The app's module, loaded by path: a static import would pull landly-mobile into the website's typecheck.
type NativeSnapshot = {
  isPushRegistered: (uid: string) => Promise<boolean>
  rememberPushRegistered: (uid: string, on: boolean) => Promise<void>
  warmPushSnapshot: (uid: string) => void
}
const NATIVE = '../../landly-mobile/src/lib'

const disk = new Map<string, string>()
const json = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status }))
const failing = () => vi.fn(async () => Promise.reject(new Error('offline')))

beforeEach(() => {
  disk.clear()
  vi.resetModules()
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('fetchPushFlag', () => {
  it.each<[string, () => unknown, boolean | null]>([
    ['on', () => json({ enabled: true }), true],
    ['off', () => json({ enabled: false }), false],
    ['server error', () => json({}, 500), null],
    ['unexpected body', () => json({}), null],
    ['offline', failing, null],
  ])('%s -> %s', async (_, fetcher, expected) => {
    vi.stubGlobal('fetch', fetcher())
    expect(await fetchPushFlag()).toBe(expected)
  })

  it('still reads as off for callers that only want a boolean', async () => {
    vi.stubGlobal('fetch', failing())
    expect(await fetchPushEnabled()).toBe(false)
  })
})

describe('web snapshot', () => {
  const load = () => import('@/lib/push/webPushSnapshot')
  beforeEach(() => {
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => disk.get(k) ?? null,
      setItem: (k: string, v: string) => void disk.set(k, v),
      removeItem: (k: string) => void disk.delete(k),
    })
  })

  it('remembers a real answer for the next visit', async () => {
    vi.stubGlobal('fetch', json({ enabled: true }))
    await (await load()).warmWebPushSnapshot()
    vi.resetModules()
    expect((await load()).cachedPushFlag()).toBe(true)
  })

  it('does not remember a failure, or let one replace a real answer', async () => {
    vi.stubGlobal('fetch', failing())
    let store = await load()
    await store.warmWebPushSnapshot()
    expect(store.cachedPushFlag()).toBeNull()
    disk.set('landly.push.flag', '1')
    vi.resetModules()
    store = await load()
    await store.warmWebPushSnapshot()
    expect(store.cachedPushFlag()).toBe(true)
  })

  it('keeps "on in this browser" to the member who turned it on', async () => {
    const store = await load()
    store.rememberWebPushRegistered('alice', true)
    expect(store.isWebPushRegistered('alice')).toBe(true)
    expect(store.isWebPushRegistered('bob')).toBe(false)
    store.rememberWebPushRegistered('alice', false)
    expect(store.isWebPushRegistered('alice')).toBe(false)
    expect(disk.has('landly.push.on.alice')).toBe(false)
  })
})

describe('native snapshot', () => {
  const load = async (base = 'https://dev.example') => {
    vi.doMock('../../landly-mobile/node_modules/@react-native-async-storage/async-storage', () => ({
      default: {
        getItem: async (k: string) => disk.get(k) ?? null,
        setItem: async (k: string, v: string) => void disk.set(k, v),
        removeItem: async (k: string) => void disk.delete(k),
      },
    }))
    vi.doMock('@shared/push/pushClient', () => import('@/lib/push/pushClient'))
    vi.doMock(`${NATIVE}/env`, () => ({ API_BASE_URL: base }))
    vi.doMock(`${NATIVE}/push/notificationPermission`, () => ({
      notificationsModule: () => ({}),
      readNotificationPermission: async () => 'granted',
    }))
    return (await import(/* @vite-ignore */ `${NATIVE}/push/pushSnapshot`)) as NativeSnapshot
  }

  it('keeps "on for this phone" to the member who turned it on', async () => {
    const store = await load()
    await store.rememberPushRegistered('alice', true)
    expect(await store.isPushRegistered('alice')).toBe(true)
    expect(await store.isPushRegistered('bob')).toBe(false)
    await store.rememberPushRegistered('alice', false)
    expect(await store.isPushRegistered('alice')).toBe(false)
    expect(disk.has('landly.push.on.alice')).toBe(false)
  })

  it('does not let a slow disk read overwrite a newer tap', async () => {
    const store = await load()
    const reading = store.isPushRegistered('alice')
    void store.rememberPushRegistered('alice', true)
    expect(await reading).toBe(true)
  })

  it('stores the deployment answer under that deployment only', async () => {
    vi.stubGlobal('fetch', json({ enabled: true }))
    const store = await load('https://dev.example')
    store.warmPushSnapshot('alice')
    await vi.waitFor(() => expect(disk.get('landly.push.flag.https://dev.example')).toBe('1'))
    expect(disk.has('landly.push.flag.https://prod.example')).toBe(false)
  })

  it('stores nothing when the request fails', async () => {
    const fetcher = failing()
    vi.stubGlobal('fetch', fetcher)
    const store = await load()
    store.warmPushSnapshot('alice')
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalled())
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect([...disk.keys()].filter((k) => k.startsWith('landly.push.flag'))).toEqual([])
  })
})
