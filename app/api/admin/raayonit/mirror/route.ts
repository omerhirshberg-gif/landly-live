import { NextResponse } from 'next/server'
import { requireAdminAuth } from '@/lib/admin/adminAuth'
import { revalidateGuestHome } from '@/lib/admin/revalidateHome'
import { getAdminDb } from '@/lib/firebase/admin'
import { claimNonce } from '@/lib/inventory/mirrorNonce.server'
import { applyMirrorOps } from '@/lib/inventory/raayonitMirrorApply'
import { mirrorStatus } from '@/lib/inventory/raayonitMirrorBridge'
import {
  MAX_BODY_BYTES, MIRROR_HOP_HEADER, MIRROR_NONCE_HEADER, MIRROR_SIG_HEADER, MIRROR_TS_HEADER, mirrorConfig, ownOrigin, signatureProblem, type MirrorEnvelope,
} from '@/lib/inventory/raayonitMirrorProtocol'

export const maxDuration = 120

// POST: the server-to-server receiving end of the DEV <-> PROD Raayonit mirror. Not an admin-session route: it is secured by
//   1. the hop header (x-raayonit-mirror-hop: 1): a request without it is refused, and applying a request never sends another one (no outbound code is
//      reachable from the applier), so a mirrored write cannot bounce back;
//   2. an HMAC-SHA256 over timestamp + nonce + body with RAAYONIT_MIRROR_SECRET, compared in constant time, at most 5 minutes old;
//   3. a single-use nonce (a replayed request is refused with 409; a storage failure while claiming it is a retryable 503);
//   4. `from` must be the OTHER environment.
// It only ever writes Raayonit cards, Raayonit businessChanges, the sync logs and the directory snapshot (raayonitMirrorApply.ts). Every answer is JSON
// with Cache-Control: no-store, including a failure while applying (502), so the sender queues the ops for a retry.
// GET: the bridge's status for the admin page (admin session).
const no = (status: number, error: string) => NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } })

export async function POST(request: Request) {
  if (request.headers.get(MIRROR_HOP_HEADER) !== '1') return no(400, 'Missing mirror hop header.')
  const cfg = mirrorConfig()
  if (!cfg) return no(503, 'Mirror is not configured.')
  const length = Number(request.headers.get('content-length') ?? 0)
  if (length > MAX_BODY_BYTES) return no(413, 'Too large.')
  const body = await request.text()
  // Bytes, not UTF-16 characters: Hebrew text is two bytes a character on the wire.
  if (Buffer.byteLength(body, 'utf8') > MAX_BODY_BYTES) return no(413, 'Too large.')
  const problem = signatureProblem(cfg.secret, { ts: request.headers.get(MIRROR_TS_HEADER), nonce: request.headers.get(MIRROR_NONCE_HEADER), sig: request.headers.get(MIRROR_SIG_HEADER) }, body)
  if (problem) return no(401, 'Unauthorized.')

  let env: MirrorEnvelope
  try { env = JSON.parse(body) as MirrorEnvelope } catch { return no(400, 'Bad body.') }
  if (!env || typeof env !== 'object' || env.v !== 1 || !Array.isArray(env.ops) || env.ops.length > 200 || (env.mode !== 'live' && env.mode !== 'reconcile')) return no(400, 'Bad envelope.')
  if (env.from === ownOrigin() || (env.from !== 'dev' && env.from !== 'prod')) return no(400, 'A mirror call must come from the other environment.')
  if (typeof env.nonce !== 'string' || env.nonce !== request.headers.get(MIRROR_NONCE_HEADER) || String(env.at) !== request.headers.get(MIRROR_TS_HEADER)) return no(401, 'Unauthorized.')

  const db = getAdminDb()
  const claim = await claimNonce(db, env.nonce.replace(/[^\w-]/g, '_').slice(0, 100))
  if (claim === 'replay') return no(409, 'Replayed request.')
  if (claim === 'unavailable') return no(503, 'Mirror storage is unavailable right now.')

  try {
    const result = await applyMirrorOps(db, env)
    if (result.touched) revalidateGuestHome()
    return NextResponse.json({ ok: result.errors.length === 0, applied: result.applied, skipped: result.skipped, errors: result.errors, reply: result.reply }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    console.error('[raayonit-mirror] apply failed', (error as Error)?.message ?? error)
    return no(502, 'Could not apply the mirrored changes.')
  }
}

export async function GET(request: Request) {
  const authError = await requireAdminAuth(request)
  if (authError) return authError
  return NextResponse.json(await mirrorStatus(getAdminDb()), { headers: { 'Cache-Control': 'no-store' } })
}
