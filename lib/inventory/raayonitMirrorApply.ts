import 'server-only'
// Applies a verified mirror envelope to THIS project. The receiving side of the bridge: it never sends anything (it imports no sender and no fetch), so a
// mirrored write cannot start another mirror. It writes only Raayonit cards (fulfillmentType raayonit_pool), Raayonit businessChanges, the sync logs and the
// one directory snapshot, and only the allowlisted fields (raayonitMirrorProtocol.ts): never poolId, stock counters, orders, vouchers, members or the display flag.
import { FieldValue, Timestamp, type DocumentSnapshot, type Firestore } from 'firebase-admin/firestore'
import { hasOrdersOrVouchers } from './raayonitCardActions'
import { findCard } from './raayonitCardLookup'
import { planOffer } from './raayonitMirror'
import { POOL_COLLECTION } from './types'
import { BUSINESS_CHANGES_COLLECTION, BUSINESS_CHANGES_OPEN_COLLECTION } from './ledger/types'
import { isLockedKind, openLockId } from './raayonitChangeIdentity'
import {
  CARD_CONTENT_FIELDS, CARD_STATE_FIELDS, SNAPSHOT_PATH, canonicalKey, cardHash, decode, encode, pickFields, senderWins, stampOf,
  type MirrorEnvelope, type MirrorMode, type MirrorOp, type MirrorOrigin,
} from './raayonitMirrorProtocol'

type Data = Record<string, unknown>
export interface ApplyResult { applied: number; skipped: number; errors: string[]; touched: boolean; reply: Data }

const LOG_COLLECTION = 'raayonit_sync_logs'
// The card lookup by canonical key is shared with the change approval (raayonitCardLookup.ts); re-exported for existing callers.
export { findCard }

/** Every card of this project with its canonical key (cards with none are not mirrored). */
export async function readCards(db: Firestore): Promise<{ key: string; id: string; data: Data }[]> {
  const snap = await db.collection('offers').where('fulfillmentType', '==', 'raayonit_pool').get()
  return snap.docs.flatMap((d) => { const key = canonicalKey(d.data()); return key ? [{ key, id: d.id, data: d.data() as Data }] : [] })
}

/** The state fields as the target stores them: a retired key points at the target's own id. */
function localiseState(set: Data, targetId: string): Data {
  const out = { ...set }
  if (typeof out.sourceKey === 'string' && out.sourceKey.startsWith('retired:')) out.sourceKey = `retired:${targetId}`
  return out
}

async function poolByFace(db: Firestore): Promise<Map<number, string>> {
  const snap = await db.collection(POOL_COLLECTION).where('kind', '==', 'shared').get()
  return new Map(snap.docs.filter((d) => d.data().status !== 'archived').map((d) => [Number(d.data().faceValueAgorot), d.id] as const))
}

/** Cards in this project as the sender's manifest line. */
const manifestOf = (cards: { key: string; data: Data }[]) => cards.map((c) => ({ key: c.key, hash: cardHash(c.data), at: stampOf(c.data) }))

export async function applyMirrorOps(db: Firestore, env: Pick<MirrorEnvelope, 'from' | 'mode' | 'ops'>): Promise<ApplyResult> {
  const out: ApplyResult = { applied: 0, skipped: 0, errors: [], touched: false, reply: {} }
  const { from, mode } = env
  let pools: Map<number, string> | null = null
  for (const op of env.ops) {
    try {
      const done = await applyOne(db, op, from, mode, out, async () => (pools ??= await poolByFace(db)))
      if (done === 'applied') { out.applied++; out.touched = true } else out.skipped++
    } catch (err) {
      out.errors.push(`${op.type}: ${(err as Error).message}`)
    }
  }
  return out
}

async function applyOne(db: Firestore, op: MirrorOp, from: MirrorOrigin, mode: MirrorMode, out: ApplyResult, pools: () => Promise<Map<number, string>>): Promise<'applied' | 'skipped'> {
  switch (op.type) {
    case 'card.state':
    case 'card.content': {
      const card = await findCard(db, op.key)
      if (!card) return 'skipped'
      if (!senderWins(from, mode, op.at, stampOf(card.data()!))) return 'skipped'
      const data = decode(op.set) as Data
      const write: Data = op.type === 'card.state' ? localiseState(pickFields(data, CARD_STATE_FIELDS), card.id) : pickFields(data, CARD_CONTENT_FIELDS)
      if (op.type === 'card.state') for (const f of op.unset) if ((CARD_STATE_FIELDS as readonly string[]).includes(f)) write[f] = FieldValue.delete()
      await card.ref.update({ ...write, raayonitMirrorAt: op.at })
      return 'applied'
    }
    case 'card.upsert': {
      const existing = await findCard(db, op.key)
      if (existing && !senderWins(from, mode, op.at, stampOf(existing.data()!))) return 'skipped'
      const source = decode(op.data) as Data
      const ref = existing ? existing.ref : db.collection('offers').doc()
      const plan = planOffer(source, existing ? (existing.data() as Data) : null, { targetId: ref.id, idMap: new Map(), poolByFace: await pools() })
      if ('skip' in plan) { out.errors.push(`${op.key}: ${plan.skip}`); return 'skipped' }
      const extras = pickFields(source, ['branchLocks', 'reviewedHashes'])
      const write: Data = { ...plan.plan.set, ...extras, raayonitMirrorAt: op.at }
      for (const f of plan.plan.unset) write[f] = FieldValue.delete()
      if (existing) await ref.update(write)
      else await ref.set(write)
      return 'applied'
    }
    case 'card.delete': {
      const card = await findCard(db, op.key)
      if (!card) return 'skipped'
      // Only an archived card nobody bought: the record of what was sold is never erased.
      if (card.data()!.published !== false || (await hasOrdersOrVouchers(db, card.id))) return 'skipped'
      if (!senderWins(from, mode, op.at, stampOf(card.data()!))) return 'skipped'
      await card.ref.delete()
      return 'applied'
    }
    case 'change.decision': {
      let doc: DocumentSnapshot | null = await db.collection(BUSINESS_CHANGES_COLLECTION).doc(op.id).get()
      if (!doc.exists) {
        const byKey = await db.collection(BUSINESS_CHANGES_COLLECTION).where('key', '==', op.changeKey).get()
        doc = byKey.docs.find((d) => d.data().supplierId === 'raayonit' && d.data().kind === op.kind && (op.contentHash ? d.data().contentHash === op.contentHash : true)) ?? null
      }
      if (!doc?.exists || doc.data()!.supplierId !== 'raayonit') return 'skipped'
      const d = doc.data()!
      const at = d.decidedAt instanceof Timestamp ? d.decidedAt.toMillis() : 0
      if (d.status === op.status) return 'skipped'
      if (d.status !== 'pending' && !senderWins(from, mode, op.at, at)) return 'skipped'
      await doc.ref.update(op.status === 'pending'
        ? { status: 'pending', decidedAt: null, decidedBy: null, resolvedReason: FieldValue.delete() }
        : { status: op.status, decidedAt: Timestamp.fromMillis(op.at), decidedBy: op.resolvedReason ? 'sync' : `${from}-admin`, ...(op.resolvedReason ? { resolvedReason: op.resolvedReason } : {}) })
      await syncOpenLock(db, doc.id, String(d.kind), String(d.key), op.status)
      return 'applied'
    }
    case 'change.record': {
      const ref = db.collection(BUSINESS_CHANGES_COLLECTION).doc(op.id)
      const have = await ref.get()
      const data = decode(op.data) as Data
      if (data.supplierId !== 'raayonit') return 'skipped'
      if (have.exists) return applyOne(db, { type: 'change.decision', id: op.id, kind: String(data.kind), changeKey: String(data.key), status: data.status as 'approved' | 'dismissed' | 'pending', at: op.at }, from, mode, out, pools)
      const payload = data.payload && typeof data.payload === 'object' ? { ...(data.payload as Data) } : null
      if (payload && op.offerKey) {
        const card = await findCard(db, op.offerKey)
        if (card) for (const k of ['offerId', 'reuseOfferId']) if (typeof payload[k] === 'string') payload[k] = card.id
      }
      await ref.create({ ...data, payload, decidedBy: data.decidedBy ? (data.resolvedReason ? 'sync' : `${from}-admin`) : null })
      await syncOpenLock(db, op.id, String(data.kind), String(data.key), String(data.status))
      return 'applied'
    }
    case 'sync.log': {
      const ref = db.collection(LOG_COLLECTION).doc(op.date)
      if ((await ref.get()).exists) return 'skipped'
      await ref.set({ ...(decode(op.data) as Data), mirroredFrom: from })
      return 'applied'
    }
    case 'sync.snapshot': {
      const ref = db.collection(SNAPSHOT_PATH[0]).doc(SNAPSHOT_PATH[1])
      const have = (await ref.get()).data()?.updatedAt
      if (have instanceof Timestamp && have.toMillis() >= op.at) return 'skipped'
      await ref.set({ entries: op.entries, updatedAt: Timestamp.fromMillis(op.at) })
      return 'applied'
    }
    case 'manifest': {
      // Which cards the sender should push (it wins, or this project lacks them) and which it should pull (this project wins, or the sender lacks them).
      const mine = await readCards(db)
      const theirs = new Map(op.cards.map((c) => [c.key, c]))
      const mineByKey = new Map(mine.map((c) => [c.key, c]))
      const want: string[] = []
      const offer: string[] = []
      for (const c of op.cards) {
        const m = mineByKey.get(c.key)
        if (!m) { want.push(c.key); continue }
        if (cardHash(m.data) === c.hash) continue
        if (senderWins(from, mode, c.at, stampOf(m.data))) want.push(c.key)
        else offer.push(c.key)
      }
      for (const m of mine) if (!theirs.has(m.key)) offer.push(m.key)
      out.reply = { ...out.reply, want, offer }
      return 'skipped'
    }
    case 'pull': {
      const cards = await readCards(db)
      const wanted = new Set(op.keys)
      out.reply = { ...out.reply, ops: cards.filter((c) => wanted.has(c.key)).map((c) => cardUpsertOp(c.key, c.data)) }
      return 'skipped'
    }
    case 'pullChanges': {
      const snap = await db.collection(BUSINESS_CHANGES_COLLECTION).orderBy('detectedAt', 'desc').limit(300).get()
      const docs = snap.docs.filter((d) => d.data().supplierId === 'raayonit')
      const ops: MirrorOp[] = []
      for (const d of docs) ops.push(await changeRecordOp(db, d.id, d.data() as Data))
      out.reply = { ...out.reply, ops }
      return 'skipped'
    }
  }
}

/**
 * Keeps businessChangesOpen in step with a mirrored row: a pending added/removed row takes the lock when it is free (or held by a decided row);
 * a decided one frees the lock it holds. Same shape on DEV and PROD, so both environments refuse the same duplicates.
 */
async function syncOpenLock(db: Firestore, id: string, kind: string, key: string, status: string) {
  if (!isLockedKind(kind) || !key) return
  const ref = db.collection(BUSINESS_CHANGES_OPEN_COLLECTION).doc(openLockId(kind, key))
  const lock = await ref.get()
  const holder = lock.exists ? String(lock.data()?.changeId ?? '') : ''
  if (status !== 'pending') { if (holder === id) await ref.delete(); return }
  if (holder && holder !== id) {
    const held = await db.collection(BUSINESS_CHANGES_COLLECTION).doc(holder).get()
    if (held.exists && held.data()?.status === 'pending') return
  }
  if (holder !== id) await ref.set({ changeId: id, kind, key, supplierId: 'raayonit', at: Timestamp.now() })
}

/** A full card as an upsert op (what a sync result, a reconcile push and a pull carry). */
export function cardUpsertOp(key: string, card: Data, at = stampOf(card)): MirrorOp {
  return { type: 'card.upsert', key, at, data: encode(pickFields(card, [...CARD_CONTENT_FIELDS, ...CARD_STATE_FIELDS, 'variants', 'createdAt'])) as Data }
}

/** A businessChanges document as a record op; the offer it points at travels by key, not id. */
export async function changeRecordOp(db: Firestore, id: string, data: Data): Promise<MirrorOp> {
  const payload = (data.payload && typeof data.payload === 'object' ? data.payload : {}) as Data
  const offerId = typeof payload.offerId === 'string' ? payload.offerId : typeof payload.reuseOfferId === 'string' ? payload.reuseOfferId : ''
  let offerKey: string | null = null
  if (offerId) { const c = await db.collection('offers').doc(offerId).get(); offerKey = c.exists ? canonicalKey(c.data()!) : null }
  const decided = data.decidedAt instanceof Timestamp ? data.decidedAt.toMillis() : data.detectedAt instanceof Timestamp ? data.detectedAt.toMillis() : Date.now()
  return { type: 'change.record', id, at: decided, data: encode(data) as Data, offerKey }
}

export { manifestOf }
