// Rebuilds the two committed category tables from Raayonit's PRINT page (the "הדפסה" button of the VoucherNum=253 directory):
//   lib/offers/raayonitCategoryByKey.json       every brand's primary Raayonit category
//   lib/offers/raayonitCategoryMembership.json  every business listed under more than one section (primary first)
// READ-ONLY toward Raayonit (one page request, or --html <file>) and it touches no Firestore.
//   --html f   use a saved copy of the print page      --pdf-text f   cross-check a text dump of the printed PDF (names missing from the page are reported)
//   --check    compare with the committed tables and exit 1 on any difference (writes nothing)
// Bundle then run: npx esbuild scripts/raayonit-print-classify.mts --bundle --platform=node --format=esm --packages=external --alias:@=. \
//   --alias:server-only=./scripts/lib/emptyModule.mjs --alias:next/server=./scripts/lib/nextServerStub.mjs --outfile=$TMP/classify.mjs && node $TMP/classify.mjs [--html f] [--check]
import { readFileSync, writeFileSync } from 'node:fs'
import { bundledCatalog } from '../lib/inventory/raayonitCatalogSync'
import { finalizeCatalog } from '../lib/inventory/raayonitSanitize'
import { buildCategoryTables, classifyPrint, parsePrintList, printListUrl, printProblem, rowIdentities, toLogicalHebrew } from '../lib/inventory/raayonitPrintList'
import { raayonitCategoryOf } from '../lib/offers/raayonitCategories'
import oldByKey from '../lib/offers/raayonitCategoryByKey.json'

const BY_KEY = 'lib/offers/raayonitCategoryByKey.json'
const MEMBERSHIP = 'lib/offers/raayonitCategoryMembership.json'
const args = process.argv.slice(2)
const arg = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)
const htmlFile = arg('--html')
const html = htmlFile ? readFileSync(htmlFile, 'utf8') : await (async () => {
  const res = await fetch(printListUrl(), { headers: { 'user-agent': 'Mozilla/5.0 (compatible; GoLandlyCatalogSync)' } })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.text()
})()
const list = parsePrintList(html)
const problem = printProblem(list, html)
if (problem) { console.error(`Refusing to classify: ${problem}`); process.exit(1) }

const brands = finalizeCatalog(bundledCatalog())
const old = oldByKey as Record<string, string>
const { byKey, membership } = buildCategoryTables(list, brands, (key, nameHe) => raayonitCategoryOf({ sourceKey: `raayonit:${key}`, brandName: nameHe }, old))
const { byKey: listed, unmatched } = classifyPrint(list, brands)
const printed = new Set(list.rows.flatMap((r) => rowIdentities(r)))

const changed = brands.filter((b) => raayonitCategoryOf({ sourceKey: `raayonit:${b.key}`, brandName: b.nameHe }, old) !== byKey[b.key])
console.log(`${list.rows.length} print rows in ${list.sections.length} sections; ${listed.size}/${brands.length} brands matched; ${unmatched.length} row(s) match no brand`)
for (const r of unmatched) console.log(`  not in our catalogue: [${r.category}] ${r.name}`)
for (const b of brands.filter((x) => !listed.has(x.key))) console.log(`  stale (not on the print page): ${b.nameHe} [${b.key}]`)
for (const b of changed) console.log(`  ${b.nameHe} [${b.key}]: ${raayonitCategoryOf({ sourceKey: `raayonit:${b.key}`, brandName: b.nameHe }, old)} -> ${byKey[b.key]}`)

const pdfText = arg('--pdf-text')
if (pdfText) {
  const norm = (s: string) => toLogicalHebrew(s).toLowerCase().replace(/[.'"׳״*\-–]/g, ' ').replace(/\s+/g, ' ').trim()
  const pdf = norm(readFileSync(pdfText, 'utf8'))
  const missing = list.rows.filter((r) => !pdf.includes(norm(r.name)))
  console.log(`PDF cross-check: ${list.rows.length - missing.length}/${list.rows.length} print rows found in the PDF text${missing.length ? `; missing: ${missing.map((r) => r.name).join(' | ')}` : ''}`)
}
void printed

const nextByKey = JSON.stringify(byKey, null, 1) + '\n'
const nextMembership = JSON.stringify(membership, null, 1) + '\n'
if (args.includes('--check')) {
  const same = readFileSync(BY_KEY, 'utf8') === nextByKey && readFileSync(MEMBERSHIP, 'utf8') === nextMembership
  console.log(same ? 'category tables are up to date' : 'category tables differ from the print page')
  process.exit(same ? 0 : 1)
}
writeFileSync(BY_KEY, nextByKey)
writeFileSync(MEMBERSHIP, nextMembership)
console.log(`wrote ${Object.keys(byKey).length} brands and ${Object.keys(membership).length} multi-section businesses`)
