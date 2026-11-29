// Dev-only: rewrites every Raayonit card's fine print, booking channel and per-branch channel in landly-dev from the bundled catalogue, and backfills the
// en / ru / fr / es translations of the fine print (the pages showed Hebrew terms in other languages). A PARTIAL sync: no card is created, retired,
// re-keyed or published, no stock is touched, and no card's published flag changes. Refuses any project but landly-dev.
// Run: npx esbuild scripts/backfill-raayonit-terms-dev.mts --bundle --platform=node --format=esm --packages=external --alias:@=. --alias:server-only=./scripts/lib/emptyModule.mjs --alias:next/server=./scripts/lib/nextServerStub.mjs --outfile=./.backfill-tmp.mjs && node --env-file=.env.local ./.backfill-tmp.mjs [--dry]
import { getFirestore } from 'firebase-admin/firestore'
import { initAdminForScript } from './lib/adminInit.mjs'
import { finalizeCatalog } from '../lib/inventory/raayonitSanitize'
import { cloudTranslator, isTranslationEnabled } from '../lib/translate/cloudTranslate'
import { bundledCatalog, syncRaayonitCatalog } from '../lib/inventory/raayonitCatalogSync'

const args = process.argv.slice(2)
const { projectId } = initAdminForScript(['--project', 'landly-dev'])
if (projectId !== 'landly-dev') { console.error(`Refusing to run against ${projectId}.`); process.exit(1) }
if (!isTranslationEnabled()) { console.error('LANDLY_TRANSLATION_ENABLED is not true: nothing would be translated.'); process.exit(1) }
const brands = finalizeCatalog(bundledCatalog()).filter((b) => b.nameHe)
const lines = new Set(brands.flatMap((b) => b.restrictions.map((r) => r.trim())))
console.log(`project ${projectId}: ${brands.length} brands, ${lines.size} distinct fine-print lines`)
if (args.includes('--dry')) process.exit(0)
const later: (() => Promise<void>)[] = []
const translateBatch = async (texts: string[], lang: string) => cloudTranslator.translate(texts, lang, 'he')
const result = await syncRaayonitCatalog(getFirestore(), { brands, origin: 'http://localhost:3000', publish: false, purgeRetired: false, translateBatch, after: (task) => { later.push(task) }, partial: { decide: () => ({ published: false, pending: true }) } })
console.log(JSON.stringify(result))
for (const task of later) await task()
console.log('translations done')
