// Cleans the redemption terms of every Raayonit offer in a project: removes the section blurb that older builds copied into businesses with no notes
// box of their own ("התו אינו תקף לארוחות עסקיות ולמשלוחים (אלא אם מצוין אחרת)") and deduplicates repeated lines (JAPAN JAPAN's takeaway line), in Hebrew and in
// every stored translation, and splits a line that holds two conditions joined by an inline bullet ("… - …"). Idempotent: a card already clean is not written.
//   npx esbuild scripts/fix-raayonit-terms.mts --bundle --platform=node --format=esm --packages=external --alias:@=. \
//     --alias:server-only=./scripts/lib/emptyModule.mjs --outfile=node_modules/.cache/fix-terms.mjs && node node_modules/.cache/fix-terms.mjs --project landly-dev [--live]
//   --live   write the difference (the default is a dry run that only prints it)
// A production project is refused unless the operator passes --allow-prod --confirm <that project id>. Claude and CI never run it against production.
import { getFirestore } from 'firebase-admin/firestore'
import { flagValue, initAdminForScript } from './lib/adminInit.mjs'
import { cleanTermsText, termKey } from '../lib/offers/dedupeTerms'
import { cleanBrandTerms, sectionBlurbKeys, termsLines, termsText } from '../lib/inventory/raayonitTermsCleanup'
import { hashSource } from '../lib/translate/offerTranslations'

const args = process.argv.slice(2)
const live = args.includes('--live')
const { projectId } = initAdminForScript(args)
if (projectId !== 'landly-dev' && !(args.includes('--allow-prod') && flagValue(args, '--confirm') === projectId)) {
  console.error(`Refusing to run against ${projectId}: only landly-dev is allowed. A production run needs the operator's --allow-prod --confirm ${projectId}.`)
  process.exit(1)
}
const db = getFirestore()
type Data = Record<string, unknown>
type Field = { text?: string; sourceHash?: string; machine?: boolean }

const snap = await db.collection('offers').where('fulfillmentType', '==', 'raayonit_pool').get()
const blurbs = sectionBlurbKeys(snap.docs.map((d) => termsLines(d.data().redemptionTerms as string)))
const shown = new Map<string, string>()
for (const d of snap.docs) for (const l of termsLines(d.data().redemptionTerms as string)) if (blurbs.has(termKey(l))) shown.set(termKey(l), l)
console.log(`Section blurbs (the only term of 3+ businesses): ${shown.size}`)
for (const l of shown.values()) console.log(`   ${l.slice(0, 110)}`)

const writes: { id: string; brand: string; patch: Data; note: string }[] = []
for (const d of snap.docs) {
  const o = d.data() as Data
  const he = String(o.redemptionTerms ?? '')
  const lines = cleanBrandTerms(termsLines(he), blurbs)
  const nextHe = termsText(lines)
  const patch: Data = {}
  const notes: string[] = []
  if (nextHe !== he.trim() && (he.trim() !== '' || nextHe !== '')) { patch.redemptionTerms = nextHe; notes.push(lines.length === 0 ? 'no terms' : `${termsLines(he).length} -> ${lines.length} line(s)`) }
  const tr = o.translations as { sourceLang?: string; fields?: Record<string, Record<string, Field>> } | undefined
  if (tr?.fields) {
    const fields: Record<string, Record<string, Field>> = {}
    let changed = false
    for (const [lang, byField] of Object.entries(tr.fields)) {
      const entry = byField?.redemptionTerms
      if (!entry?.text) continue
      // cleanTermsText keeps each surviving line exactly as stored (a French line keeps its non-breaking spaces).
      // Cleaned against the Hebrew it was translated from, so a repeat the translation words differently ("voucher" / "token") goes too.
      const cleaned = lines.length === 0 ? '' : cleanTermsText(entry.text, he)
      const hash = hashSource(nextHe)
      // Only a card whose Hebrew terms changed gets a new source hash; a translation that is already clean is left alone.
      if (cleaned === '' || cleaned !== entry.text || (patch.redemptionTerms !== undefined && entry.sourceHash !== hash)) {
        const { redemptionTerms: _dropped, ...rest } = byField
        fields[lang] = cleaned === '' ? rest : { ...rest, redemptionTerms: { ...entry, text: cleaned, sourceHash: hash } }
        changed = true
      }
    }
    if (changed) { patch.translations = { ...tr, fields: { ...tr.fields, ...fields } }; notes.push('translations') }
  }
  if (Object.keys(patch).length > 0) writes.push({ id: d.id, brand: String(o.brandName ?? ''), patch, note: notes.join(', ') })
}
console.log(`${live ? 'LIVE' : 'DRY RUN'} on ${projectId}: ${snap.size} Raayonit card(s), ${writes.length} to rewrite.`)
for (const w of writes.slice(0, 15)) console.log(` - ${w.brand} [${w.id}] ${w.note}`)
if (writes.length > 15) console.log(` ... and ${writes.length - 15} more`)
if (!live) { console.log('Dry run only: nothing was written (add --live).'); process.exit(0) }
for (let i = 0; i < writes.length; i += 200) {
  const batch = db.batch()
  for (const w of writes.slice(i, i + 200)) batch.update(db.collection('offers').doc(w.id), w.patch)
  await batch.commit()
}
console.log(`Done: ${writes.length} card(s) updated.`)
