// Re-translates the "About the business" text (offers.description) of only those Raayonit cards whose stored translation is defective in landly-dev: a language that
// is missing, still holds Hebrew, or has lost a protected brand/city/landmark name. Only the defective languages of those cards are sent to Cloud Translation, through
// the name-protecting translator (lib/translate/protectNames.ts, which now retries a lost name once a sentence at a time); every other language and card is untouched.
// Each card written is marked `descriptionReviewed: true`, so a later sync keeps its description translations even if the name list is bumped.
//   npx esbuild scripts/fix-raayonit-flagged-descriptions-dev.mts --bundle --platform=node --format=esm --packages=external --alias:@=. \
//     --alias:server-only=./scripts/lib/emptyModule.mjs --outfile=node_modules/.cache/fix-flagged-desc.mjs && node --env-file=.env.local node_modules/.cache/fix-flagged-desc.mjs --project landly-dev [--live] [--report FILE]
//   --live         translate and write (the default is a dry run that only lists the flagged cards and counts characters)
//   --redo ID:en+ru,ID2:es   also re-translate those languages of those cards (a text that is complete but reads badly)
//   --report FILE  write the before/after Markdown table to FILE (outside the repository)
// landly-dev only: any other project is refused.
import { writeFileSync } from 'node:fs'
import { getApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { flagValue, initAdminForScript } from './lib/adminInit.mjs'
import { newReport } from '../lib/inventory/raayonitDescriptionTranslate'
import { hashSource, type Translator } from '../lib/translate/offerTranslations'
import { protect, protectedTranslator, verify } from '../lib/translate/protectNames'

const args = process.argv.slice(2)
const live = args.includes('--live')
const { projectId } = initAdminForScript(args)
if (projectId !== 'landly-dev') { console.error(`Refusing to run against ${projectId}: only landly-dev is allowed.`); process.exit(1) }
const db = getFirestore()
const LANGS = ['en', 'ru', 'fr', 'es'] as const
const HEB = /[א-ת]/

const redo = new Map((flagValue(args, '--redo') ?? '').split(',').filter(Boolean).map((x) => { const [id, ls] = x.split(':'); return [id!, (ls ?? '').split('+')] as const }))
const snap = await db.collection('offers').where('fulfillmentType', '==', 'raayonit_pool').get()
type Flag = { id: string; brand: string; he: string; before: Record<string, string>; langs: string[]; why: string[] }
const flagged: Flag[] = []
for (const d of snap.docs) {
  const o = d.data() as Record<string, any>
  const he = String(o.description ?? '').trim()
  if (!he) continue
  const fields = o.translations?.fields ?? {}
  const langs: string[] = []; const why: string[] = []; const before: Record<string, string> = {}
  for (const l of LANGS) {
    const t = String(fields[l]?.description?.text ?? '').trim(); before[l] = t
    if (!t) { langs.push(l); why.push(`missing ${l}`) }
    else if (HEB.test(t)) { langs.push(l); why.push(`Hebrew left in ${l}`) }
    else if (!verify(t, protect(he, l))) { langs.push(l); why.push(`name lost in ${l}`) }
  }
  for (const l of redo.get(d.id) ?? []) if (!langs.includes(l)) { langs.push(l); why.push(`redo ${l}`) }
  if (langs.length) flagged.push({ id: d.id, brand: String(o.brandName ?? ''), he, before, langs, why })
}
const chars = flagged.reduce((n, f) => n + [...f.he].length * f.langs.length, 0)
console.log(`${live ? 'LIVE' : 'DRY RUN'} on ${projectId}: ${snap.size} Raayonit cards, ${flagged.length} flagged, ${flagged.reduce((n, f) => n + f.langs.length, 0)} language fields, about ${chars} characters to translate.`)
for (const f of flagged) console.log(` - ${f.brand} [${f.id}] ${f.why.join(', ')}`)
if (!live) { console.log('Dry run only: nothing was translated or written (add --live).'); process.exit(0) }

const real: Translator = {
  detect: async () => 'he',
  async translate(texts, targetLang, sourceLang) {
    const token = (await getApp().options.credential!.getAccessToken()).access_token
    const res = await fetch(`https://translation.googleapis.com/v3/projects/${projectId}/locations/global:translateText`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'x-goog-user-project': projectId },
      body: JSON.stringify({ contents: texts, mimeType: 'text/plain', sourceLanguageCode: sourceLang, targetLanguageCode: targetLang }),
    })
    if (!res.ok) throw new Error(`Cloud Translation failed (${res.status}): ${(await res.text()).slice(0, 200)}`)
    const data = (await res.json()) as { translations?: { translatedText?: string }[] }
    return (data.translations ?? []).map((t) => t.translatedText ?? '')
  },
}
const report = newReport()
const translator = protectedTranslator(real, report)
const rows: string[] = []
let written = 0
for (const f of flagged) {
  const ref = db.collection('offers').doc(f.id)
  const o = (await ref.get()).data() as Record<string, any>
  const fields: Record<string, Record<string, unknown>> = { ...(o.translations?.fields ?? {}) }
  const after: Record<string, string> = { ...f.before }
  for (const l of f.langs) {
    const [text] = await translator.translate([f.he], l, 'he')
    if (text) {
      fields[l] = { ...(fields[l] ?? {}), description: { text, sourceHash: hashSource(f.he), machine: true } }
      after[l] = text
    }
  }
  await ref.update({ translations: { sourceLang: o.translations?.sourceLang ?? 'he', fields }, descriptionReviewed: true })
  written++
  const c = (s: string) => (s || '(missing)').replace(/\n/g, ' ').replace(/\|/g, '/')
  rows.push(`| ${f.id} | ${f.brand} | ${f.why.join(', ')} | ${LANGS.map((l) => `**${l}** ${c(f.langs.includes(l) ? `${c(f.before[l]!).slice(0, 110)} → ${c(after[l]!).slice(0, 110)}` : '(unchanged)')}`).join('<br>')} |`)
}
console.log(`Done: ${written} card(s) updated. Round-trip failures left blank: ${report.failed.length}`)
for (const x of report.failed) console.log(`   [${x.lang}] ${x.text}`)
const path = flagValue(args, '--report')
if (path) writeFileSync(path, `# Flagged "About the business" cards: before / after (${projectId})\n\n| Offer ID | Brand | Defects | Before → after (changed languages) |\n|---|---|---|---|\n${rows.join('\n')}\n`)
