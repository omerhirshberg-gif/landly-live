// Adds one brand's own Raayonit picture to the bundled assets without rebuilding every image (scripts/raayonit-images.mts rebuilds all of them).
// The picture is downloaded once and processed with the same helpers (a photo sits whole over a blurred copy of itself); the card never hotlinks Raayonit.
//   npx esbuild scripts/raayonit-brand-image.mts --bundle --platform=node --format=esm --packages=external --alias:@=. --outfile=node_modules/.cache/brand-image.mjs
//   node node_modules/.cache/brand-image.mjs --key l-2829 --url <Raayonit image link> [--kind photo|logo]
//   ...and to point that brand's card at it in a project:  --project landly-dev --live   (landly-dev only; dry run without --live)
// It writes public/images/raayonit-brands/{key}.jpg|png, landly-mobile/assets/raayonit-brands/ (same file), the snapshot's logoFile / logoKind / logoSource and the
// native image map, so every later sync (landly-dev and production alike) keeps the picture.
import { readFileSync, writeFileSync } from 'node:fs'
import sharp from 'sharp'
import { getFirestore } from 'firebase-admin/firestore'
import { flagValue, initAdminForScript } from './lib/adminInit.mjs'
import { makeLogo, makePhoto, isBlockedImageSource } from '../lib/inventory/raayonitImageUtils'

const args = process.argv.slice(2)
const key = flagValue(args, '--key')
const url = flagValue(args, '--url')
if (!key || !url || !/^[\w-]+$/.test(key) || !/^https:\/\/raayonit\.blob\.core\.windows\.net\//.test(url) || isBlockedImageSource(url)) {
  console.error('Usage: --key <brand key> --url https://raayonit.blob.core.windows.net/... [--kind photo|logo] [--project landly-dev --live]')
  process.exit(1)
}
const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; LandlyBrandImage/1.0)' } })
if (!res.ok) { console.error(`Download failed: HTTP ${res.status}`); process.exit(1) }
const bytes = Buffer.from(await res.arrayBuffer())
const meta = await sharp(bytes).metadata()
if (!meta.width || !meta.height || meta.width < 64 || meta.height < 48) { console.error('The image is too small to use.'); process.exit(1) }
const kind = (flagValue(args, '--kind') as 'photo' | 'logo' | undefined) ?? 'photo'
const out = kind === 'logo' ? await makeLogo(bytes) : await makePhoto(bytes, meta.width)
const fileName = `${key}.${kind === 'logo' ? 'png' : 'jpg'}`
writeFileSync(`public/images/raayonit-brands/${fileName}`, out)
writeFileSync(`landly-mobile/assets/raayonit-brands/${fileName}`, out)

const snapPath = 'lib/inventory/raayonitCatalog.snapshot.json'
const snap = JSON.parse(readFileSync(snapPath, 'utf8')) as { brands: { key: string; logoFile?: string; logoKind?: string; logoSource?: string }[] }
const brand = snap.brands.find((b) => b.key === key)
if (!brand) { console.error(`No brand ${key} in the snapshot.`); process.exit(1) }
Object.assign(brand, { logoFile: fileName, logoKind: kind, logoSource: 'raayonit' })
writeFileSync(snapPath, JSON.stringify(snap, null, 1))

const mapPath = 'landly-mobile/src/lib/raayonitBrandImages.ts'
const map = readFileSync(mapPath, 'utf8')
const line = `  '${fileName}': require('../../assets/raayonit-brands/${fileName}'),`
if (!map.includes(`'${fileName}':`)) {
  const lines = map.split('\n')
  const entries = lines.map((l, i) => [l, i] as const).filter(([l]) => /^ {2}'[\w-]+\.(png|jpg)': require\('\.\.\/\.\.\/assets\/raayonit-brands\//.test(l))
  const after = entries.filter(([l]) => l.trim().localeCompare(line.trim()) < 0).pop()
  lines.splice(after ? after[1] + 1 : entries[0]![1], 0, line)
  writeFileSync(mapPath, lines.join('\n'))
}
console.log(`Saved ${fileName} (${kind}, ${out.length} bytes) to the web and native assets, the snapshot and the native image map.`)

const project = flagValue(args, '--project')
if (project) {
  const { projectId } = initAdminForScript(args)
  if (projectId !== 'landly-dev') { console.error(`Refusing to write to ${projectId}: only landly-dev is allowed.`); process.exit(1) }
  const db = getFirestore()
  const snapDocs = await db.collection('offers').where('sourceKey', '==', `raayonit:${key}`).get()
  // The same host the project's other brand pictures use, so the card links its own copy (never Raayonit's).
  const sample = (await db.collection('offers').where('fulfillmentType', '==', 'raayonit_pool').get()).docs.map((d) => String(d.data().imageUrl ?? '')).find((u) => /\/images\/raayonit-brands\//.test(u))
  const origin = sample?.split('/images/raayonit-brands/')[0]
  if (!origin) { console.error('No existing brand picture to take the host from.'); process.exit(1) }
  for (const d of snapDocs.docs) {
    const patch = { imageUrl: `${origin}/images/raayonit-brands/${fileName}`, logoKind: kind, businessLogoUrl: '' }
    console.log(`${args.includes('--live') ? 'LIVE' : 'DRY RUN'} ${d.id} (${d.data().brandName}):`, JSON.stringify(patch))
    if (args.includes('--live')) await d.ref.update(patch)
  }
  if (snapDocs.empty) console.log('No offer with that sourceKey in the project.')
}
