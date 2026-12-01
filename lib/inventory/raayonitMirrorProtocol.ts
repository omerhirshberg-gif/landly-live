import 'server-only'
// The wire contract of the DEV <-> PROD Raayonit mirror (POST /api/admin/raayonit/mirror). Pure apart from Timestamp encoding: no Firestore, no
// network, and nothing here can send a request, so the receiving side (raayonitMirrorApply.ts) imports it without ever being able to bounce a call back.
//
// Everything is addressed by the card's canonical `sourceKey` (`raayonit:{key}`; for an archived card its `archivedSourceKey`), never by a Firestore id,
// because the two projects hold different ids for the same business. Only allowlisted fields cross; a card's pool, stock counters, expiry and bestseller flag
// stay each project's own, and no collection other than the Raayonit ones is ever written.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { Timestamp } from 'firebase-admin/firestore'
import { OFFER_CONTENT_FIELDS, OFFER_STATE_FIELDS, comparable } from './raayonitMirror'
import { textHash } from './raayonitChangeHash'
import { currentFirebaseDeployTarget } from '@/lib/firebase/envGuard'

export const MIRROR_HOP_HEADER = 'x-raayonit-mirror-hop'
export const MIRROR_TS_HEADER = 'x-raayonit-mirror-ts'
export const MIRROR_NONCE_HEADER = 'x-raayonit-mirror-nonce'
export const MIRROR_SIG_HEADER = 'x-raayonit-mirror-sig'
export const MIRROR_PATH = '/api/admin/raayonit/mirror'
export const MAX_SKEW_MS = 5 * 60 * 1000
export const MAX_BODY_BYTES = 4 * 1024 * 1024

/** The only collections a mirrored write may touch (raayonit_mirror_* are the bridge's own bookkeeping). */
export const MIRROR_WRITE_COLLECTIONS = ['offers', 'businessChanges', 'businessChangesOpen', 'raayonit_sync_logs', 'system_config', 'raayonit_mirror_nonces', 'raayonit_mirror_outbox', 'raayonit_mirror_state'] as const
/** Collections and fields a mirror never writes. */
export const MIRROR_NEVER = ['inventoryVouchers', 'couponPools', 'couponCodes', 'orders', 'vouchers', 'members', 'users', 'payments', 'ledger', 'raayonitDisplay'] as const
export const SNAPSHOT_PATH = ['system_config', 'raayonit_directory_snapshot'] as const

export type MirrorOrigin = 'dev' | 'prod'
export const ownOrigin = (): MirrorOrigin => (currentFirebaseDeployTarget() === 'production' ? 'prod' : 'dev')

/** Fields a card carries across, split by what the admin changed. `variants` and `createdAt` only travel in a full upsert. */
export const CARD_CONTENT_FIELDS: readonly string[] = [...OFFER_CONTENT_FIELDS.filter((f) => f !== 'sourceKey'), 'branchLocks', 'reviewedHashes']
export const CARD_STATE_FIELDS: readonly string[] = [...OFFER_STATE_FIELDS, 'sourceKey']
export const CARD_UPSERT_FIELDS: readonly string[] = [...new Set([...CARD_CONTENT_FIELDS, ...CARD_STATE_FIELDS, 'variants', 'createdAt'])]

type Data = Record<string, unknown>
export interface MirrorCardOp { key: string; at: number }
export type MirrorOp =
  | ({ type: 'card.state'; set: Data; unset: string[] } & MirrorCardOp)
  | ({ type: 'card.content'; set: Data } & MirrorCardOp)
  | ({ type: 'card.upsert'; data: Data } & MirrorCardOp)
  | ({ type: 'card.delete' } & MirrorCardOp)
  | { type: 'change.decision'; id: string; kind: string; changeKey: string; contentHash?: string; status: 'approved' | 'dismissed' | 'pending'; at: number; /** Settled without an admin (raayonitStaleChanges.ts). */ resolvedReason?: string }
  | { type: 'change.record'; id: string; at: number; data: Data; offerKey?: string | null }
  | { type: 'sync.log'; date: string; at: number; data: Data }
  | { type: 'sync.snapshot'; at: number; entries: Data }
  | { type: 'manifest'; cards: { key: string; hash: string; at: number }[] }
  | { type: 'pull'; keys: string[] }
  | { type: 'pullChanges' }

/** `live`: a fresh admin decision, the newer stamp wins. `reconcile`: the full catalog comparison, PROD wins ties and unstamped cards. */
export type MirrorMode = 'live' | 'reconcile'
export interface MirrorEnvelope { v: 1; from: MirrorOrigin; at: number; nonce: string; mode: MirrorMode; ops: MirrorOp[] }

/** Timestamps become `{__ts: ms}` on the wire and back again; nothing else needs a codec. */
export function encode(v: unknown): unknown {
  if (v instanceof Timestamp) return { __ts: v.toMillis() }
  if (Array.isArray(v)) return v.map(encode)
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v as Data).filter(([, x]) => x !== undefined).map(([k, x]) => [k, encode(x)]))
  return v
}
export function decode(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(decode)
  if (v && typeof v === 'object') {
    const o = v as Data
    if (typeof o.__ts === 'number' && Object.keys(o).length === 1) return Timestamp.fromMillis(o.__ts)
    return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, decode(x)]))
  }
  return v
}

export function pickFields(data: Data, fields: readonly string[]): Data {
  return Object.fromEntries(fields.filter((f) => data[f] !== undefined).map((f) => [f, data[f]]))
}

/** The card's identity across projects, or null when it has none (a superseded duplicate). */
export function canonicalKey(card: Data): string | null {
  const own = typeof card.sourceKey === 'string' ? card.sourceKey : ''
  const archived = typeof card.archivedSourceKey === 'string' ? card.archivedSourceKey : ''
  const key = own && !own.startsWith('retired:') ? own : archived
  return /^raayonit:[^:]+$/.test(key) ? key : null
}

/** A card's stamp (when an admin last changed it), in ms; 0 when it was never stamped. */
export const stampOf = (card: Data): number => (typeof card.raayonitMirrorAt === 'number' ? card.raayonitMirrorAt : 0)

/** Hash of what a card shows and how it is published, for the reconcile manifest. */
export const cardHash = (card: Data): string => textHash(comparable(pickFields(card, [...CARD_CONTENT_FIELDS, ...CARD_STATE_FIELDS.filter((f) => f !== 'sourceKey'), 'sourceKey'].filter((f) => f !== 'translations' && f !== 'businessTranslations'))).replace(/"retired:[^"]*"/g, '"retired"'))

/**
 * Does the sender's version win? Live: the newer stamp wins (no stamp on the target: it wins). Reconcile: newer stamp wins, and PROD wins a tie
 * and a target that was never stamped.
 */
export function senderWins(from: MirrorOrigin, mode: MirrorMode, senderAt: number, targetAt: number): boolean {
  if (mode === 'live') return senderAt >= targetAt
  if (senderAt !== targetAt) return senderAt > targetAt
  return from === 'prod'
}

// --- signing -----------------------------------------------------------------------------------------------------------------------------------------

const sha = (s: string) => createHash('sha256').update(s).digest('hex')
export const signRequest = (secret: string, ts: string, nonce: string, body: string): string => createHmac('sha256', secret).update(`${ts}.${nonce}.${sha(body)}`).digest('hex')

export type SignatureProblem = 'missing' | 'expired' | 'bad-signature' | null
/** Constant-time check of a request's signature and age. */
export function signatureProblem(secret: string, h: { ts: string | null; nonce: string | null; sig: string | null }, body: string, now = Date.now()): SignatureProblem {
  if (!h.ts || !h.nonce || !h.sig) return 'missing'
  const ts = Number(h.ts)
  if (!Number.isFinite(ts) || Math.abs(now - ts) > MAX_SKEW_MS) return 'expired'
  const want = Buffer.from(signRequest(secret, h.ts, h.nonce, body))
  const got = Buffer.from(h.sig)
  return got.length === want.length && timingSafeEqual(got, want) ? null : 'bad-signature'
}

export interface MirrorConfig { secret: string; peerUrl: string; bypass: string | null }
/** The bridge's settings, or null when it is not configured (the admin then works on its own, nothing is sent). */
export function mirrorConfig(env: Record<string, string | undefined> = process.env): MirrorConfig | null {
  const secret = env.RAAYONIT_MIRROR_SECRET?.trim()
  const peer = env.RAAYONIT_MIRROR_PEER_URL?.trim().replace(/\/+$/, '')
  if (!secret || secret.length < 16 || !peer || !/^https?:\/\//.test(peer)) return null
  return { secret, peerUrl: peer, bypass: env.VERCEL_AUTOMATION_BYPASS_SECRET?.trim() || null }
}
