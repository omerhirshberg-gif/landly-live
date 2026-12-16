import { beforeEach, describe, expect, it } from 'vitest'
import { Timestamp } from 'firebase-admin/firestore'
import { MemoryFirestore } from '../helpers/memoryFirestore'
import { parsePushRegistration, type PushRegistration } from '@/lib/push/pushTokens'
import { MAX_TOKENS_PER_MEMBER, pushTokenHash, registerPushToken, removeAllPushTokens, removeDeadToken, unregisterPushDevice } from '@/lib/push/pushTokens.server'

const PHONE = 'a'.repeat(32)
const LAPTOP = 'b'.repeat(32)
const fcm = (n: string) => `fcm-token-${n}-${'x'.repeat(40)}`
const reg = (token: string, deviceId = PHONE): PushRegistration => ({ token, deviceId, platform: 'android', provider: 'fcm', lang: 'he' })

let store: MemoryFirestore
const tokens = (uid: string) => Object.values(store.list(`users/${uid}/pushTokens`)).map((d) => d.token).sort()
const owner = (token: string) => store.read(`pushTokenOwners/${pushTokenHash(token)}`)
beforeEach(() => { store = new MemoryFirestore() })

describe('parsePushRegistration', () => {
  it('derives the provider from the platform, whatever the client says', () => {
    expect(parsePushRegistration({ token: fcm('a'), platform: 'web', provider: 'expo', deviceId: PHONE, lang: 'en' })?.provider).toBe('fcm')
    expect(parsePushRegistration({ token: 'ExponentPushToken[abcdefgh12345678]', platform: 'ios', deviceId: PHONE, lang: 'fr' })?.provider).toBe('expo')
  })
  it.each([
    ['not an object', null],
    ['unknown platform', { token: fcm('a'), platform: 'windows', deviceId: PHONE, lang: 'en' }],
    ['an FCM token claiming to be iOS', { token: fcm('a'), platform: 'ios', deviceId: PHONE, lang: 'en' }],
    ['a token with a slash', { token: `${fcm('a')}/x`, platform: 'android', deviceId: PHONE, lang: 'en' }],
    ['an oversized token', { token: 'x'.repeat(5000), platform: 'android', deviceId: PHONE, lang: 'en' }],
    ['a short device id', { token: fcm('a'), platform: 'android', deviceId: 'abc', lang: 'en' }],
    ['an unknown language', { token: fcm('a'), platform: 'android', deviceId: PHONE, lang: 'de' }],
  ])('refuses %s', (_name, body) => {
    expect(parsePushRegistration(body)).toBeNull()
  })
  it('keeps only the known fields', () => {
    expect(Object.keys(parsePushRegistration({ ...reg(fcm('a')), uid: 'someone', admin: true })!).sort()).toEqual(['deviceId', 'lang', 'platform', 'provider', 'token'])
  })
})

describe('registerPushToken', () => {
  it('writes the token under its hash, with an owner', async () => {
    await registerPushToken(store.db, 'alice', reg(fcm('1')))
    expect(store.read(`users/alice/pushTokens/${pushTokenHash(fcm('1'))}`)).toMatchObject({ token: fcm('1'), deviceId: PHONE, lang: 'he' })
    expect(owner(fcm('1'))).toMatchObject({ uid: 'alice', deviceId: PHONE })
  })
  it('is idempotent and keeps createdAt', async () => {
    const hash = pushTokenHash(fcm('1'))
    await registerPushToken(store.db, 'alice', reg(fcm('1')))
    store.seed(`users/alice/pushTokens/${hash}`, { ...store.read(`users/alice/pushTokens/${hash}`), createdAt: Timestamp.fromMillis(1000) })
    await registerPushToken(store.db, 'alice', reg(fcm('1')))
    expect(tokens('alice')).toEqual([fcm('1')])
    expect((store.read(`users/alice/pushTokens/${hash}`)!.createdAt as Timestamp).toMillis()).toBe(1000)
  })
  it('moves a token to the member who registers it next', async () => {
    await registerPushToken(store.db, 'alice', reg(fcm('1')))
    await registerPushToken(store.db, 'bob', reg(fcm('1')))
    expect(tokens('alice')).toEqual([])
    expect(tokens('bob')).toEqual([fcm('1')])
    expect(owner(fcm('1'))?.uid).toBe('bob')
  })
  it('replaces a device\'s rotated token instead of adding one', async () => {
    await registerPushToken(store.db, 'alice', reg(fcm('old')))
    await registerPushToken(store.db, 'alice', reg(fcm('new')))
    expect(tokens('alice')).toEqual([fcm('new')])
    expect(owner(fcm('old'))).toBeUndefined()
  })
  it('clears the previous member\'s token for the device even when the token itself changed', async () => {
    await registerPushToken(store.db, 'alice', reg(fcm('old')))
    await registerPushToken(store.db, 'bob', reg(fcm('new')))
    expect(tokens('alice')).toEqual([])
    expect(owner(fcm('old'))).toBeUndefined()
  })
  it('leaves the member\'s other devices alone', async () => {
    await registerPushToken(store.db, 'alice', reg(fcm('phone')))
    await registerPushToken(store.db, 'alice', reg(fcm('laptop'), LAPTOP))
    expect(tokens('alice')).toEqual([fcm('laptop'), fcm('phone')])
  })
  it('caps a member\'s devices, dropping the oldest', async () => {
    for (let i = 0; i < MAX_TOKENS_PER_MEMBER; i++) {
      const hash = pushTokenHash(fcm(`t${i}`))
      store.seed(`users/alice/pushTokens/${hash}`, { token: fcm(`t${i}`), deviceId: `device-number-${String(i).padStart(4, '0')}`, updatedAt: Timestamp.fromMillis(1000 + i) })
      store.seed(`pushTokenOwners/${hash}`, { uid: 'alice', deviceId: `device-number-${String(i).padStart(4, '0')}` })
    }
    await registerPushToken(store.db, 'alice', reg(fcm('newest')))
    expect(tokens('alice')).toHaveLength(MAX_TOKENS_PER_MEMBER)
    expect(tokens('alice')).not.toContain(fcm('t0'))
    expect(owner(fcm('t0'))).toBeUndefined()
  })
})

describe('removal', () => {
  beforeEach(async () => {
    await registerPushToken(store.db, 'alice', reg(fcm('phone')))
    await registerPushToken(store.db, 'alice', reg(fcm('laptop'), LAPTOP))
  })
  it('turning push off removes this device only', async () => {
    await unregisterPushDevice(store.db, 'alice', PHONE)
    expect(tokens('alice')).toEqual([fcm('laptop')])
    expect(owner(fcm('phone'))).toBeUndefined()
  })
  it('one member cannot unregister another\'s device', async () => {
    await unregisterPushDevice(store.db, 'mallory', PHONE)
    expect(tokens('alice')).toHaveLength(2)
    expect(owner(fcm('phone'))?.uid).toBe('alice')
  })
  it('a dead token goes without taking a new owner\'s record with it', async () => {
    const hash = pushTokenHash(fcm('phone'))
    store.seed(`pushTokenOwners/${hash}`, { uid: 'bob', deviceId: PHONE })
    await removeDeadToken(store.db, 'alice', hash)
    expect(tokens('alice')).toEqual([fcm('laptop')])
    expect(owner(fcm('phone'))?.uid).toBe('bob')
  })
  it('removeAllPushTokens clears every device of that member and nobody else', async () => {
    await registerPushToken(store.db, 'bob', reg(fcm('bob'), 'c'.repeat(32)))
    await removeAllPushTokens(store.db, 'alice')
    expect(tokens('alice')).toEqual([])
    expect(owner(fcm('phone'))).toBeUndefined()
    expect(owner(fcm('laptop'))).toBeUndefined()
    expect(tokens('bob')).toEqual([fcm('bob')])
  })
})
