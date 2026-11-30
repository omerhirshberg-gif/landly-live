import 'server-only'
// The single-use nonce both DEV <-> PROD bridges claim before acting (POST /api/admin/raayonit/mirror, GET /api/admin/usage/peer). A nonce is a document in
// raayonit_mirror_nonces, removed by the TTL on expiresAt (firebase.indexes.json). `create()` fails with ALREADY_EXISTS only when the nonce was used: that
// is a replay (409). Any other failure (Firestore down, quota, permissions) is a storage problem the caller may retry (503), never reported as a replay.
import { Timestamp, type Firestore } from 'firebase-admin/firestore'
import { MAX_SKEW_MS } from './raayonitMirrorProtocol'

export const NONCE_COLLECTION = 'raayonit_mirror_nonces'
export type NonceClaim = 'ok' | 'replay' | 'unavailable'

/** gRPC status 6 (ALREADY_EXISTS), as the Admin SDK reports it, or its string forms. */
export function isAlreadyExists(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code
  return code === 6 || code === 'already-exists' || code === 'ALREADY_EXISTS'
}

/** Claims a nonce id once. Never throws. */
export async function claimNonce(db: Firestore, id: string, now = Date.now()): Promise<NonceClaim> {
  try {
    await db.collection(NONCE_COLLECTION).doc(id).create({ at: Timestamp.fromMillis(now), expiresAt: Timestamp.fromMillis(now + 2 * MAX_SKEW_MS) })
    return 'ok'
  } catch (error) {
    if (isAlreadyExists(error)) return 'replay'
    console.error('[mirror-nonce] claim failed', (error as Error)?.message ?? error)
    return 'unavailable'
  }
}
