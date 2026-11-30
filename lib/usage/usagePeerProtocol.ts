import 'server-only'
// The wire contract of the DEV <-> PROD usage read (GET /api/admin/usage/peer?month=YYYY-MM). It reuses the Raayonit mirror's secret, peer URL and
// Vercel bypass (raayonitMirrorProtocol.ts: mirrorConfig), so nothing new is configured. Pure: no Firestore, no network, and nothing here can send a
// request, so the receiving route imports it without ever being able to call the other side (no fan-out, no loops).
//
// Both bridges share one secret, so a usage signature is domain-separated: what is signed is `usage-peer:v1:GET:{from}:{month}`, which can never
// be a mirror body (those are JSON), and the headers differ, so a captured mirror call cannot be replayed here nor the reverse.
import { MAX_SKEW_MS, signRequest, signatureProblem, type MirrorOrigin, type SignatureProblem } from '@/lib/inventory/raayonitMirrorProtocol'

export const USAGE_PEER_PATH = '/api/admin/usage/peer'
export const USAGE_PEER_HOP_HEADER = 'x-usage-peer-hop'
export const USAGE_PEER_FROM_HEADER = 'x-usage-peer-from'
export const USAGE_PEER_TS_HEADER = 'x-usage-peer-ts'
export const USAGE_PEER_NONCE_HEADER = 'x-usage-peer-nonce'
export const USAGE_PEER_SIG_HEADER = 'x-usage-peer-sig'
/** A usage read is a one-shot GET, so its clock window is tighter than the mirror's. */
export const USAGE_PEER_MAX_SKEW_MS = Math.min(60_000, MAX_SKEW_MS)
/** Replay protection reuses the mirror's nonce collection (TTL on expiresAt, declared in firebase.indexes.json); usage nonces carry this id prefix. */
export const USAGE_NONCE_PREFIX = 'usage-'

export const usagePeerMessage = (from: MirrorOrigin, month: string): string => `usage-peer:v1:GET:${from}:${month}`
export const usageNonceId = (nonce: string): string => `${USAGE_NONCE_PREFIX}${nonce.replace(/[^\w-]/g, '_')}`.slice(0, 100)

export const signUsagePeer = (secret: string, from: MirrorOrigin, month: string, ts: string, nonce: string): string =>
  signRequest(secret, ts, nonce, usagePeerMessage(from, month))

/** Constant-time signature check plus the tight clock window. */
export function usagePeerProblem(secret: string, from: MirrorOrigin, month: string, h: { ts: string | null; nonce: string | null; sig: string | null }, now = Date.now()): SignatureProblem {
  if (h.ts && Number.isFinite(Number(h.ts)) && Math.abs(now - Number(h.ts)) > USAGE_PEER_MAX_SKEW_MS) return 'expired'
  return signatureProblem(secret, h, usagePeerMessage(from, month), now)
}
