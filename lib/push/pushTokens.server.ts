import 'server-only'
import { createHash } from 'node:crypto'
import { FieldValue, type DocumentReference, type Firestore } from 'firebase-admin/firestore'
import { PUSH_TOKEN_OWNERS, pushTokenPath, type PushRegistration } from './pushTokens'

// The only writer of users/{uid}/pushTokens and pushTokenOwners. A token has one owner at a time, and a device has one
// token at a time: registering moves both here, in one transaction.

/** More devices than any member has; the oldest beyond it are dropped. */
export const MAX_TOKENS_PER_MEMBER = 20

export function pushTokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

const tokenRef = (db: Firestore, uid: string, hash: string) => db.collection('users').doc(uid).collection('pushTokens').doc(hash)
const ownerRef = (db: Firestore, hash: string) => db.collection(PUSH_TOKEN_OWNERS).doc(hash)

const millis = (value: unknown) => (value && typeof (value as { toMillis?: unknown }).toMillis === 'function' ? (value as { toMillis: () => number }).toMillis() : 0)

export async function registerPushToken(db: Firestore, uid: string, registration: PushRegistration): Promise<void> {
  const hash = pushTokenHash(registration.token)
  await db.runTransaction(async (tx) => {
    // Every read before the first write, as Firestore transactions require.
    const [owner, mine, onDevice] = await Promise.all([
      tx.get(ownerRef(db, hash)),
      tx.get(db.collection('users').doc(uid).collection('pushTokens')),
      tx.get(db.collection(PUSH_TOKEN_OWNERS).where('deviceId', '==', registration.deviceId)),
    ])
    const stale = new Map<string, DocumentReference>()
    const drop = (ref: DocumentReference) => stale.set(ref.path, ref)

    const previous = owner.get('uid')
    if (typeof previous === 'string' && previous !== uid) drop(tokenRef(db, previous, hash))
    // This device's earlier tokens: a rotated one of ours, or one left behind by whoever used the device before.
    for (const doc of onDevice.docs) {
      if (doc.id === hash) continue
      drop(doc.ref)
      const holder = doc.get('uid')
      if (typeof holder === 'string') drop(tokenRef(db, holder, doc.id))
    }
    const others = mine.docs.filter((doc) => doc.id !== hash && !stale.has(pushTokenPath(uid, doc.id)))
    others.sort((a, b) => millis(b.get('updatedAt')) - millis(a.get('updatedAt')))
    for (const doc of others.slice(MAX_TOKENS_PER_MEMBER - 1)) {
      drop(doc.ref)
      drop(ownerRef(db, doc.id))
    }

    for (const ref of stale.values()) tx.delete(ref)
    const existing = mine.docs.find((doc) => doc.id === hash)
    const now = FieldValue.serverTimestamp()
    tx.set(tokenRef(db, uid, hash), { ...registration, createdAt: existing?.get('createdAt') ?? now, updatedAt: now })
    tx.set(ownerRef(db, hash), { uid, deviceId: registration.deviceId, updatedAt: now })
  })
}

/** This member turning push off on one device, or signing out of it. Never touches another member's token. */
export async function unregisterPushDevice(db: Firestore, uid: string, deviceId: string): Promise<void> {
  await db.runTransaction(async (tx) => {
    const [mine, owners] = await Promise.all([
      tx.get(db.collection('users').doc(uid).collection('pushTokens').where('deviceId', '==', deviceId)),
      tx.get(db.collection(PUSH_TOKEN_OWNERS).where('deviceId', '==', deviceId)),
    ])
    for (const doc of mine.docs) tx.delete(doc.ref)
    for (const doc of owners.docs) if (doc.get('uid') === uid) tx.delete(doc.ref)
  })
}

/** A token the push service says is dead. The owner document goes only if it still names this member. */
export async function removeDeadToken(db: Firestore, uid: string, hash: string): Promise<void> {
  await db.runTransaction(async (tx) => {
    const owner = await tx.get(ownerRef(db, hash))
    tx.delete(tokenRef(db, uid, hash))
    if (owner.get('uid') === uid) tx.delete(ownerRef(db, hash))
  })
}

/** Every device of a member: sign out everywhere, a suspension or ban, account deletion. */
export async function removeAllPushTokens(db: Firestore, uid: string): Promise<void> {
  const [tokens, owners] = await Promise.all([
    db.collection('users').doc(uid).collection('pushTokens').get(),
    db.collection(PUSH_TOKEN_OWNERS).where('uid', '==', uid).get(),
  ])
  const refs = [...tokens.docs, ...owners.docs].map((doc) => doc.ref)
  for (let i = 0; i < refs.length; i += 500) {
    const batch = db.batch()
    for (const ref of refs.slice(i, i + 500)) batch.delete(ref)
    await batch.commit()
  }
}

/** For callers whose own job must not fail over this: dispatch also refuses tokens older than a revocation. */
export async function removeAllPushTokensSafely(db: Firestore, uid: string): Promise<void> {
  try {
    await removeAllPushTokens(db, uid)
  } catch (error) {
    console.error('Push token cleanup failed', error instanceof Error ? error.message : 'unknown error')
  }
}
