import { afterAll, beforeAll, expect, it } from 'vitest'
import { Firestore } from 'firebase-admin/firestore'
import { initializeApp, deleteApp } from 'firebase/app'
import { connectFirestoreEmulator, deleteDoc, doc, getDoc, getFirestore, serverTimestamp, setDoc, terminate, updateDoc } from 'firebase/firestore'

if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8787') {
  throw new Error('Run npm run test:emulator; only the isolated loopback emulator is permitted.')
}
const projectId = 'demo-landly-payments'
const admin = new Firestore({ projectId })
const apps: ReturnType<typeof initializeApp>[] = []
const clients: ReturnType<typeof getFirestore>[] = []
function client(uid: string, verified = true) {
  const app = initializeApp({ projectId, apiKey: 'emulator-only' }, `push-rules-${apps.length}`)
  apps.push(app)
  const db = getFirestore(app)
  clients.push(db)
  connectFirestoreEmulator(db, '127.0.0.1', 8787, { mockUserToken: { sub: uid, email_verified: verified } })
  return db
}
const owner = client('push-owner')
const other = client('push-other')
const unverified = client('push-owner', false)
const TOKEN = 'users/push-owner/pushTokens/hash1'
const row = { token: 't', platform: 'web', provider: 'fcm', deviceId: 'a'.repeat(32), lang: 'en' }
const serverOnly = ['pushTokenOwners/hash1', 'pushDeliveries/voucher_ready_v1']

beforeAll(async () => {
  await admin.doc(TOKEN).set(row)
  await admin.doc(serverOnly[0]!).set({ uid: 'push-owner' })
  await admin.doc(serverOnly[1]!).set({ uid: 'push-owner' })
})
afterAll(async () => {
  await Promise.all([TOKEN, ...serverOnly].map((p) => admin.doc(p).delete()))
  await Promise.all(clients.map((db) => terminate(db)))
  await Promise.all(apps.map((app) => deleteApp(app)))
  await admin.terminate()
})

it('a member reads their own token', async () => {
  expect((await getDoc(doc(owner, TOKEN))).exists()).toBe(true)
})

it('no client creates a token, not even the member', async () => {
  for (const db of [owner, other]) {
    await expect(setDoc(doc(db, 'users/push-owner/pushTokens/hash2'), { ...row, updatedAt: serverTimestamp() })).rejects.toMatchObject({ code: 'permission-denied' })
  }
})

it('no client updates a token, not even the member', async () => {
  await expect(updateDoc(doc(owner, TOKEN), { token: 'mine-now' })).rejects.toMatchObject({ code: 'permission-denied' })
})

it('another member, or an unverified session, can neither read nor delete it', async () => {
  for (const db of [other, unverified]) {
    await expect(getDoc(doc(db, TOKEN))).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(deleteDoc(doc(db, TOKEN))).rejects.toMatchObject({ code: 'permission-denied' })
  }
})

it('owner and delivery records are server-only', async () => {
  for (const path of serverOnly) {
    await expect(getDoc(doc(owner, path)), path).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(setDoc(doc(owner, path), { uid: 'push-owner' }), path).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(deleteDoc(doc(owner, path)), path).rejects.toMatchObject({ code: 'permission-denied' })
  }
})

it('a member removes their own token', async () => {
  await expect(deleteDoc(doc(owner, TOKEN))).resolves.toBeUndefined()
})
