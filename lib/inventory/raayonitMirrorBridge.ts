import 'server-only'
// The sending side of the DEV <-> PROD Raayonit mirror. Admin routes call mirrorCards / mirrorChanges / mirrorDeletes / mirrorSyncResult after they changed
// something; the ops go to the peer's POST /api/admin/raayonit/mirror, signed with RAAYONIT_MIRROR_SECRET (raayonitMirrorProtocol.ts). Never required:
// without RAAYONIT_MIRROR_SECRET and RAAYONIT_MIRROR_PEER_URL nothing is sent and the admin works exactly as before. A peer that cannot be reached
// never blocks the admin: the ops wait in raayonit_mirror_outbox and are retried (cron and the "Sync now" button).
import { randomUUID } from 'node:crypto'
import { Timestamp, type Firestore } from 'firebase-admin/firestore'
import { applyMirrorOps, cardUpsertOp, changeRecordOp, readCards, manifestOf } from './raayonitMirrorApply'
import {
  CARD_CONTENT_FIELDS, CARD_STATE_FIELDS, MIRROR_HOP_HEADER, MIRROR_NONCE_HEADER, MIRROR_PATH, MIRROR_SIG_HEADER, MIRROR_TS_HEADER, SNAPSHOT_PATH,
  canonicalKey, encode, mirrorConfig, ownOrigin, pickFields, signRequest,
  type MirrorConfig, type MirrorEnvelope, type MirrorMode, type MirrorOp, type MirrorOrigin,
} from './raayonitMirrorProtocol'
import { BUSINESS_CHANGES_COLLECTION } from './ledger/types'
import { resolveChangeCard } from './raayonitCardLookup'
import type { SyncReport } from './raayonitDailySync'

type Data = Record<string, unknown>
export interface MirrorResult { ok: boolean; skipped?: boolean; queued?: number; error?: string }
export interface BridgeDeps { fetcher?: typeof fetch; now?: () => number; config?: MirrorConfig | null }

export const OUTBOX = 'raayonit_mirror_outbox'
export const STATE = ['raayonit_mirror_state', 'status'] as const
const TIMEOUT_MS = 8000
const MAX_ATTEMPTS = 20
const BATCH = 20
const peerOf = (o: MirrorOrigin): MirrorOrigin => (o === 'prod' ? 'dev' : 'prod')

/** One signed POST to the peer. Resolves with its JSON answer, or `{ ok: false, error }`; never throws. */
export async function deliver(cfg: MirrorConfig, env: MirrorEnvelope, fetcher: typeof fetch = fetch): Promise<{ ok: boolean; status?: number; json?: Data; error?: string }> {
  const body = JSON.stringify(env)
  const ts = String(env.at)
  try {
    const res = await fetcher(`${cfg.peerUrl}${MIRROR_PATH}`, {
      method: 'POST', body, signal: AbortSignal.timeout(TIMEOUT_MS), cache: 'no-store',
      headers: {
        'content-type': 'application/json', [MIRROR_HOP_HEADER]: '1', [MIRROR_TS_HEADER]: ts, [MIRROR_NONCE_HEADER]: env.nonce, [MIRROR_SIG_HEADER]: signRequest(cfg.secret, ts, env.nonce, body),
        // Lets this call through Vercel Deployment Protection on a Preview / DEV deployment.
        ...(cfg.bypass ? { 'x-vercel-protection-bypass': cfg.bypass } : {}),
      },
    })
    const json = (await res.json().catch(() => ({}))) as Data
    return res.ok ? { ok: true, status: res.status, json } : { ok: false, status: res.status, error: String(json.error ?? `HTTP ${res.status}`) }
  } catch (err) {
    return { ok: false, error: (err as Error).message }
  }
}

const envelope = (ops: MirrorOp[], mode: MirrorMode, now: number): MirrorEnvelope => ({ v: 1, from: ownOrigin(), at: now, nonce: randomUUID(), mode, ops })

async function recordStatus(db: Firestore, r: MirrorResult, extra: Data = {}, now = Date.now()) {
  const queued = (await db.collection(OUTBOX).where('dead', '==', false).get()).size
  await db.collection(STATE[0]).doc(STATE[1]).set({ at: Timestamp.fromMillis(now), ok: r.ok, error: r.error ?? null, queued, ...extra }, { merge: true }).catch(() => undefined)
}

/** Sends ops to the peer now; on failure they are queued for a retry. Not configured: a no-op that reports `skipped`. */
export async function sendMirror(db: Firestore, ops: MirrorOp[], mode: MirrorMode = 'live', deps: BridgeDeps = {}): Promise<MirrorResult> {
  const cfg = deps.config === undefined ? mirrorConfig() : deps.config
  if (!cfg || ops.length === 0) return { ok: true, skipped: true }
  const now = (deps.now ?? Date.now)()
  const res = await deliver(cfg, envelope(ops, mode, now), deps.fetcher)
  const delivered = res.ok && Array.isArray((res.json as Data | undefined)?.errors) && ((res.json as Data).errors as unknown[]).length === 0
  if (res.ok && delivered) { await recordStatus(db, { ok: true }, {}, now); return { ok: true } }
  const error = res.ok ? String(((res.json as Data).errors as string[])[0]) : res.error
  // A peer that answered with an error for one op is not retried forever blindly: it is queued like any failure, up to MAX_ATTEMPTS.
  await db.collection(OUTBOX).add({ ops: JSON.stringify(ops), mode, attempts: 1, nextAt: now + 60_000, lastError: error ?? 'failed', dead: false, createdAt: Timestamp.fromMillis(now) })
  await recordStatus(db, { ok: false, error }, {}, now)
  return { ok: false, queued: 1, error }
}

/**
 * `nextAt` of an entry that gave up (MAX_ATTEMPTS reached, or ops that cannot be read): it never matches `nextAt <= now` again, so dead entries can never
 * fill the drain's page and starve the live ones. Kept for the record (the admin's queued count ignores them); no new index is needed.
 */
export const DEAD_NEXT_AT = Number.MAX_SAFE_INTEGER
const DRAIN_PAGE = 25
const DRAIN_PAGES = 4

/** The stored ops of an outbox entry, or null when they cannot be read (never throws). */
function parseOps(raw: unknown): MirrorOp[] | null {
  try {
    const ops = JSON.parse(String(raw)) as unknown
    return Array.isArray(ops) && ops.every((op) => op && typeof op === 'object' && typeof (op as { type?: unknown }).type === 'string') ? (ops as MirrorOp[]) : null
  } catch {
    return null
  }
}

/**
 * Retries what could not be delivered (called by the cron and the "Sync now" button). Each entry is handled on its own: one that throws or cannot be
 * parsed never stops the others. A dead entry left by an older version (dead, but with a past nextAt) is moved out of the way and the page is read again.
 */
export async function drainOutbox(db: Firestore, deps: BridgeDeps = {}): Promise<{ sent: number; failed: number }> {
  const cfg = deps.config === undefined ? mirrorConfig() : deps.config
  if (!cfg) return { sent: 0, failed: 0 }
  const now = (deps.now ?? Date.now)()
  let sent = 0
  let failed = 0
  for (let page = 0; page < DRAIN_PAGES; page++) {
    const due = await db.collection(OUTBOX).where('nextAt', '<=', now).limit(DRAIN_PAGE).get()
    let healed = 0
    for (const doc of due.docs) {
      try {
        const d = doc.data()
        if (d.dead === true) { await doc.ref.update({ nextAt: DEAD_NEXT_AT }); healed++; continue }
        const attempts = Number(d.attempts ?? 0) + 1
        const ops = parseOps(d.ops)
        if (!ops) { await doc.ref.update({ attempts, lastError: 'unreadable ops', nextAt: DEAD_NEXT_AT, dead: true }); failed++; continue }
        const res = await deliver(cfg, envelope(ops, d.mode === 'reconcile' ? 'reconcile' : 'live', now), deps.fetcher)
        if (res.ok) { await doc.ref.delete(); sent++; continue }
        failed++
        const dead = attempts >= MAX_ATTEMPTS
        await doc.ref.update({ attempts, lastError: res.error ?? 'failed', nextAt: dead ? DEAD_NEXT_AT : now + Math.min(2 ** attempts * 60_000, 3_600_000), dead })
      } catch (error) {
        failed++
        console.error('[raayonit-mirror] outbox entry failed', (error as Error)?.message ?? error)
      }
    }
    // Only dead entries moved out of the way can have hidden due ones behind them; anything else retried now waits for its nextAt.
    if (healed === 0 || due.docs.length < DRAIN_PAGE) break
  }
  if (sent + failed > 0) await recordStatus(db, { ok: failed === 0, error: failed ? 'retry pending' : undefined }, {}, now).catch(() => undefined)
  return { sent, failed }
}

export async function mirrorStatus(db: Firestore): Promise<{ configured: boolean; peerHost: string | null; origin: MirrorOrigin; at: string | null; ok: boolean | null; error: string | null; queued: number; reconcile: Data | null }> {
  const cfg = mirrorConfig()
  const d = (await db.collection(STATE[0]).doc(STATE[1]).get()).data()
  const queued = cfg ? (await db.collection(OUTBOX).where('dead', '==', false).get()).size : 0
  return {
    configured: !!cfg, peerHost: cfg ? new URL(cfg.peerUrl).host : null, origin: ownOrigin(),
    at: d?.at instanceof Timestamp ? d.at.toDate().toISOString() : null, ok: typeof d?.ok === 'boolean' ? d.ok : null, error: typeof d?.error === 'string' ? d.error : null, queued,
    reconcile: (d?.reconcile as Data | undefined) ?? null,
  }
}

// --- op builders -------------------------------------------------------------------------------------------------------------------------------------

/** Stamps each card (so the newer decision wins on either side) and sends it: its state, its content, or the whole card. */
export async function mirrorCards(db: Firestore, ids: readonly string[], kind: 'state' | 'content' | 'upsert', deps: BridgeDeps = {}): Promise<MirrorResult> {
  if ((deps.config === undefined ? mirrorConfig() : deps.config) === null || ids.length === 0) return { ok: true, skipped: true }
  const at = (deps.now ?? Date.now)()
  const ops: MirrorOp[] = []
  for (const id of [...new Set(ids)]) {
    const ref = db.collection('offers').doc(id)
    const snap = await ref.get()
    const data = snap.data() as Data | undefined
    if (!data || data.fulfillmentType !== 'raayonit_pool') continue
    const key = canonicalKey(data)
    if (!key) continue
    await ref.update({ raayonitMirrorAt: at })
    if (kind === 'state') ops.push({ type: 'card.state', key, at, set: encode(pickFields(data, CARD_STATE_FIELDS)) as Data, unset: CARD_STATE_FIELDS.filter((f) => f !== 'sourceKey' && data[f] === undefined) })
    else if (kind === 'content') ops.push({ type: 'card.content', key, at, set: encode(pickFields(data, CARD_CONTENT_FIELDS)) as Data })
    else ops.push(cardUpsertOp(key, data, at))
  }
  return sendMirror(db, ops, 'live', deps)
}

/** Tells the peer a card was deleted for good. The keys are read BEFORE the delete (a deleted card has no key left). */
export async function cardKeysOf(db: Firestore, ids: readonly string[]): Promise<string[]> {
  const out: string[] = []
  for (const id of ids) { const d = (await db.collection('offers').doc(id).get()).data(); const key = d ? canonicalKey(d) : null; if (key) out.push(key) }
  return out
}
export async function mirrorDeletes(db: Firestore, keys: readonly string[], deps: BridgeDeps = {}): Promise<MirrorResult> {
  const at = (deps.now ?? Date.now)()
  return sendMirror(db, keys.map((key) => ({ type: 'card.delete' as const, key, at })), 'live', deps)
}

/** One row's decision as a mirror op; a row the sync settled carries its reason, so the peer never reads it as an admin's dismissal. */
export function changeDecisionOp(id: string, d: Data, fallbackAt: number): MirrorOp {
  const status = d.status === 'approved' || d.status === 'dismissed' ? d.status : 'pending'
  return {
    type: 'change.decision', id, kind: String(d.kind), changeKey: String(d.key), contentHash: typeof d.contentHash === 'string' ? d.contentHash : undefined, status,
    ...(typeof d.resolvedReason === 'string' ? { resolvedReason: d.resolvedReason } : {}),
    at: d.decidedAt instanceof Timestamp ? d.decidedAt.toMillis() : fallbackAt,
  }
}

/** The decisions (approved, dismissed, back to pending) of these businessChanges rows. */
export async function mirrorChanges(db: Firestore, ids: readonly string[], deps: BridgeDeps = {}): Promise<MirrorResult> {
  if ((deps.config === undefined ? mirrorConfig() : deps.config) === null || ids.length === 0) return { ok: true, skipped: true }
  const ops: MirrorOp[] = []
  for (const id of [...new Set(ids)]) {
    const d = (await db.collection(BUSINESS_CHANGES_COLLECTION).doc(id).get()).data()
    if (!d || d.supplierId !== 'raayonit') continue
    ops.push(changeDecisionOp(id, d, (deps.now ?? Date.now)()))
  }
  return sendMirror(db, ops, 'live', deps)
}

/** What a manual sync changed: that day's recorded changes, the cards they touch (and any revived card), the directory snapshot and the run's log. */
export async function mirrorSyncResult(db: Firestore, report: Pick<SyncReport, 'date' | 'status' | 'dry'> & Partial<SyncReport>, deps: BridgeDeps = {}): Promise<MirrorResult> {
  if ((deps.config === undefined ? mirrorConfig() : deps.config) === null || report.dry || report.status !== 'ok') return { ok: true, skipped: true }
  const at = (deps.now ?? Date.now)()
  const ops: MirrorOp[] = []
  const changes = (await db.collection(BUSINESS_CHANGES_COLLECTION).where('day', '==', report.date).get()).docs.filter((d) => d.data().supplierId === 'raayonit')
  const cardIds = new Set<string>()
  for (const c of changes) {
    ops.push(await changeRecordOp(db, c.id, c.data() as Data))
    const p = (c.data().payload ?? {}) as Data
    for (const k of ['offerId', 'reuseOfferId']) if (typeof p[k] === 'string') cardIds.add(p[k] as string)
  }
  for (const r of report.reactivated ?? []) for (const s of (await db.collection('offers').where('sourceKey', '==', `raayonit:${r.key}`).get()).docs) cardIds.add(s.id)
  // A redundant network card the run retired travels too, so the other environment drops the duplicate the same way.
  for (const r of report.redundant ?? []) if (r.retired && r.id) cardIds.add(r.id)
  for (const id of cardIds) {
    const ref = db.collection('offers').doc(id)
    const data = (await ref.get()).data() as Data | undefined
    const key = data ? canonicalKey(data) : null
    if (data && key) { await ref.update({ raayonitMirrorAt: at }); ops.push(cardUpsertOp(key, data, at)) }
  }
  const snap = (await db.collection(SNAPSHOT_PATH[0]).doc(SNAPSHOT_PATH[1]).get()).data()
  if (snap?.entries) ops.push({ type: 'sync.snapshot', at, entries: snap.entries as Data })
  // Rows this run settled (recorded on earlier days) carry their new state across too.
  const sameDay = new Set(changes.map((c) => c.id))
  for (const s of report.settled ?? []) {
    if (sameDay.has(s.id)) continue
    const d = (await db.collection(BUSINESS_CHANGES_COLLECTION).doc(s.id).get()).data()
    if (d && d.supplierId === 'raayonit') ops.push(changeDecisionOp(s.id, d, at))
  }
  const logId = report.logId ?? report.date
  const log = (await db.collection('raayonit_sync_logs').doc(logId).get()).data()
  if (log) ops.push({ type: 'sync.log', date: logId, at, data: encode(log) as Data })
  const results: MirrorResult[] = []
  for (let i = 0; i < ops.length; i += BATCH) results.push(await sendMirror(db, ops.slice(i, i + BATCH), 'live', deps))
  return results.find((r) => !r.ok) ?? { ok: true, skipped: results.every((r) => r.skipped) }
}

// --- full reconcile ----------------------------------------------------------------------------------------------------------------------------------

export interface ReconcileSummary { pushed: number; pulled: number; changesPushed: number; changesPulled: number; errors: string[] }

/**
 * "Sync full catalog with peer now": compares every Raayonit card by key and hash, pushes the cards this side wins, pulls the ones the peer wins
 * (newest stamp wins; PROD wins ties and unstamped cards), then exchanges the businessChanges rows. Idempotent.
 */
export async function reconcileWithPeer(db: Firestore, deps: BridgeDeps = {}): Promise<{ ok: boolean; error?: string; summary?: ReconcileSummary }> {
  const cfg = deps.config === undefined ? mirrorConfig() : deps.config
  if (!cfg) return { ok: false, error: 'not configured' }
  const now = (deps.now ?? Date.now)()
  const summary: ReconcileSummary = { pushed: 0, pulled: 0, changesPushed: 0, changesPulled: 0, errors: [] }
  const peer = peerOf(ownOrigin())
  const call = (ops: MirrorOp[]) => deliver(cfg, envelope(ops, 'reconcile', (deps.now ?? Date.now)()), deps.fetcher)
  const fail = async (error: string) => { await recordStatus(db, { ok: false, error }, {}, now); return { ok: false, error } }

  const cards = await readCards(db)
  const first = await call([{ type: 'manifest', cards: manifestOf(cards) }])
  if (!first.ok) return fail(first.error ?? 'peer unreachable')
  const want = ((first.json?.reply as Data | undefined)?.want as string[] | undefined) ?? []
  const offer = ((first.json?.reply as Data | undefined)?.offer as string[] | undefined) ?? []
  const byKey = new Map(cards.map((c) => [c.key, c]))
  const push = want.flatMap((k) => (byKey.has(k) ? [cardUpsertOp(k, byKey.get(k)!.data)] : []))
  for (let i = 0; i < push.length; i += BATCH) {
    const r = await call(push.slice(i, i + BATCH))
    if (!r.ok) return fail(r.error ?? 'peer unreachable')
    summary.pushed += push.slice(i, i + BATCH).length
    summary.errors.push(...(((r.json?.errors as string[] | undefined) ?? [])))
  }
  for (let i = 0; i < offer.length; i += BATCH) {
    const r = await call([{ type: 'pull', keys: offer.slice(i, i + BATCH) }])
    if (!r.ok) return fail(r.error ?? 'peer unreachable')
    const ops = ((r.json?.reply as Data | undefined)?.ops as MirrorOp[] | undefined) ?? []
    const applied = await applyMirrorOps(db, { from: peer, mode: 'reconcile', ops })
    summary.pulled += applied.applied
    summary.errors.push(...applied.errors)
  }
  // The businessChanges rows, both ways.
  const mine = (await db.collection(BUSINESS_CHANGES_COLLECTION).orderBy('detectedAt', 'desc').limit(300).get()).docs.filter((d) => d.data().supplierId === 'raayonit')
  const records: MirrorOp[] = []
  for (const d of mine) records.push(await changeRecordOp(db, d.id, d.data() as Data))
  for (let i = 0; i < records.length; i += BATCH) {
    const r = await call(records.slice(i, i + BATCH))
    if (!r.ok) return fail(r.error ?? 'peer unreachable')
    summary.changesPushed += records.slice(i, i + BATCH).length
  }
  const pulled = await call([{ type: 'pullChanges' }])
  if (!pulled.ok) return fail(pulled.error ?? 'peer unreachable')
  const theirs = ((pulled.json?.reply as Data | undefined)?.ops as MirrorOp[] | undefined) ?? []
  const appliedChanges = await applyMirrorOps(db, { from: peer, mode: 'reconcile', ops: theirs })
  summary.changesPulled = appliedChanges.applied
  summary.errors.push(...appliedChanges.errors)
  await recordStatus(db, { ok: summary.errors.length === 0, error: summary.errors[0] }, { reconcile: { ...summary, at: Timestamp.fromMillis(now) } }, now)
  return { ok: summary.errors.length === 0, error: summary.errors[0], summary }
}

/**
 * The cards of THIS project a set of businessChanges rows is about (a new business: the card its brand key became). Resolved like an approval
 * (raayonitCardLookup.ts): an offerId / reuseOfferId only when that Raayonit card exists here, else the canonical sourceKey, else a unique brand name.
 * An id recorded on the other environment therefore never hides the local card, and no id of a missing card is ever returned.
 */
export async function cardIdsForChanges(db: Firestore, changeIds: readonly string[]): Promise<string[]> {
  const out = new Set<string>()
  for (const id of new Set(changeIds)) {
    const d = (await db.collection(BUSINESS_CHANGES_COLLECTION).doc(id).get()).data()
    if (!d || d.supplierId !== 'raayonit') continue
    const card = await resolveChangeCard(db, d as Data)
    if (card) out.add(card.id)
  }
  return [...out]
}

/**
 * After an admin decided businessChanges rows: the rows and their cards (`content`, or the whole card for an approval: `upsert`) go to the peer.
 * Never throws, so a decision already saved is never reported as failed: whatever goes wrong is `{ ok: false, error }`. Nothing decided: undefined.
 */
export async function mirrorDecided(db: Firestore, ids: readonly string[], kind: 'content' | 'upsert', deps: BridgeDeps = {}): Promise<MirrorResult | undefined> {
  if (ids.length === 0) return undefined
  try {
    const changes = await mirrorChanges(db, ids, deps)
    const cards = await mirrorCards(db, await cardIdsForChanges(db, ids), kind, deps)
    if (!changes.ok) return changes
    if (!cards.ok) return cards
    return changes.skipped && cards.skipped ? { ok: true, skipped: true } : { ok: true }
  } catch (error) {
    console.error('[raayonit-mirror] decision mirror failed', (error as Error)?.message ?? error)
    return { ok: false, error: 'The other environment was not updated.' }
  }
}

/** The `mirror` field of an admin response: present only when something was actually sent (or queued), so an unconfigured bridge changes nothing. */
export const mirrorInfo = (r: MirrorResult | undefined): { mirror?: MirrorResult } => (r && !r.skipped ? { mirror: r } : {})
