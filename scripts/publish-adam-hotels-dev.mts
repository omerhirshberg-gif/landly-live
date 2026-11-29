// Dev-only, one-off: leaves ONE ADAM HOTELS card (NetworkNum 259, key raayonit:259) published under Networks (רשתות) in landly-dev, with its four
// properties, direct booking, the shared phone and its wordmark logo. When the key has two cards (an admin-restored one and a staged copy), the
// admin-restored one is kept, gets the staged copy's channel, branches, instructions and translations, and the copy is retired (superseded).
// The four individual hotel cards are not touched. Refuses any project but landly-dev (never landly-be752). `--dry` only prints.
// Run: npx esbuild scripts/publish-adam-hotels-dev.mts --bundle --platform=node --format=esm --packages=external --alias:@=. --alias:server-only=./scripts/lib/emptyModule.mjs --outfile=<scratchpad>/adam.mjs && cp <scratchpad>/adam.mjs ./.adam-tmp.mjs && node --env-file=.env.local ./.adam-tmp.mjs [--dry]; rm ./.adam-tmp.mjs
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore'
import { initAdminForScript } from './lib/adminInit.mjs'

const { projectId } = initAdminForScript(['--project', 'landly-dev'])
if (projectId !== 'landly-dev') { console.error(`Refusing to run against ${projectId}.`); process.exit(1) }
const db = getFirestore()
const snap = await db.collection('offers').where('sourceKey', '==', 'raayonit:259').get()
const cards = snap.docs.filter((d) => d.data().brandName === 'ADAM HOTELS' && d.data().fulfillmentType === 'raayonit_pool')
if (cards.length < 1 || cards.length > 2) { console.error(`Expected one or two raayonit:259 ADAM HOTELS cards, found ${cards.length}.`); process.exit(1) }
const keep = cards.find((d) => d.data().restoredAt) ?? cards.find((d) => d.data().published === true) ?? cards[0]!
const extra = cards.find((d) => d.id !== keep.id)
const src = (extra ?? keep).data()
const fix: Record<string, unknown> = {
  published: true, raayonitSyncPending: false, pendingSince: FieldValue.delete(),
  bookingChannel: 'direct', contactPhone: '073-3977070',
  businessLogoUrl: '', logoKind: 'logo', raayonitCategory: 'networks', raayonitCategories: ['networks'],
  ...(extra ? { branches: src.branches, redemptionMethod: src.redemptionMethod, redemptionModes: src.redemptionModes, redemptionInstructions: src.redemptionInstructions, translations: src.translations, businessTranslations: src.businessTranslations } : {}),
}
console.log(`project ${projectId}: keep ${keep.id}${extra ? `, retire ${extra.id}` : ''}`)
if (process.argv.includes('--dry')) { console.log(Object.keys(fix).join(', ')); process.exit(0) }
await keep.ref.update(fix)
if (extra) await extra.ref.update({ published: false, raayonitSyncPending: false, pendingSince: FieldValue.delete(), sourceKey: `retired:${extra.id}`, supersededBy: keep.id, retiredAt: Timestamp.now(), retiredReason: 'duplicate of the restored ADAM HOTELS card' })
console.log('done')
