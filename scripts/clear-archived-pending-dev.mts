// Dev-only, one-off: clears a stale `raayonitSyncPending` flag on every Raayonit card that is already archived or retired in landly-dev, so no card
// shows under both "Added (pending)" and "Removed (archive)". Refuses any project but landly-dev (never landly-be752). `--dry` only lists them.
// Run: npx esbuild scripts/clear-archived-pending-dev.mts --bundle --platform=node --format=esm --packages=external --alias:@=. --alias:server-only=./scripts/lib/emptyModule.mjs --outfile=<scratchpad>/clear.mjs && node --env-file=.env.local <scratchpad>/clear.mjs [--dry]
import { FieldValue, getFirestore } from 'firebase-admin/firestore'
import { initAdminForScript } from './lib/adminInit.mjs'
import { isArchivedCard } from '../lib/inventory/raayonitLiveDiff'

const { projectId } = initAdminForScript(['--project', 'landly-dev'])
if (projectId !== 'landly-dev') { console.error(`Refusing to run against ${projectId}.`); process.exit(1) }
const db = getFirestore()
const snap = await db.collection('offers').where('fulfillmentType', '==', 'raayonit_pool').get()
const stale = snap.docs.filter((d) => { const o = d.data(); return o.raayonitSyncPending === true && isArchivedCard({ published: o.published !== false, archivedReason: o.archivedReason, sourceKey: String(o.sourceKey ?? '') }) })
console.log(`project ${projectId}: ${stale.length} archived card(s) still flagged pending: ${stale.map((d) => d.data().brandName).join(', ') || '-'}`)
if (process.argv.includes('--dry') || stale.length === 0) process.exit(0)
const batch = db.batch()
for (const d of stale) batch.update(d.ref, { raayonitSyncPending: false, pendingSince: FieldValue.delete() })
await batch.commit()
console.log(`cleared ${stale.length}`)
