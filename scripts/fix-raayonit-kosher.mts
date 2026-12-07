// Brings the kosher flags and levels ("כשר" / "כשר למהדרין") of the Raayonit cards in line with the catalogue (the bundled snapshot, after the
// listing's kosher levels were carried onto the network brands), in landly-dev, landly-be752 or both. Writes ONLY branches (a branch's `kosher`
// flag and `kosherLevel`), kosherBranchCount, mehadrinBranchCount and the " · כשר" / " · כשר למהדרין" suffix in participatingChains. Imports
// no translator (no Cloud Translation call), so titles, translations, images, prices and every other field stay exactly as they are. It only
// turns a flag on or raises a level, never off or down (the daily sync handles that). Idempotent: a second run finds nothing to write.
//   --env=dev|prod|both   which project(s); required
//   --dry                 print what would change and write nothing
// Credentials: Application Default Credentials (`gcloud auth application-default login`) with access to each project.
// Bundle then run: npx esbuild scripts/fix-raayonit-kosher.mts --bundle --platform=node --format=esm --packages=external --alias:@=. \
//   --alias:server-only=./scripts/lib/emptyModule.mjs --alias:next/server=./scripts/lib/nextServerStub.mjs --outfile=$TMP/fix-kosher.mjs && node $TMP/fix-kosher.mjs --env=dev [--dry]
import { applicationDefault, initializeApp } from 'firebase-admin/app'
import { getFirestore, type DocumentReference } from 'firebase-admin/firestore'
import { flagValue } from './lib/adminInit.mjs'
import { bundledCatalog } from '../lib/inventory/raayonitCatalogSync'
import { finalizeCatalog } from '../lib/inventory/raayonitSanitize'
import { planKosherFix } from '../lib/inventory/raayonitKosherFix'

const PROJECTS = { dev: ['landly-dev'], prod: ['landly-be752'], both: ['landly-dev', 'landly-be752'] } as const
const args = process.argv.slice(2)
const dry = args.includes('--dry')
const env = flagValue(args, '--env') as keyof typeof PROJECTS | undefined
if (!env || !(env in PROJECTS)) { console.error('Pass --env=dev, --env=prod or --env=both.'); process.exit(1) }

const brands = new Map(finalizeCatalog(bundledCatalog()).map((b) => [b.key, b]))

for (const projectId of PROJECTS[env]) {
  const db = getFirestore(initializeApp({ projectId, credential: applicationDefault() }, projectId))
  const cards = (await db.collection('offers').where('fulfillmentType', '==', 'raayonit_pool').get()).docs
  console.log(`\nproject ${projectId}${dry ? ' (dry run)' : ''}: ${cards.length} Raayonit card(s)`)
  const writes: { ref: DocumentReference; data: Record<string, unknown>; label: string; flagged: number; mehadrin: number }[] = []
  for (const doc of cards) {
    const d = doc.data()
    const key = typeof d.sourceKey === 'string' ? d.sourceKey.replace(/^raayonit:/, '') : ''
    const brand = d.perkScope === 'multi_chain' || !/^[^:]+$/.test(key) ? undefined : brands.get(key)
    if (!brand) continue
    const fix = planKosherFix(d, brand)
    if (!fix) continue
    writes.push({ ref: doc.ref, data: { branches: fix.branches, kosherBranchCount: fix.kosherBranchCount, mehadrinBranchCount: fix.mehadrinBranchCount, participatingChains: fix.participatingChains }, label: `${key} ${d.brandName}`, flagged: fix.flagged, mehadrin: fix.mehadrinBranchCount })
  }
  for (const w of writes) console.log(`  ${w.label}: ${w.flagged} branch(es) updated, ${w.data.kosherBranchCount} kosher, ${w.mehadrin} mehadrin`)
  console.log(`${writes.length} card(s) to update (${writes.reduce((n, w) => n + w.flagged, 0)} branches)`)
  if (dry || writes.length === 0) { console.log(dry ? 'Dry run only: nothing was written.' : 'Already up to date.'); continue }
  for (let i = 0; i < writes.length; i += 200) {
    const batch = db.batch()
    for (const w of writes.slice(i, i + 200)) batch.update(w.ref, w.data)
    await batch.commit()
  }
  console.log(`Done: ${projectId}.`)
}
