import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app'
import { connectStorageEmulator, getBytes, getStorage, list, listAll, ref, uploadBytes, type FirebaseStorage } from 'firebase/storage'

// storage.rules against the Storage emulator: avatars are fetchable by URL, never listable, and take only raster images.
if (process.env.FIREBASE_STORAGE_EMULATOR_HOST !== '127.0.0.1:9797') {
  throw new Error('Run npm run test:emulator; only the isolated loopback emulator is permitted.')
}
const projectId = 'demo-landly-payments'
const bucket = `${projectId}.appspot.com`
const apps: FirebaseApp[] = []
function client(uid?: string, verified = true): FirebaseStorage {
  const app = initializeApp({ projectId, apiKey: 'emulator-only', storageBucket: bucket }, `storage-rules-${apps.length}`)
  apps.push(app)
  const storage = getStorage(app)
  storage.maxUploadRetryTime = 3000
  storage.maxOperationRetryTime = 3000
  connectStorageEmulator(storage, '127.0.0.1', 9797, uid ? { mockUserToken: { sub: uid, email_verified: verified } } : {})
  return storage
}
const owner = client('avatar-owner')
const other = client('avatar-other')
const anonymous = client()
const unverified = client('avatar-unverified', false)
const bytes = new Uint8Array([1, 2, 3])
const upload = (storage: FirebaseStorage, uid: string, contentType: string) => uploadBytes(ref(storage, `avatars/${uid}`), bytes, { contentType })

beforeAll(async () => {
  await upload(owner, 'avatar-owner', 'image/jpeg')
})
afterAll(async () => {
  await Promise.all(apps.map((app) => deleteApp(app)))
})

describe('avatars', () => {
  it('can be fetched by anyone who knows the path', async () => {
    expect(new Uint8Array(await getBytes(ref(anonymous, 'avatars/avatar-owner')))).toEqual(bytes)
  })

  it.each([['anonymous', anonymous], ['another member', other], ['the owner', owner]])('cannot be listed by %s', async (_who, storage) => {
    await expect(listAll(ref(storage, 'avatars'))).rejects.toMatchObject({ code: 'storage/unauthorized' })
    await expect(list(ref(storage, 'avatars'), { maxResults: 1 })).rejects.toMatchObject({ code: 'storage/unauthorized' })
  })

  it.each(['image/jpeg', 'image/png', 'image/webp'])('accepts %s from the owner', async (type) => {
    await expect(upload(owner, 'avatar-owner', type)).resolves.toBeDefined()
  })

  it.each(['image/svg+xml', 'image/gif', 'text/html', 'application/octet-stream'])('refuses %s', async (type) => {
    await expect(upload(owner, 'avatar-owner', type)).rejects.toMatchObject({ code: 'storage/unauthorized' })
  })

  it('refuses a write to someone else’s avatar, and any write without a verified session', async () => {
    await expect(upload(other, 'avatar-owner', 'image/jpeg')).rejects.toMatchObject({ code: 'storage/unauthorized' })
    await expect(upload(anonymous, 'avatar-owner', 'image/jpeg')).rejects.toMatchObject({ code: 'storage/unauthorized' })
    await expect(upload(unverified, 'avatar-unverified', 'image/jpeg')).rejects.toMatchObject({ code: 'storage/unauthorized' })
  })
})

describe('private folders', () => {
  it.each(['merchantDocs/x/cheque.pdf', 'payouts/x.txt', 'whatsapp_media/x/y.ogg'])('%s is closed to clients', async (path) => {
    await expect(getBytes(ref(owner, path))).rejects.toMatchObject({ code: 'storage/unauthorized' })
    await expect(uploadBytes(ref(owner, path), bytes, { contentType: 'image/jpeg' })).rejects.toMatchObject({ code: 'storage/unauthorized' })
  })
})
