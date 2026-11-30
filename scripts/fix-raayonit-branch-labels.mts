// Rewrites the branch names and street addresses of every Raayonit offer the way the sync writes them today (lib/inventory/raayonitBranchText.ts):
// a branch listed under a short form of its brand carries the commercial name ("Aoozi" -> "Avazi Tel Aviv"), a street is a street ("Atz\"l 54" ->
// "54 Etzel St"), a Hebrew acronym keeps its gershayim (אצ״ל), and no stray quote survives. Idempotent: a card already clean is not written.
//   npx esbuild scripts/fix-raayonit-branch-labels.mts --bundle --platform=node --format=esm --packages=external --alias:@=. \
//     --alias:server-only=./scripts/lib/emptyModule.mjs --outfile=node_modules/.cache/fix-branch-labels.mjs && node node_modules/.cache/fix-branch-labels.mjs --project landly-dev [--live]
//   --project X   the Firebase project (required)
//   --live        write the difference (the default is a dry run that only prints it)
//   --report F    write a Markdown before/after table of every branch whose text changes to file F (outside the repository)
// A production project is refused unless the operator passes all of: --allow-prod --confirm <that project id> (and --live). Nothing here is
// ever run against production by Claude or by CI.
import { writeFileSync } from 'node:fs'
import { getFirestore } from 'firebase-admin/firestore'
import { flagValue, initAdminForScript } from './lib/adminInit.mjs'
import { branchI18n, localizeAddress, localizeBranch } from '../lib/inventory/raayonitBranchText'
import { comparable } from '../lib/inventory/raayonitMirror'

const args = process.argv.slice(2)
const live = args.includes('--live')
const { projectId } = initAdminForScript(args)
const isDev = projectId === 'landly-dev'
if (!isDev && !(args.includes('--allow-prod') && flagValue(args, '--confirm') === projectId)) {
  console.error(`Refusing to run against ${projectId}: only landly-dev is allowed. A production run needs the operator's --allow-prod --confirm ${projectId}.`)
  process.exit(1)
}
if (!isDev && !live) console.log('(dry run against a production project: nothing is written)')
const db = getFirestore()
type Data = Record<string, unknown>
const str = (v: unknown) => (typeof v === 'string' ? v : '')

const snap = await db.collection('offers').where('fulfillmentType', '==', 'raayonit_pool').get()
const writes: { id: string; brand: string; data: Data; samples: string[] }[] = []
type L = { name?: string; city?: string; address?: string }
const changed: { brand: string; he: L; before: Record<string, L | undefined>; after: Record<string, L> }[] = []
for (const d of snap.docs) {
  const o = d.data() as Data
  const brandHe = str(o.brandName) || undefined
  const patch: Data = {}
  const samples: string[] = []
  if (Array.isArray(o.branches) && o.branches.length > 0) {
    const branches = (o.branches as Data[]).map((b) => {
      const base = { name: str(b.name), city: str(b.city), address: str(b.address) }
      if (!/[א-ת]/.test(`${base.name}${base.city}${base.address}`)) return b
      const he = localizeBranch(base, brandHe, 'he')
      return { ...b, name: he.name, city: he.city, address: he.address, i18n: branchI18n(base, brandHe) }
    })
    if (comparable(branches) !== comparable(o.branches)) {
      patch.branches = branches
      ;(o.branches as Data[]).forEach((old, i) => {
        if (comparable(old) !== comparable(branches[i])) changed.push({ brand: str(o.brandName), he: { name: str(old.name), address: str(old.address) }, before: (old.i18n ?? {}) as Record<string, L | undefined>, after: (branches[i] as { i18n: Record<string, L> }).i18n })
      })
      const before = (o.branches as Data[])[0] as { i18n?: { en?: { name?: string; address?: string } } }
      const after = branches[0] as { i18n?: { en?: { name?: string; address?: string } } }
      samples.push(`en: ${before.i18n?.en?.name ?? '?'} | ${before.i18n?.en?.address ?? '?'}  ->  ${after.i18n?.en?.name} | ${after.i18n?.en?.address}`)
    }
  }
  const place = o.address as { placeId?: string; formatted?: Record<string, string>; short?: Record<string, string> } | null | undefined
  if (place?.placeId?.startsWith('raayonit:') && place.formatted?.he && /[א-ת]/.test(place.formatted.he)) {
    const fix = (n: Record<string, string> | undefined) => {
      if (!n?.he) return n
      const out: Record<string, string> = { ...n, he: localizeAddress(n.he, 'he') }
      for (const l of ['en', 'ru', 'fr', 'es'] as const) if (n[l] !== undefined) out[l] = localizeAddress(n.he, l)
      return out
    }
    const next = { ...place, formatted: fix(place.formatted), short: fix(place.short) }
    if (comparable(next) !== comparable(place)) patch.address = next
  }
  if (Object.keys(patch).length > 0) writes.push({ id: d.id, brand: str(o.brandName), data: patch, samples })
}

console.log(`${live ? 'LIVE' : 'DRY RUN'} on ${projectId}: ${snap.size} Raayonit card(s), ${writes.length} to rewrite.`)
for (const w of writes.slice(0, 12)) console.log(` - ${w.brand} [${w.id}] ${Object.keys(w.data).join(', ')}${w.samples[0] ? `\n     ${w.samples[0]}` : ''}`)
if (writes.length > 12) console.log(` ... and ${writes.length - 12} more`)
const reportPath = flagValue(args, '--report')
if (reportPath) {
  const cell = (v?: string) => (v ?? '').replace(/\|/g, '\\|')
  const lines = [`# Raayonit branch localization: before / after (${projectId}${live ? '' : ', dry run'})`, '', `${changed.length} branch(es) change across ${writes.length} offer(s).`, '',
    '| # | Brand | Hebrew name | Hebrew address | EN name before | EN name after | EN address before | EN address after | RU name after | RU address after | FR address after | ES address after |', '|---|---|---|---|---|---|---|---|---|---|---|---|']
  changed.forEach((c, i) => lines.push(`| ${i + 1} | ${[c.brand, c.he.name, c.he.address, c.before.en?.name, c.after.en?.name, c.before.en?.address, c.after.en?.address, c.after.ru?.name, c.after.ru?.address, c.after.fr?.address, c.after.es?.address].map(cell).join(' | ')} |`))
  writeFileSync(reportPath, `${lines.join('\n')}\n`)
  console.log(`Report: ${reportPath}`)
}
if (!live) { console.log('Dry run only: nothing was written (add --live).'); process.exit(0) }
for (let i = 0; i < writes.length; i += 200) {
  const batch = db.batch()
  for (const w of writes.slice(i, i + 200)) batch.update(db.collection('offers').doc(w.id), w.data)
  await batch.commit()
}
console.log(`Done: ${writes.length} card(s) updated.`)
