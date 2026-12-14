// The Settings marketing switch: the server's time on each choice, and what it does to the unsubscribe lists.
import { afterAll, beforeEach, expect, it, vi } from 'vitest'
import { FieldValue, Firestore, Timestamp } from 'firebase-admin/firestore'
import { emailHash } from '@/lib/newsletter/audience.server'
import { setMarketingPreference } from '@/lib/newsletter/marketingPreference.server'

vi.mock('server-only', () => ({}))
if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8787') {
  throw new Error('Run npm run test:emulator; only the isolated loopback emulator is permitted.')
}
const db = new Firestore({ projectId: 'demo-landly-payments' })
vi.mock('@/lib/firebase/admin', () => ({ getAdminDb: () => db }))

const email = 'mkt@landly.test'
const user = db.doc('users/mkt1')
const suppression = db.doc(`newsletter_suppressions/${emailHash(email)}`)
const set = (optIn: boolean) => setMarketingPreference(db, 'mkt1', email, optIn, FieldValue.serverTimestamp())

beforeEach(async () => { await suppression.delete(); await user.set({ email, marketingOptIn: false }) })
afterAll(async () => { await suppression.delete(); await user.delete(); await db.terminate() })

it('stamps an opt-in, then an opt-out that also suppresses the address, then lifts it on a fresh opt-in', async () => {
  expect(await set(true)).toBe(true)
  expect((await user.get()).data()).toMatchObject({ marketingOptIn: true, marketingOptInSource: 'settings' })
  expect((await user.get()).get('marketingOptInAt')).toBeInstanceOf(Timestamp)
  await set(false)
  expect((await user.get()).get('marketingOptIn')).toBe(false)
  expect((await user.get()).get('unsubscribedAt')).toBeInstanceOf(Timestamp)
  expect((await suppression.get()).get('reason')).toBe('unsubscribe')
  await set(true)
  expect((await suppression.get()).exists).toBe(false)
  expect((await user.get()).get('unsubscribedAt')).toBeUndefined()
})

it('never lifts a suppression the team set, and writes nothing without a profile', async () => {
  await suppression.set({ reason: 'admin', email })
  await set(true)
  expect((await suppression.get()).exists).toBe(true)
  expect(await setMarketingPreference(db, 'nobody', email, true, FieldValue.serverTimestamp())).toBe(false)
})
