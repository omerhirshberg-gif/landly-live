// Dev-only: moves every legacy couponPools stock of landly-dev into the inventory ledger (inventoryProducts + inventoryVouchers),
// using the runbook in lib/inventory/ledger/migratePools.ts: start -> copy (pages) -> activate -> catch-up copy. Codes are decrypted
// with their old AAD and re-encrypted for their new document; order, allocation state and audit events are carried over.
// Refuses any project but landly-dev (never landly-be752). Without --apply it only reads and counts.
// Run: npx esbuild scripts/migrate-pools-dev.mts --bundle --platform=node --format=esm --packages=external --alias:@=. --alias:server-only=./scripts/lib/emptyModule.mjs --outfile=<scratchpad>/migrate.mjs && node --env-file=.env.local <scratchpad>/migrate.mjs [--apply]
import { getFirestore } from 'firebase-admin/firestore'
import { initAdminForScript } from './lib/adminInit.mjs'
import { activateProduct, copyPoolItems, startPoolMigration } from '../lib/inventory/ledger/migratePools'

const { projectId } = initAdminForScript(['--project', 'landly-dev'])
if (projectId !== 'landly-dev') { console.error(`Refusing to run against ${projectId}.`); process.exit(1) }
const apply = process.argv.includes('--apply')
const db = getFirestore()

async function copyAll(poolId: string, dry: boolean) {
  const total = { copied: 0, skipped: 0, caughtUp: 0 }
  let cursor = 0
  for (;;) {
    const r = await copyPoolItems(db, poolId, cursor, dry)
    total.copied += r.copied; total.skipped += r.skipped; total.caughtUp += r.caughtUp
    if (r.done) return total
    cursor = r.cursor
  }
}

const pools = (await db.collection('couponPools').get()).docs.filter((d) => d.data().kind === 'shared')
console.log(`${apply ? 'APPLY' : 'DRY RUN'} on ${projectId}: ${pools.length} shared pool(s)`)
for (const pool of pools) {
  const p = pool.data()
  const itemCount = (await pool.ref.collection('items').count().get()).data().count
  console.log(`\npool ${pool.id}: face ${p.faceValueAgorot}, status ${p.status}, remaining ${p.remainingCount}, allocated ${p.allocatedCount}, items ${itemCount}, migratedToLedger ${p.migratedToLedger === true}`)
  if (!apply) {
    const start = await startPoolMigration(db, pool.id, true)
    console.log('  would create product:', start.productCreated, '| would copy:', JSON.stringify(await copyAll(pool.id, true)))
    continue
  }
  console.log('  start   ', JSON.stringify(await startPoolMigration(db, pool.id, false)))
  console.log('  copy    ', JSON.stringify(await copyAll(pool.id, false)))
  await activateProduct(db, pool.id)
  console.log('  activate done')
  console.log('  catch-up', JSON.stringify(await copyAll(pool.id, false)))
}

// Verify: every pool is activated and the ledger holds as many vouchers as the pool had items, per status.
if (apply) {
  console.log('\nVERIFY')
  let live = 0
  for (const pool of (await db.collection('couponPools').get()).docs.filter((d) => d.data().kind === 'shared')) {
    const p = pool.data()
    const product = await db.collection('inventoryProducts').doc(pool.id).get()
    const items = await pool.ref.collection('items').get()
    const byItem: Record<string, number> = {}
    for (const i of items.docs) byItem[String(i.data().status)] = (byItem[String(i.data().status)] ?? 0) + 1
    const byLedger: Record<string, number> = {}
    for (const s of ['IN_STOCK', 'DELIVERED', 'REDEEMED', 'EXPIRED', 'RESERVED', 'SOLD']) {
      const n = (await db.collection('inventoryVouchers').where('productId', '==', pool.id).where('status', '==', s).count().get()).data().count
      if (n) byLedger[s] = n
    }
    const ledgerTotal = Object.values(byLedger).reduce((a, b) => a + b, 0)
    const legacyLive = !(p.migratedToLedger === true && product.exists && product.data()?.active === true)
    if (legacyLive) live++
    console.log(`pool ${pool.id}: migratedToLedger=${p.migratedToLedger === true} product.active=${product.data()?.active === true} legacyItems=${items.size} ${JSON.stringify(byItem)} -> ledger=${ledgerTotal} ${JSON.stringify(byLedger)} ${ledgerTotal === items.size ? 'MATCH' : 'MISMATCH'}`)
  }
  console.log(`remaining live legacy pools: ${live}`)
}
