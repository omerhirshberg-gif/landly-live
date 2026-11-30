// Fills every Raayonit offer in a project with its venues' own descriptions, read from Raayonit's detail panes (POST SupplierVoucherInfo.asp, the grey cell under
// the name), exactly as written: one text per branch row. When every row of a business prints the same text it is stored once on the offer (`description`); when
// they differ each branch keeps its own (`branches[].note`). All five languages: the Hebrew is machine-translated with brand, city and landmark names protected
// (lib/translate/protectNames.ts), and a text already translated (same Hebrew, same name list) costs nothing.
//   npx esbuild scripts/fix-raayonit-descriptions.mts --bundle --platform=node --format=esm --packages=external --alias:@=. \
//     --alias:server-only=./scripts/lib/emptyModule.mjs --outfile=node_modules/.cache/fix-descriptions.mjs && node node_modules/.cache/fix-descriptions.mjs --project landly-dev [--live]
//   --live   write the difference (the default is a dry run: it reads Raayonit, plans, counts the paragraphs and characters to translate, and writes nothing)
// Only landly-dev is accepted; a production project needs the operator's --allow-prod --confirm <that project id>. Claude and CI never run it against production.
import { applicationDefault } from 'firebase-admin/app'
import { FieldValue, getFirestore } from 'firebase-admin/firestore'
import { flagValue, initAdminForScript } from './lib/adminInit.mjs'
import { indexUrl, RAAYONIT_BASE, RAAYONIT_VOUCHER_NUM, type RaayonitBrand } from '../lib/inventory/raayonitCatalog'
import { brandOfRow, groupListing, isSuspended, parseListingRows, parseListingSections, parseSupplierInfo, type SupplierInfo } from '../lib/inventory/raayonitListing'
import { aliasOf, finalizeCatalog } from '../lib/inventory/raayonitSanitize'
import { brandSourceKey } from '../lib/inventory/raayonitMigration'
import { settleDescriptions, type NoteTranslations } from '../lib/inventory/raayonitDescription'
import { newReport, reusableTranslations, translateNotes } from '../lib/inventory/raayonitDescriptionTranslate'
import { gereshCandidates, NAME_GLOSSARY_VERSION, protect, protectedTranslator } from '../lib/translate/protectNames'
import { buildContentTranslations, hashSource, type Translator } from '../lib/translate/offerTranslations'
import { parseContentTranslations } from '../lib/i18n/contentTranslation'

const args = process.argv.slice(2)
const live = args.includes('--live')
const { projectId } = initAdminForScript(args)
if (projectId !== 'landly-dev' && !(args.includes('--allow-prod') && flagValue(args, '--confirm') === projectId)) {
  console.error(`Refusing to run against ${projectId}: only landly-dev is allowed. A production run needs the operator's --allow-prod --confirm ${projectId}.`)
  process.exit(1)
}
const db = getFirestore()
const UA = 'Mozilla/5.0 (compatible; LandlyDescriptionBackfill/1.0)'
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const norm = (s: string) => s.normalize('NFC').toLowerCase().replace(/[.‎‏'"׳״,]/g, '').replace(/[\s\-–]+/g, ' ').trim()

// --- 1. Raayonit: the listing and every row's detail pane (read-only, politely).
const listing = await (await fetch(indexUrl(), { headers: { 'user-agent': UA } })).text()
const rows = parseListingRows(listing).filter((r) => !isSuspended(r.title))
const sections = parseListingSections(listing)
const infos = new Map<string, SupplierInfo>()
for (let i = 0; i < rows.length; i += 4) {
  await Promise.all(rows.slice(i, i + 4).map(async (row) => {
    try {
      const body = new URLSearchParams({ rid: row.rowId, vid: String(RAAYONIT_VOUCHER_NUM), sid: row.sid })
      const res = await fetch(`${RAAYONIT_BASE}SupplierVoucherInfo.asp`, { method: 'POST', body, headers: { 'user-agent': UA, 'content-type': 'application/x-www-form-urlencoded' } })
      infos.set(row.sid, parseSupplierInfo(await res.text()))
    } catch { /* a pane that cannot be read leaves that branch without a description */ }
  }))
  await sleep(400)
}
console.log(`Raayonit: ${rows.length} rows, ${infos.size} detail panes read.`)
const brands = finalizeCatalog<RaayonitBrand>(groupListing(rows, sections, infos).brands as RaayonitBrand[])
void brandOfRow

// --- 2. The offers in this project, matched by sourceKey, else by the business's name.
const snap = await db.collection('offers').where('fulfillmentType', '==', 'raayonit_pool').get()
const byKey = new Map(snap.docs.map((d) => [d.data().sourceKey as string, d]))
const byAlias = new Map(snap.docs.flatMap((d) => { const a = aliasOf({ nameHe: String(d.data().brandName ?? ''), nameEn: '' }); return a ? [[a, d] as const] : [] }))
const byName = new Map(snap.docs.filter((d) => d.data().sourceKey !== brandSourceKey('general')).map((d) => [norm(String(d.data().brandName ?? '')), d]))

// --- 3. Translator: Cloud Translation v3 with this script's own credentials; a dry run only counts.
const report = newReport()
const real: Translator = {
  detect: async () => 'he',
  async translate(texts, targetLang, sourceLang) {
    const token = (await applicationDefault().getAccessToken()).access_token
    const res = await fetch(`https://translation.googleapis.com/v3/projects/${projectId}/locations/global:translateText`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'x-goog-user-project': projectId },
      body: JSON.stringify({ contents: texts, mimeType: 'text/plain', sourceLanguageCode: sourceLang, targetLanguageCode: targetLang }),
    })
    if (!res.ok) throw new Error(`Cloud Translation failed (${res.status}): ${(await res.text()).slice(0, 200)}`)
    const data = (await res.json()) as { translations?: { translatedText?: string }[] }
    return (data.translations ?? []).map((t) => t.translatedText ?? '')
  },
}
const counting: Translator = { detect: async () => 'he', translate: async (texts) => texts }
const translator = live ? real : counting

type Plan = { id: string; brand: string; patch: Record<string, unknown>; mode: string }
const plans: Plan[] = []
const unmatched: string[] = []
const allTexts = new Set<string>()
let descriptionCards = 0, branchNoteCards = 0

for (const brand of brands) {
  const alias = aliasOf(brand)
  const card = byKey.get(brandSourceKey(brand.key)) ?? (alias ? byAlias.get(alias) : undefined) ?? byName.get(norm(brand.nameHe))
  if (!card) { unmatched.push(brand.nameHe); continue }
  const cur = card.data() as Record<string, any>
  const settled = settleDescriptions(brand.branches)
  if (!settled.checked) continue
  const noteBy = new Map<string, string>()
  brand.branches.forEach((b, i) => { const k = norm(b.address) || norm(b.name); if (settled.notes[i] && k) noteBy.set(k, settled.notes[i]!) })
  const branches = (Array.isArray(cur.branches) ? cur.branches : []).map((b: Record<string, any>) => {
    const { note: _old, ...rest } = b
    const note = noteBy.get(norm(String(b.address ?? '')) || norm(String(b.name ?? '')))
    return note ? { ...rest, note } : rest
  })
  const notes = branches.map((b: { note?: string }) => b.note ?? '').filter(Boolean) as string[]
  for (const t of [settled.description, ...notes]) if (t) allTexts.add(t)

  // The offer-level description: translated only when its Hebrew or the name list changed; the other fields' translations are never touched.
  const existing = parseContentTranslations(cur.translations, ['title', 'description', 'redemptionTerms', 'redemptionInstructions'] as const)
  const reuse = reusableTranslations(existing as any, cur.descriptionGlossaryV) as typeof existing
  const descOnly = reuse ? { sourceLang: 'he', fields: Object.fromEntries(Object.entries(reuse.fields).map(([l, f]) => [l, f?.description ? { description: f.description } : {}])) } : null
  const built = await buildContentTranslations(['description'] as const, { description: settled.description }, descOnly as any, {}, settled.description ? protectedTranslator(translator, report) : null, { sourceLang: 'he' })
  const fields: Record<string, Record<string, unknown>> = { ...(existing?.fields ?? {}) } as any
  for (const lang of ['en', 'ru', 'fr', 'es']) {
    const { description: _d, ...others } = (fields[lang] ?? {}) as Record<string, unknown>
    const next = (built.translations.fields as any)[lang]?.description
    fields[lang] = next && settled.description ? { ...others, description: next } : others
  }
  const noteTranslations: NoteTranslations = await translateNotes(notes, cur.noteTranslations, translator, report)
  const patch: Record<string, unknown> = {
    description: settled.description, branches, descriptionGlossaryV: NAME_GLOSSARY_VERSION,
    translations: { sourceLang: existing?.sourceLang ?? 'he', fields },
    noteTranslations: Object.keys(noteTranslations).length > 0 ? noteTranslations : FieldValue.delete(),
  }
  const mode = settled.description ? 'one description for the business' : notes.length > 0 ? `${notes.length} branch description(s)` : 'none on Raayonit'
  if (settled.description) descriptionCards++
  if (notes.length > 0) branchNoteCards++
  void hashSource
  plans.push({ id: card.id, brand: String(cur.brandName ?? brand.nameHe), patch, mode })
}

// --- 4. Report.
const protectedReport = new Set<string>()
const candidates = new Set<string>()
for (const t of allTexts) { for (const w of protect(t, 'en').unmapped) protectedReport.add(w); for (const w of gereshCandidates(t)) candidates.add(w) }
const chars = [...allTexts].reduce((n, t) => n + [...t].length, 0)
console.log(`${live ? 'LIVE' : 'DRY RUN'} on ${projectId}: ${brands.length} businesses read, ${plans.length} offers to update (${descriptionCards} with one shared description, ${branchNoteCards} with their own branch descriptions).`)
console.log(`Paragraphs: ${allTexts.size} distinct, ${chars} characters; sent for translation ${live ? 'now' : 'on --live'}: ${live ? `${report.sent} paragraph-language pairs, ${report.chars} characters` : `up to ${allTexts.size * 4} paragraph-language pairs (only those with no stored translation)`}.`)
console.log(`Names not in the glossary (kept in Hebrew inside the translation): ${protectedReport.size ? [...protectedReport].join(', ') : 'none'}`)
console.log(`Other Hebrew words with a geresh (loanwords or names, translated as ordinary text; add a name to the glossary if one is a business): ${[...candidates].filter((w) => !protectedReport.has(w)).join(', ') || 'none'}`)
if (report.failed.length) { console.log(`Round-trip failures (left in Hebrew for that language): ${report.failed.length}`); for (const f of report.failed.slice(0, 10)) console.log(`   [${f.lang}] ${f.text}`) }
if (unmatched.length) console.log(`Businesses with no offer in ${projectId}: ${unmatched.length} (${unmatched.slice(0, 8).join(', ')}${unmatched.length > 8 ? ', ...' : ''})`)
for (const p of plans.slice(0, 12)) console.log(` - ${p.brand} [${p.id}] ${p.mode}`)
if (plans.length > 12) console.log(` ... and ${plans.length - 12} more`)
if (!live) { console.log('Dry run only: nothing was written (add --live).'); process.exit(0) }
for (let i = 0; i < plans.length; i += 200) {
  const batch = db.batch()
  for (const p of plans.slice(i, i + 200)) batch.update(db.collection('offers').doc(p.id), p.patch)
  await batch.commit()
}
console.log(`Done: ${plans.length} offer(s) updated.`)
