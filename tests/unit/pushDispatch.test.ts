import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Timestamp } from 'firebase-admin/firestore'
import { MemoryFirestore } from '../helpers/memoryFirestore'

const mocks = vi.hoisted(() => ({ sendEach: vi.fn() }))
vi.mock('@/lib/firebase/admin', () => ({
  getAdminMessaging: () => ({ sendEach: mocks.sendEach }),
  getAdminDb: () => { throw new Error('dispatch takes its db as an argument') },
  getAdminAuth: () => ({}),
}))

import { checkPushReceipts, sendPushToUser } from '@/lib/push/dispatch.server'
import { notifyVoucherExpiring, notifyVoucherReady } from '@/lib/push/events.server'
import { isPushPath, pushCopy, type PushEvent } from '@/lib/push/messages'
import { pushTokenHash, registerPushToken } from '@/lib/push/pushTokens.server'
import { translations, type Lang } from '@/lib/i18n/translations'

const IOS = 'ExponentPushToken[abcdefgh12345678]'
const ANDROID = `android-${'x'.repeat(60)}`
const WEB = `web-${'y'.repeat(60)}`
const push = { key: 'voucher_ready_v1', event: 'voucher_ready' as PushEvent, path: '/member/vouchers/v1' }

let store: MemoryFirestore
const fetchMock = vi.fn()
const expoOk = () => fetchMock.mockResolvedValue(Response.json({ data: [{ status: 'ok', id: 'ticket-1' }] }))

beforeEach(async () => {
  vi.stubEnv('LANDLY_PUSH_ENABLED', 'true')
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  fetchMock.mockReset()
  mocks.sendEach.mockReset()
  mocks.sendEach.mockImplementation(async (messages: unknown[]) => ({ responses: messages.map(() => ({ success: true })) }))
  expoOk()
  store = new MemoryFirestore()
  store.seed('users/alice', { email: 'a@landly.test' })
  await registerPushToken(store.db, 'alice', { token: IOS, platform: 'ios', provider: 'expo', deviceId: 'i'.repeat(32), lang: 'he' })
  await registerPushToken(store.db, 'alice', { token: ANDROID, platform: 'android', provider: 'fcm', deviceId: 'a'.repeat(32), lang: 'fr' })
  await registerPushToken(store.db, 'alice', { token: WEB, platform: 'web', provider: 'fcm', deviceId: 'w'.repeat(32), lang: 'en' })
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the launch switch', () => {
  it.each(['', 'false', 'TRUE', '1'])('sends nothing when LANDLY_PUSH_ENABLED is %j', async (value) => {
    vi.stubEnv('LANDLY_PUSH_ENABLED', value)
    expect((await sendPushToUser(store.db, 'alice', push)).skipped).toBe('disabled')
    expect(fetchMock).not.toHaveBeenCalled()
    expect(mocks.sendEach).not.toHaveBeenCalled()
  })
})

describe('sendPushToUser', () => {
  it('sends iOS through Expo and Android and web through FCM, each in its own language', async () => {
    expect(await sendPushToUser(store.db, 'alice', push)).toEqual({ sent: 3, failed: 0, removed: 0 })
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).toEqual([{ to: IOS, title: translations.he.push_voucher_ready_title, body: translations.he.push_voucher_ready_body, sound: 'default', priority: 'high', data: { path: push.path } }])
    const sent = mocks.sendEach.mock.calls[0]![0] as { token: string; data: Record<string, string>; notification?: unknown }[]
    const android = sent.find((m) => m.token === ANDROID)!
    // The shape expo-notifications presents and reads tap data from.
    expect(android.data).toEqual({ title: translations.fr.push_voucher_ready_title, message: translations.fr.push_voucher_ready_body, body: JSON.stringify({ path: push.path }), channelId: 'vouchers' })
    expect(android.notification).toBeUndefined()
    expect(sent.find((m) => m.token === WEB)!.data).toEqual({ title: 'Your voucher is ready', body: translations.en.push_voucher_ready_body, path: push.path, lang: 'en', dir: 'ltr' })
  })
  it('sends one event once', async () => {
    await sendPushToUser(store.db, 'alice', push)
    expect((await sendPushToUser(store.db, 'alice', push)).skipped).toBe('duplicate')
    expect(mocks.sendEach).toHaveBeenCalledTimes(1)
  })
  it('releases the event when no device could be reached, so a retry can send it', async () => {
    fetchMock.mockRejectedValue(new Error('offline'))
    mocks.sendEach.mockRejectedValue(new Error('offline'))
    expect(await sendPushToUser(store.db, 'alice', push)).toEqual({ sent: 0, failed: 3, removed: 0 })
    expect(store.read(`pushDeliveries/${push.key}`)).toBeUndefined()
  })
  it('removes a token FCM says is unregistered, and keeps one that failed for another reason', async () => {
    mocks.sendEach.mockImplementation(async (messages: { token: string }[]) => ({
      responses: messages.map((m) => ({ success: false, error: { code: m.token === ANDROID ? 'messaging/registration-token-not-registered' : 'messaging/internal-error' } })),
    }))
    expect(await sendPushToUser(store.db, 'alice', push)).toEqual({ sent: 1, failed: 1, removed: 1 })
    expect(store.read(`users/alice/pushTokens/${pushTokenHash(ANDROID)}`)).toBeUndefined()
    expect(store.read(`users/alice/pushTokens/${pushTokenHash(WEB)}`)).toBeDefined()
  })
  it('skips a token now owned by someone else', async () => {
    store.seed(`pushTokenOwners/${pushTokenHash(WEB)}`, { uid: 'bob' })
    expect((await sendPushToUser(store.db, 'alice', push)).sent).toBe(2)
  })
  it('skips devices registered before the member\'s sessions were revoked', async () => {
    store.seed('users/alice', { sessionsValidAfter: Timestamp.fromMillis(Date.now() + 60_000) })
    expect((await sendPushToUser(store.db, 'alice', push)).skipped).toBe('no_devices')
  })
  it.each(['suspended', 'banned'])('sends nothing to a %s member', async (status) => {
    store.seed('users/alice', { status })
    expect((await sendPushToUser(store.db, 'alice', push)).skipped).toBe('inactive')
  })
  it('sends nothing to a deleted member', async () => {
    expect((await sendPushToUser(store.db, 'nobody', push)).skipped).toBe('inactive')
  })
  it('never throws', async () => {
    const broken = { collection: () => { throw new Error('firestore down') } } as never
    await expect(sendPushToUser(broken, 'alice', push)).resolves.toMatchObject({ skipped: 'error' })
  })
})

describe('receipts', () => {
  const later = () => Timestamp.fromMillis(Date.now() + 20 * 60_000)
  it('waits 15 minutes before asking', async () => {
    await sendPushToUser(store.db, 'alice', push)
    expect(await checkPushReceipts(store.db)).toEqual({ checked: 0, removed: 0 })
  })
  it('removes an iOS token APNs no longer knows', async () => {
    await sendPushToUser(store.db, 'alice', push)
    fetchMock.mockResolvedValue(Response.json({ data: { 'ticket-1': { status: 'error', details: { error: 'DeviceNotRegistered' } } } }))
    expect(await checkPushReceipts(store.db, later())).toEqual({ checked: 1, removed: 1 })
    expect(store.read(`users/alice/pushTokens/${pushTokenHash(IOS)}`)).toBeUndefined()
    expect(store.read(`pushDeliveries/${push.key}`)).toMatchObject({ receiptsPending: false, tickets: [] })
  })
  it('keeps a ticket Expo has no receipt for yet', async () => {
    await sendPushToUser(store.db, 'alice', push)
    fetchMock.mockResolvedValue(Response.json({ data: {} }))
    await checkPushReceipts(store.db, later())
    expect(store.read(`pushDeliveries/${push.key}`)).toMatchObject({ receiptsPending: true })
  })
})

describe('v1 events', () => {
  it('voucher ready: only for a paid order, keyed by its voucher', async () => {
    store.seed('orders/o1', { status: 'pending', userId: 'alice', voucherId: 'v1' })
    await notifyVoucherReady(store.db, 'o1')
    expect(mocks.sendEach).not.toHaveBeenCalled()
    store.seed('orders/o1', { status: 'paid', userId: 'alice', voucherId: 'v1' })
    await notifyVoucherReady(store.db, 'o1')
    expect(store.read('pushDeliveries/voucher_ready_v1')).toMatchObject({ uid: 'alice', event: 'voucher_ready' })
  })
  it('the 30-day and 7-day reminders are separate events', async () => {
    await notifyVoucherExpiring(store.db, 'alice', 'v1', 'd30')
    await notifyVoucherExpiring(store.db, 'alice', 'v1', 'd7')
    await notifyVoucherExpiring(store.db, 'alice', 'v1', 'd7')
    expect(Object.keys(store.list('pushDeliveries')).sort()).toEqual(['voucher_expiring_d30_v1', 'voucher_expiring_d7_v1'])
  })
})

describe('what a notification may say and open', () => {
  const events: PushEvent[] = ['voucher_ready', 'voucher_expiring_30', 'voucher_expiring_7', 'test']
  it.each(['en', 'he', 'ru', 'fr', 'es'] as Lang[])('has copy for every event in %s, with no placeholders for personal data', (lang) => {
    for (const event of events) {
      const { title, body } = pushCopy(event, lang)
      expect(title).toBeTruthy()
      expect(body).toBeTruthy()
      expect(`${title} ${body}`).not.toMatch(/\{|₪/)
    }
  })
  it.each(['/member', '/member/vouchers/abc_123', '/member/vouchers/a%20b'])('allows %s', (path) => {
    expect(isPushPath(path)).toBe(true)
  })
  it.each(['https://evil.test', '//evil.test', '/member/vouchers/..', '/member/vouchers/a/b', '/admin', '/member?next=//evil.test', '/memberx', null, 7])('refuses %s', (path) => {
    expect(isPushPath(path)).toBe(false)
  })
  it('the service worker enforces the same paths', async () => {
    const { readFileSync } = await import('node:fs')
    const worker = readFileSync('public/firebase-messaging-sw.js', 'utf8')
    expect(worker).toContain(String.raw`const PATH = /^\/member(?:\/vouchers\/[A-Za-z0-9_%~.-]{1,512})?$/`)
    expect(worker).not.toMatch(/importScripts|apiKey|projectId/)
  })
})
