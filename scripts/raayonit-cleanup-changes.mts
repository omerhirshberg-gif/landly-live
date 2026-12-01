// One-off cleanup of the Raayonit review queue (businessChanges) and the Avazi branch duplicate. PREVIEW BY DEFAULT: nothing is written without --apply.
//   1. Settles pending changes nobody can decide any more (lib/inventory/raayonitStaleChanges.ts): removals of a card that is gone or archived, new
//      businesses that have a card now, and older duplicates of the same business (Torta Loca, ADAM HOTELS, אווזי תל אביב).
//   2. Gives every change still pending its businessChangesOpen lock, so the nightly sync never records the same business a second time.
//   3. Removes the Tel Aviv branch (אצ"ל 54) from the Avazi Haifa card when the dedicated Avazi Tel Aviv card holds it, and locks it out of the Haifa card
//      so the drift check never adds it back. Every other branch address that sits on two live cards is listed, not changed.
//   4. Retires a network card whose every business has its own card (ADAM HOTELS, network 259: raayonitRedundantNetwork.ts). Never deleted.
//   5. Moves routine updates still pending (phones, kosher, branches added, redemption method) into the "applied automatically" log.
// --only <reason> writes step 1 for that settle reason alone; 2-5 are listed, never written (e.g. --only network_member: a network's own "{Network} - {City}" listing
// recorded as a new business beside the network, SORA SPA 263 on Dec 1 2026).
// landly-dev runs freely; landly-be752 (PROD) writes only with --apply --confirm-prod, after the DEV run was checked.
// Build: npx --yes esbuild@0.28.2 scripts/raayonit-cleanup-changes.mts --bundle --platform=node --format=esm --packages=external --alias:@=. --alias:server-only=./scripts/lib/emptyModule.mjs --alias:next/server=./scripts/lib/nextServerStub.mjs --outfile=<scratchpad>/cleanup.mjs
// DEV:   node --env-file=.env.local <scratchpad>/cleanup.mjs --project landly-dev [--apply]
// PROD:  node <scratchpad>/cleanup.mjs --project landly-be752 [--apply --confirm-prod]    (Application Default Credentials)
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore'
import { flagValue, initAdminForScript } from './lib/adminInit.mjs'
import { readExisting } from '../lib/inventory/raayonitDailySync'
import { applyStaleSettle, planStaleSettle, readPendingChanges, STALE_REASONS, type StaleReason } from '../lib/inventory/raayonitStaleChanges'
import { isLockedKind, openLockId } from '../lib/inventory/raayonitChangeIdentity'
import { branchKey } from '../lib/inventory/raayonitBranchDrift'
import { branchLockId } from '../lib/inventory/raayonitChangeHash'
import { branchCounters, removeBranches } from '../lib/inventory/raayonitSafeApply'
import { isArchivedCard } from '../lib/inventory/raayonitLiveDiff'
import { BUSINESS_CHANGES_OPEN_COLLECTION } from '../lib/inventory/ledger/types'
import { AUTO_APPLIED_BY, AUTO_APPLIED_KINDS } from '../lib/inventory/ledger/businessChanges'
import { redundantNetworkCards, redundantRetireFields } from '../lib/inventory/raayonitRedundantNetwork'

const args = process.argv.slice(2)
const { projectId } = initAdminForScript(args)
const apply = args.includes('--apply')
const only = flagValue(args, '--only') as StaleReason | undefined
if (only !== undefined && !STALE_REASONS.includes(only)) { console.error(`--only takes one of: ${STALE_REASONS.join(', ')}`); process.exit(1) }
if (projectId !== 'landly-dev' && projectId !== 'landly-be752') { console.error(`Refusing to run against ${projectId}.`); process.exit(1) }
if (apply && projectId === 'landly-be752' && !args.includes('--confirm-prod')) { console.error('PROD writes need --apply --confirm-prod (run and check landly-dev first).'); process.exit(1) }
const db = getFirestore()
console.log(`project ${projectId}, mode ${apply ? 'APPLY' : 'preview (no writes)'}${only ? `, only ${only} (steps 2-5 listed, never written)` : ''}`)

// 1. Stale pending changes.
const cards = await readExisting(db)
const pending = await readPendingChanges(db)
const settle = planStaleSettle(pending, cards).filter((s) => !only || s.reason === only)
console.log(`\n1. pending changes: ${pending.length}; to settle: ${settle.length}`)
for (const s of settle) console.log(`   ${s.id}  ${s.kind}  ${s.nameHe}  -> ${s.reason}`)

// 2. Open locks for what stays pending.
const settled = new Set(settle.map((s) => s.id))
const remaining = pending.filter((r) => !settled.has(r.id) && isLockedKind(String(r.data.kind)))
const locks: { id: string; changeId: string; kind: string; key: string }[] = []
for (const r of remaining) {
  const id = openLockId(String(r.data.kind), String(r.data.key))
  const lock = await db.collection(BUSINESS_CHANGES_OPEN_COLLECTION).doc(id).get()
  if (lock.data()?.changeId !== r.id) locks.push({ id, changeId: r.id, kind: String(r.data.kind), key: String(r.data.key) })
}
console.log(`\n2. pending changes left: ${remaining.length}; open locks to write: ${locks.length}`)
for (const l of locks) console.log(`   ${BUSINESS_CHANGES_OPEN_COLLECTION}/${l.id} -> ${l.changeId}`)

// 3. Branch addresses on two live cards; the Avazi one is fixed.
const live = cards.filter((c) => /^raayonit:[^:]+$/.test(c.sourceKey) && c.sourceKey !== 'raayonit:general' && !isArchivedCard(c) && c.published)
const owners = new Map<string, string[]>()
for (const c of live) for (const b of c.branches ?? []) { const k = branchKey({ address: b.address, name: b.name }); if (k) owners.set(k, [...(owners.get(k) ?? []), c.id]) }
const shared = [...owners].filter(([k, ids]) => new Set(ids).size > 1 && /\d/.test(k))
const nameOf = (id: string) => cards.find((c) => c.id === id)?.brandName ?? id
console.log(`\n3. street addresses on more than one live card (listed only): ${shared.length}`)
for (const [k, ids] of shared) console.log(`   "${k}": ${[...new Set(ids)].map(nameOf).join(' | ')}`)
const haifa = live.find((c) => c.sourceKey === 'raayonit:l-4475')
const telAviv = live.find((c) => c.sourceKey === 'raayonit:l-2829')
const TA_ADDRESS = 'אצ"ל 54, תל אביב'
const taKey = branchKey({ address: TA_ADDRESS })
const haifaHasTa = !!haifa?.branches?.some((b) => branchKey({ address: b.address, name: b.name }) === taKey)
const telAvivHasTa = !!telAviv?.branches?.some((b) => branchKey({ address: b.address, name: b.name }) === taKey)
const fixAvazi = !!haifa && haifaHasTa && telAvivHasTa
console.log(`   Avazi: Haifa card ${haifa?.id ?? '-'} holds ${TA_ADDRESS}: ${haifaHasTa}; Tel Aviv card ${telAviv?.id ?? '-'} holds it: ${telAvivHasTa} -> ${fixAvazi ? 'remove from Haifa and lock it out' : 'nothing to do'}`)
// A pending "branches removed" row for exactly that branch asks for the same thing: it is approved with the fix, so it does not wait in review.
const haifaRows = fixAvazi ? pending.filter((r) => r.data.kind === 'branches_removed' && String(r.data.key).replace(/^raayonit:/, '') === 'l-4475') : []
const haifaRowsDone = haifaRows.filter((r) => { const a = (r.data.payload as { addresses?: unknown } | undefined)?.addresses; return Array.isArray(a) && a.length > 0 && a.every((x) => typeof x === 'string' && branchKey({ address: x }) === taKey) })
for (const r of haifaRowsDone) console.log(`   pending branch removal ${r.id} (${TA_ADDRESS}) -> approved with the fix`)

// 4. Redundant network cards.
const redundant = redundantNetworkCards(cards)
console.log(`\n4. redundant network cards to retire: ${redundant.length}`)
for (const r of redundant) console.log(`   ${r.card.id}  ${r.card.brandName} (${r.card.sourceKey}) -> covered by ${r.coveredBy.map(nameOf).join(' | ')}`)

// 5. Routine updates still pending.
const routine = (await db.collection('businessChanges').where('status', '==', 'pending').get()).docs.filter((d) => d.data().supplierId === 'raayonit' && AUTO_APPLIED_KINDS.includes(d.data().kind))
console.log(`\n5. routine updates still pending -> applied automatically: ${routine.length}`)

if (only) {
  if (!apply) { console.log('\npreview only: run again with --apply to write.'); process.exit(0) }
  const done = await applyStaleSettle(db, settle, Timestamp.now())
  console.log(`\napplied: ${done.length} settled (${only}); nothing else written.`)
  process.exit(0)
}
if (!apply) { console.log('\npreview only: run again with --apply to write.'); process.exit(0) }

const done = await applyStaleSettle(db, settle, Timestamp.now())
for (const l of locks) await db.collection(BUSINESS_CHANGES_OPEN_COLLECTION).doc(l.id).set({ changeId: l.changeId, kind: l.kind, key: l.key, supplierId: 'raayonit', at: Timestamp.now() })
if (fixAvazi && haifa) {
  const ref = db.collection('offers').doc(haifa.id)
  const stored = (await ref.get()).data()!
  const branches = removeBranches(Array.isArray(stored.branches) ? stored.branches : [], [TA_ADDRESS])
  // The stamp makes this the newer card in any later DEV <-> PROD reconcile, so the old two-branch card is never copied back.
  const hashes = haifaRowsDone.map((r) => r.data.contentHash).filter((h): h is string => typeof h === 'string')
  await ref.set({ branches, ...branchCounters(branches), branchLocks: { [branchLockId(taKey)]: 'removed' }, ...(hashes.length ? { reviewedHashes: FieldValue.arrayUnion(...hashes) } : {}), raayonitMirrorAt: Date.now() }, { merge: true })
  for (const r of haifaRowsDone) await db.collection('businessChanges').doc(r.id).update({ status: 'approved', decidedAt: Timestamp.now(), decidedBy: 'cleanup' })
}
for (const r of redundant) await db.collection('offers').doc(r.card.id).set({ ...redundantRetireFields(r.card, r.coveredBy[0]!, Timestamp.now()), restoredAt: FieldValue.delete(), restoredBy: FieldValue.delete(), raayonitMirrorAt: Date.now() }, { merge: true })
for (const d of routine) await d.ref.update({ status: 'approved', decidedAt: Timestamp.now(), decidedBy: AUTO_APPLIED_BY })
console.log(`\napplied: ${done.length} settled, ${locks.length} locks written, Avazi Haifa ${fixAvazi ? 'fixed' : 'unchanged'}, ${redundant.length} network cards retired, ${routine.length} routine updates logged.`)
