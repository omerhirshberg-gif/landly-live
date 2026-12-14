// termsScrolledAt: stamped with the server's time, once, on new accounts only.
import { afterAll, beforeEach, expect, it, vi } from 'vitest'
import { Firestore, Timestamp } from 'firebase-admin/firestore'
import { discardUnconsentedProfile, recordConsent, syncNewAccountConsent } from '@/lib/legal/consent.server'

vi.mock('server-only', () => ({}))
if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8787') {
  throw new Error('Run npm run test:emulator; only the isolated loopback emulator is permitted.')
}
const db = new Firestore({ projectId: 'demo-landly-payments' })
const get = async (path: string) => (await db.doc(path).get()).data()
const reset = async () => { for (const path of ['users/s1', 'consents/s1']) await db.doc(path).delete() }
const profile = (createdAt = Timestamp.now()) => db.doc('users/s1').set({ agreedToTerms: true, createdAt })

beforeEach(reset)
afterAll(async () => { await reset(); await db.terminate() })

it('email sign-up records it with the consent, and a later report keeps the first time', async () => {
  await recordConsent(db, 's1', 'signup_checkbox', true)
  const first = (await get('consents/s1'))!.termsScrolledAt
  expect(first).toBeInstanceOf(Timestamp)
  await recordConsent(db, 's1', 'signup_checkbox', true)
  expect((await get('consents/s1'))!.termsScrolledAt).toEqual(first)
})

it('stamps a new Google or Apple account on both records, including after consent was already kept', async () => {
  await profile()
  await syncNewAccountConsent(db, 's1', 'google.com')
  expect((await get('users/s1'))!.termsScrolledAt).toBeUndefined()
  await syncNewAccountConsent(db, 's1', 'google.com', Date.now(), true)
  expect((await get('users/s1'))!.termsScrolledAt).toBeInstanceOf(Timestamp)
  expect((await get('consents/s1'))!.termsScrolledAt).toBeInstanceOf(Timestamp)
})

it('never stamps an account older than a week', async () => {
  await profile(Timestamp.fromMillis(Date.now() - 30 * 86_400_000))
  await db.doc('consents/s1').set({ agreedToTerms: true, termsVersion: '2026-01-01', termsAgreedAt: Timestamp.now() })
  await syncNewAccountConsent(db, 's1', 'google.com', Date.now(), true)
  expect((await get('users/s1'))!.termsScrolledAt).toBeUndefined()
  expect((await get('consents/s1'))!.termsScrolledAt).toBeUndefined()
})

it('records nothing for a stub until the reader is accepted, then writes both records with the server time', async () => {
  await db.doc('users/s1').set({ createdAt: Timestamp.now() })
  expect(await syncNewAccountConsent(db, 's1', 'google.com')).toBe(false)
  expect((await get('users/s1'))!.agreedToTerms).toBeUndefined()
  expect(await syncNewAccountConsent(db, 's1', 'google.com', Date.now(), true)).toBe(true)
  for (const path of ['users/s1', 'consents/s1']) {
    expect(await get(path)).toMatchObject({ agreedToTerms: true, isAgeConfirmed: true })
    expect((await get(path))!.termsAgreedAt).toBeInstanceOf(Timestamp)
    expect((await get(path))!.termsScrolledAt).toBeInstanceOf(Timestamp)
  }
  expect((await get('consents/s1'))!.source).toBe('onboarding_reader')
})

it('a declined stub is removed; an accepted or used profile never is', async () => {
  await db.doc('users/s1').set({ createdAt: Timestamp.now() })
  await db.doc('users/s1/sessions/a').set({ x: 1 })
  expect(await discardUnconsentedProfile(db, 's1')).toBe(true)
  expect(await get('users/s1')).toBeUndefined()
  expect(await get('users/s1/sessions/a')).toBeUndefined()
  await profile()
  expect(await discardUnconsentedProfile(db, 's1')).toBe(false)
  await db.doc('users/s1').set({ createdAt: Timestamp.now() })
  await db.doc('orders/o-s1').set({ userId: 's1' })
  expect(await discardUnconsentedProfile(db, 's1')).toBe(false)
  await db.doc('orders/o-s1').delete()
})
