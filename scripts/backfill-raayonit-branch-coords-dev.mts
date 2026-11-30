// Dev-only: writes each Raayonit card's resolved branch coordinates (lib/branchPlace.ts, offline: no maps API) onto landly-dev.
// Dry run by default; pass --apply to write. Refuses any project but landly-dev (never PROD).
// Bundle then run: npx esbuild scripts/backfill-raayonit-branch-coords-dev.mts --bundle --platform=node --format=esm --packages=external --alias:@=. --alias:server-only=./scripts/lib/emptyModule.mjs --outfile=.backfill-tmp.mjs && node .backfill-tmp.mjs [--apply]
import { getFirestore } from 'firebase-admin/firestore'
import { initAdminForScript } from './lib/adminInit.mjs'
import { resolveBranchPlace } from '../lib/branchPlace'

const { projectId } = initAdminForScript(['--project', 'landly-dev'])
if (projectId !== 'landly-dev') { console.error(`Refusing to run against ${projectId}.`); process.exit(1) }
const apply = process.argv.includes('--apply')
const db = getFirestore()
const snap = await db.collection('offers').where('fulfillmentType', '==', 'raayonit_pool').get()
let cards = 0, placed = 0, unplaced = 0
for (const d of snap.docs) {
  const branches = ((d.data() as { branches?: Record<string, unknown>[] }).branches ?? [])
  if (branches.length === 0) continue
  let changed = false
  const next = branches.map((b) => {
    const at = resolveBranchPlace({ name: String(b.name ?? ''), city: String(b.city ?? ''), address: String(b.address ?? ''), i18n: b.i18n as never })
    if (!at) { unplaced++; return b }
    placed++
    if (b.lat === at.lat && b.lng === at.lng) return b
    changed = true
    return { ...b, lat: at.lat, lng: at.lng }
  })
  if (!changed) continue
  cards++
  if (apply) await d.ref.update({ branches: next })
}
console.log(JSON.stringify({ project: projectId, mode: apply ? 'APPLIED' : 'dry run', cardsChanged: cards, branchesPlaced: placed, branchesUnplaced: unplaced }))
