import { afterAll, beforeAll, expect, it } from 'vitest'
import { Firestore } from 'firebase-admin/firestore'
import { initializeApp, deleteApp } from 'firebase/app'
import { connectFirestoreEmulator, deleteDoc, deleteField, doc, getDoc, getFirestore, serverTimestamp, setDoc, terminate, updateDoc } from 'firebase/firestore'

if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8787') {
  throw new Error('Run npm run test:emulator; only the isolated loopback emulator is permitted.')
}
const projectId = 'demo-landly-payments'
const admin = new Firestore({ projectId })
const apps: ReturnType<typeof initializeApp>[] = []
const clients: ReturnType<typeof getFirestore>[] = []
function client(uid: string, email?: string) {
  const app = initializeApp({ projectId, apiKey: 'emulator-only' }, `user-rules-${apps.length}`)
  apps.push(app)
  const db = getFirestore(app)
  clients.push(db)
  connectFirestoreEmulator(db, '127.0.0.1', 8787, { mockUserToken: { sub: uid, email_verified: true, ...(email ? { email } : {}) } })
  return db
}
const owner = client('contact-owner')
const fresh = client('contact-fresh', 'a@landly.test')
const OWNER = 'users/contact-owner'

beforeAll(async () => {
  await admin.doc(OWNER).set({ email: 'old@landly.test', phone: '+972501234567', pendingEmail: 'new@landly.test', pendingPhone: '+12025550123', phoneVerified: true, welcomeEmailSent: true })
  await admin.doc('emailChangeRequests/contact-owner').set({ newEmail: 'new@landly.test', tokenHash: 'hash' })
  await admin.doc('phoneVerifications/contact-owner').set({ phone: '+12025550123', codeHash: 'hash', attempts: 0 })
})
afterAll(async () => {
  await Promise.all([OWNER, 'users/contact-fresh', 'emailChangeRequests/contact-owner', 'phoneVerifications/contact-owner'].map((p) => admin.doc(p).delete()))
  await Promise.all(clients.map((db) => terminate(db)))
  await Promise.all(apps.map((app) => deleteApp(app)))
  await admin.terminate()
})

it('the member reads their pending change but can still edit ordinary fields and the phone directly', async () => {
  const snap = await getDoc(doc(owner, OWNER))
  expect(snap.data()).toMatchObject({ pendingEmail: 'new@landly.test', pendingPhone: '+12025550123' })
  await expect(updateDoc(doc(owner, OWNER), { israelRegion: 'center', phone: '+33612345678' })).resolves.toBeUndefined()
  await expect(updateDoc(doc(owner, OWNER), { marketingOptIn: false })).resolves.toBeUndefined()
})

it('the account email, pending fields and welcome-email flag are server-only', async () => {
  for (const patch of [
    { email: 'swap@landly.test' },
    { pendingEmail: 'attacker@landly.test' },
    { pendingEmail: deleteField() },
    { pendingPhone: '+447911123456' },
    { pendingPhoneRequestedAt: null },
    { phoneVerified: false },
    { phoneVerified: deleteField() },
    { verifiedPhone: '+972509999999' },
    { isAdmin: true },
    { role: 'admin' },
    { balance: 1000 },
    { credits: 1000 },
    { kycTier: 3 },
    { sessionsValidAfter: null },
    { welcomeEmailSent: false },
    { welcomeEmailSent: deleteField() },
    { welcomeEmailSentAt: null },
    { marketingOptInAt: null },
    { marketingOptInSource: 'signup' },
    { emailVerifiedAt: null },
  ]) {
    await expect(updateDoc(doc(owner, OWNER), patch), JSON.stringify(Object.keys(patch))).rejects.toMatchObject({ code: 'permission-denied' })
  }
})

it('a new profile cannot be created with a pending change', async () => {
  await expect(setDoc(doc(fresh, 'users/contact-fresh'), { email: 'a@landly.test', pendingEmail: 'b@landly.test' })).rejects.toMatchObject({ code: 'permission-denied' })
  await expect(setDoc(doc(fresh, 'users/contact-fresh'), { email: 'a@landly.test', phone: '+12025550123', phoneVerified: true })).rejects.toMatchObject({ code: 'permission-denied' })
  await expect(setDoc(doc(fresh, 'users/contact-fresh'), { email: 'a@landly.test', phone: '' })).resolves.toBeUndefined()
})

it('tokens and codes are unreadable and unwritable by their own member', async () => {
  for (const path of ['emailChangeRequests/contact-owner', 'phoneVerifications/contact-owner']) {
    await expect(getDoc(doc(owner, path))).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(setDoc(doc(owner, path), { tokenHash: 'mine' })).rejects.toMatchObject({ code: 'permission-denied' })
  }
})

it('passkeys, WebAuthn challenges and the WebAuthn user handle are server-only', async () => {
  await admin.doc('passkeys/owner-credential').set({ uid: 'contact-owner', counter: 1 })
  await admin.doc('webauthnChallenges/owner-challenge').set({ challenge: 'abc', purpose: 'login', uid: null })
  try {
    for (const path of ['passkeys/owner-credential', 'webauthnChallenges/owner-challenge']) {
      await expect(getDoc(doc(owner, path)), path).rejects.toMatchObject({ code: 'permission-denied' })
      await expect(setDoc(doc(owner, path), { uid: 'contact-owner' }), path).rejects.toMatchObject({ code: 'permission-denied' })
    }
    await expect(setDoc(doc(owner, 'passkeys/planted'), { uid: 'contact-owner', publicKey: 'x' })).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(updateDoc(doc(owner, OWNER), { webauthnUserId: 'swapped' })).rejects.toMatchObject({ code: 'permission-denied' })
  } finally {
    await Promise.all(['passkeys/owner-credential', 'webauthnChallenges/owner-challenge'].map((p) => admin.doc(p).delete()))
  }
})

it('the Terms acceptance is written once at creation and frozen; only the server sets its version', async () => {
  const member = client('contact-consent', 'c@landly.test')
  const ref = doc(member, 'users/contact-consent')
  const base = { email: 'c@landly.test', agreedToTerms: true, isAgeConfirmed: true }
  await expect(setDoc(ref, { ...base, termsAgreedAt: new Date('2020-01-01') })).rejects.toMatchObject({ code: 'permission-denied' })
  await expect(setDoc(ref, { ...base, termsAgreedAt: serverTimestamp(), termsVersion: '2099-01-01' })).rejects.toMatchObject({ code: 'permission-denied' })
  // Only the server says the sign-up reader was scrolled through.
  await expect(setDoc(ref, { ...base, termsAgreedAt: serverTimestamp(), termsScrolledAt: serverTimestamp() })).rejects.toMatchObject({ code: 'permission-denied' })
  await expect(setDoc(ref, { ...base, termsAgreedAt: serverTimestamp() })).resolves.toBeUndefined()
  for (const patch of [{ agreedToTerms: false }, { isAgeConfirmed: false }, { termsAgreedAt: serverTimestamp() }, { termsAgreedAt: deleteField() }, { termsVersion: '2099-01-01' }, { termsScrolledAt: serverTimestamp() }]) {
    await expect(updateDoc(ref, patch), JSON.stringify(Object.keys(patch))).rejects.toMatchObject({ code: 'permission-denied' })
  }
  await expect(updateDoc(ref, { israelRegion: 'center' })).resolves.toBeUndefined()
  for (const path of ['consents/contact-consent', 'cancellationRequests/some-voucher']) {
    await expect(getDoc(doc(member, path))).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(setDoc(doc(member, path), { userId: 'contact-consent' })).rejects.toMatchObject({ code: 'permission-denied' })
  }
  await admin.doc('users/contact-consent').delete()
})

it('a member cannot delete their profile, so server-owned fields cannot be shed by recreating it', async () => {
  await expect(deleteDoc(doc(owner, OWNER))).rejects.toMatchObject({ code: 'permission-denied' })
  expect((await admin.doc(OWNER).get()).get('welcomeEmailSent')).toBe(true)
})

it('a member cannot create a profile under someone else’s uid', async () => {
  const other = client('contact-intruder', 'i@landly.test')
  await expect(setDoc(doc(other, 'users/contact-victim'), { email: 'i@landly.test' })).rejects.toMatchObject({ code: 'permission-denied' })
})

it('a new profile cannot carry privileged or server-owned keys', async () => {
  const member = client('contact-privileged', 'p@landly.test')
  const ref = doc(member, 'users/contact-privileged')
  const patches = [
    { isAdmin: true }, { role: 'admin' }, { balance: 1000 }, { credits: 1000 }, { kycTier: 3 },
    { sessionsValidAfter: serverTimestamp() }, { welcomeEmailSent: true }, { phoneVerified: true }, { verifiedPhone: '+972501234567' },
  ]
  for (const patch of patches) {
    await expect(setDoc(ref, { email: 'p@landly.test', ...patch }), JSON.stringify(Object.keys(patch))).rejects.toMatchObject({ code: 'permission-denied' })
  }
  expect((await admin.doc('users/contact-privileged').get()).exists).toBe(false)
})

it('a new profile’s email must be the caller’s own, so marketing mail cannot be aimed at someone else', async () => {
  const member = client('contact-optin', 'mine@landly.test')
  const ref = doc(member, 'users/contact-optin')
  await expect(setDoc(ref, { email: 'victim@landly.test', marketingOptIn: true })).rejects.toMatchObject({ code: 'permission-denied' })
  const noEmail = client('contact-noemail')
  await expect(setDoc(doc(noEmail, 'users/contact-noemail'), { email: 'victim@landly.test', marketingOptIn: true })).rejects.toMatchObject({ code: 'permission-denied' })
  await expect(setDoc(doc(noEmail, 'users/contact-noemail'), { email: '' })).resolves.toBeUndefined()
  await expect(setDoc(ref, { email: 'mine@landly.test', marketingOptIn: true })).resolves.toBeUndefined()
  await Promise.all(['users/contact-optin', 'users/contact-noemail'].map((p) => admin.doc(p).delete()))
})
