import { NextResponse } from 'next/server'
import { getAdminDb } from '@/lib/firebase/admin'
import { claimNonce } from '@/lib/inventory/mirrorNonce.server'
import { mirrorConfig, ownOrigin } from '@/lib/inventory/raayonitMirrorProtocol'
import {
  USAGE_PEER_FROM_HEADER, USAGE_PEER_HOP_HEADER, USAGE_PEER_NONCE_HEADER, USAGE_PEER_SIG_HEADER, USAGE_PEER_TS_HEADER, usageNonceId, usagePeerProblem,
} from '@/lib/usage/usagePeerProtocol'
import { ForeignProjectError, loadLocalUsageSource } from '@/lib/usage/usageSources.server'
import { isMonthKey } from '@/lib/usage/usageTypes'

// GET /api/admin/usage/peer?month=YYYY-MM: the server-to-server read end of the DEV <-> PROD usage bridge. Not an admin-session route; it is secured by
//   1. the hop header (x-usage-peer-hop: 1) and `from`, which must be the OTHER environment;
//   2. an HMAC-SHA256 over timestamp + nonce + `usage-peer:v1:GET:{from}:{month}` with RAAYONIT_MIRROR_SECRET (constant time, at most 60 s old);
//   3. a single-use nonce, kept in raayonit_mirror_nonces under a `usage-` id (TTL on expiresAt, declared in firebase.indexes.json).
// It answers with this project's own raw units only (never money, never a credential) and never calls the other side: loadLocalUsageSource has no
// outbound code, so a usage read cannot fan out or loop.
const no = (status: number, error: string) => NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } })

export async function GET(request: Request) {
  if (request.headers.get(USAGE_PEER_HOP_HEADER) !== '1') return no(400, 'Missing usage peer hop header.')
  const cfg = mirrorConfig()
  if (!cfg) return no(503, 'Usage bridge is not configured.')
  const month = new URL(request.url).searchParams.get('month')
  if (!isMonthKey(month)) return no(400, 'Invalid month.')
  const from = request.headers.get(USAGE_PEER_FROM_HEADER)
  if (from !== 'dev' && from !== 'prod') return no(400, 'Bad origin.')
  const ts = request.headers.get(USAGE_PEER_TS_HEADER)
  const nonce = request.headers.get(USAGE_PEER_NONCE_HEADER)
  if (usagePeerProblem(cfg.secret, from, month, { ts, nonce, sig: request.headers.get(USAGE_PEER_SIG_HEADER) })) return no(401, 'Unauthorized.')
  if (from === ownOrigin()) return no(400, 'A usage call must come from the other environment.')

  // 409 only for a nonce that was really used before; a storage failure is a retryable 503.
  const claim = await claimNonce(getAdminDb(), usageNonceId(nonce!))
  if (claim === 'replay') return no(409, 'Replayed request.')
  if (claim === 'unavailable') return no(503, 'Usage bridge storage is unavailable right now.')

  try {
    return NextResponse.json(await loadLocalUsageSource(month), { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    if (error instanceof ForeignProjectError) return no(409, 'These counters belong to another project.')
    console.error('[usage-peer] read failed', error)
    return no(502, 'Usage data is unavailable right now.')
  }
}
