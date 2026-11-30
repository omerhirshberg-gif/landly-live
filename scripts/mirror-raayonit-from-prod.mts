// Brings landly-dev's Raayonit catalogue into line with production (landly-be752): the cards (published / draft / archived, branches, categories,
// translations), the "Changed businesses" log, the nightly sync reports and the directory snapshot. Production is only ever READ.
//   npm run sync:dev                 dry run (the default): reads both projects, prints what would change, writes nothing
//   npm run sync:dev -- --live       writes the difference to landly-dev
// Never copied: users, orders, vouchers, voucher pools and codes, other system_config documents (so not the raayonitDisplay flag), and on a
// card DEV's own poolId, stock counters, expiry and bestseller flag. The rules live in lib/inventory/raayonitMirror.ts.
// Credentials: MIRROR_SOURCE_CREDENTIALS / MIRROR_TARGET_CREDENTIALS (service-account JSON, as the nightly workflow supplies them), else your
// Application Default Credentials (`gcloud auth application-default login`) for both. This script reads no environment file.
import { applicationDefault, cert, initializeApp, type App } from 'firebase-admin/app'
import { FieldValue, getFirestore, type Firestore } from 'firebase-admin/firestore'
import { comparable, mirrorChange, mirrorProblems, planOffer, SOURCE_PROJECT, TARGET_PROJECT, targetIdFor } from '../lib/inventory/raayonitMirror'

const live = process.argv.slice(2).includes('--live')
const problems = mirrorProblems({ source: SOURCE_PROJECT, target: TARGET_PROJECT })
if (problems.length) { console.error(problems.join('\n')); process.exit(1) }

const appFor = (name: string, projectId: string, json: string | undefined): App => initializeApp({ projectId, credential: json ? cert(JSON.parse(json)) : applicationDefault() }, name)
const src: Firestore = getFirestore(appFor('mirror-source', SOURCE_PROJECT, process.env.MIRROR_SOURCE_CREDENTIALS))
const dst: Firestore = getFirestore(appFor('mirror-target', TARGET_PROJECT, process.env.MIRROR_TARGET_CREDENTIALS))
type Data = Record<string, unknown>
const CHUNK = 200
console.log(live ? `LIVE: writing to ${TARGET_PROJECT} (reading ${SOURCE_PROJECT})` : `DRY RUN: reading ${SOURCE_PROJECT} and ${TARGET_PROJECT}, writing nothing (add --live to write)`)

// 1. The cards.
const srcCards = (await src.collection('offers').where('fulfillmentType', '==', 'raayonit_pool').get()).docs
const dstCards = (await dst.collection('offers').where('fulfillmentType', '==', 'raayonit_pool').get()).docs
const dstById = new Map(dstCards.map((d) => [d.id, d.data() as Data]))
const dstBySourceKey = new Map(dstCards.flatMap((d) => (typeof d.data().sourceKey === 'string' && !String(d.data().sourceKey).startsWith('retired:') ? [[String(d.data().sourceKey), d.id] as const] : [])))
const poolByFace = new Map((await dst.collection('couponPools').where('kind', '==', 'shared').get()).docs.map((d) => [Number(d.data().faceValueAgorot), d.id] as const))

const taken = new Set<string>()
const idMap = new Map<string, string>()
// Active cards first, so an archived duplicate never takes the id of the card that is live under the same key.
for (const d of [...srcCards].sort((a, b) => Number(String(a.data().sourceKey ?? '').startsWith('retired:')) - Number(String(b.data().sourceKey ?? '').startsWith('retired:')))) {
  let id = targetIdFor(d.data(), d.id, dstBySourceKey)
  if (taken.has(id)) id = d.id
  taken.add(id)
  idMap.set(d.id, id)
}
const plans: { id: string; create: boolean; set: Data; unset: string[]; changed: string[] }[] = []
const skipped: string[] = []
for (const d of srcCards) {
  const id = idMap.get(d.id)!
  const r = planOffer(d.data(), dstById.get(id) ?? null, { targetId: id, idMap, poolByFace })
  if ('skip' in r) skipped.push(`${String(d.data().brandName ?? d.id)}: ${r.skip}`)
  else if (r.plan.create || r.plan.changed.length > 0) plans.push(r.plan)
}
const mirroredIds = new Set(idMap.values())
const onlyInDev = dstCards.filter((d) => !mirroredIds.has(d.id)).map((d) => String(d.data().brandName ?? d.id))

// 2. The change log, the nightly reports and the directory snapshot.
const dstChanges = new Map((await dst.collection('businessChanges').where('supplierId', '==', 'raayonit').get()).docs.map((d) => [d.id, d.data() as Data]))
const changeWrites = (await src.collection('businessChanges').where('supplierId', '==', 'raayonit').get()).docs
  .map((d) => ({ id: d.id, data: mirrorChange(d.data(), idMap) })).filter((c) => comparable(c.data) !== comparable(dstChanges.get(c.id)))
const dstLogs = new Map((await dst.collection('raayonit_sync_logs').get()).docs.map((d) => [d.id, d.data() as Data]))
const logWrites = (await src.collection('raayonit_sync_logs').get()).docs.map((d) => ({ id: d.id, data: d.data() as Data })).filter((c) => comparable(c.data) !== comparable(dstLogs.get(c.id)))
const SNAP = ['system_config', 'raayonit_directory_snapshot'] as const
const snapSource = (await src.collection(SNAP[0]).doc(SNAP[1]).get()).data()
const snapTarget = (await dst.collection(SNAP[0]).doc(SNAP[1]).get()).data()
const snapWrite = snapSource && comparable(snapSource) !== comparable(snapTarget) ? snapSource : null

console.log(JSON.stringify({
  mode: live ? 'live' : 'dry',
  cards: { production: srcCards.length, dev: dstCards.length, toCreate: plans.filter((p) => p.create).length, toUpdate: plans.filter((p) => !p.create).length, skipped, onlyInDev },
  changes: { toWrite: changeWrites.length }, syncLogs: { toWrite: logWrites.length }, snapshot: { toWrite: snapWrite ? 1 : 0 },
  sample: plans.slice(0, 5).map((p) => ({ id: p.id, create: p.create, fields: p.changed })),
}, null, 1))
if (!live) { console.log('Dry run only: nothing was written.'); process.exit(0) }

// 3. Write the difference to landly-dev only.
const flush = async (writes: ((b: FirebaseFirestore.WriteBatch) => void)[]) => {
  for (let i = 0; i < writes.length; i += CHUNK) { const b = dst.batch(); writes.slice(i, i + CHUNK).forEach((w) => w(b)); await b.commit() }
}
// A new card is created whole; an existing one has the allowlisted fields replaced (not deep-merged) and the ones production dropped removed.
await flush(plans.map((p) => (b) => {
  const ref = dst.collection('offers').doc(p.id)
  if (p.create) b.set(ref, p.set)
  else b.update(ref, { ...p.set, ...Object.fromEntries(p.unset.map((f) => [f, FieldValue.delete()])) })
}))
await flush(changeWrites.map((c) => (b) => b.set(dst.collection('businessChanges').doc(c.id), c.data)))
await flush(logWrites.map((c) => (b) => b.set(dst.collection('raayonit_sync_logs').doc(c.id), c.data)))
if (snapWrite) await dst.collection(SNAP[0]).doc(SNAP[1]).set(snapWrite)
console.log(`Done: ${plans.length} card(s), ${changeWrites.length} change(s), ${logWrites.length} report(s)${snapWrite ? ', snapshot' : ''} written to ${TARGET_PROJECT}.`)
