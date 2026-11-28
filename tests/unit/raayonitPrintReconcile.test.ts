import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parsePrintList, printListUrl } from '@/lib/inventory/raayonitPrintList'
import { planPrintReconcile, type ReconCard } from '@/lib/inventory/raayonitPrintReconcile'
import { runDailySync } from '@/lib/inventory/raayonitDailySync'

const printHtml = readFileSync('tests/fixtures/raayonitPrintList.html', 'utf8')
const list = parsePrintList(printHtml)
const card = (id: string, brandName: string, extra: Partial<ReconCard> = {}): ReconCard => ({ id, sourceKey: `raayonit:${id}`, brandName, ...extra })
// Enough real cards that one stale card stays under the hide cap and the match share stays above the minimum.
const real = list.rows.filter((r) => r.category === 'chef-restaurants').map((r, i) => card(`c${i}`, r.name))

describe('planPrintReconcile', () => {
  it('moves Holmes Place from the network list to spa and fixes its GoLandly category', () => {
    const plan = planPrintReconcile([...real, card('4', 'HoLMES PLACE', { raayonitCategory: 'networks', category: 'Sport and Fitness' })], list)
    const holmes = plan.updates.find((u) => u.id === '4')!
    expect(holmes.raayonitCategory?.to).toBe('spa')
    expect(holmes.raayonitCategories?.to).toEqual(['spa'])
    expect(holmes.category?.to).toBe('Pampering Bundles')
  })
  it('puts a sporting-goods chain in Fashion and Shopping, inside BUSINESS_CATEGORIES', () => {
    const plan = planPrintReconcile([...real, card('181', 'מגה ספורט', { category: 'Sport and Fitness', raayonitCategory: 'networks' })], list)
    expect(plan.updates.find((u) => u.id === '181')?.category?.to).toBe('Fashion and Shopping')
  })
  it('hides a card whose business the print page no longer lists, but never a restored one', () => {
    const plan = planPrintReconcile([...real, card('259', 'ADAM HOTELS'), card('x', 'Torta Loca', { restored: true })], list)
    expect(plan.hide.map((h) => h.nameHe)).toEqual(['ADAM HOTELS'])
    expect(plan.blocked).toBeUndefined()
  })
  it('changes nothing it already has right', () => {
    const first = planPrintReconcile(real, list)
    const settled = real.map((c) => {
      const u = first.updates.find((x) => x.id === c.id)
      return { ...c, category: u?.category?.to ?? c.category, raayonitCategory: u?.raayonitCategory?.to, raayonitCategories: u?.raayonitCategories?.to }
    })
    expect(planPrintReconcile(settled, list).updates).toEqual([])
  })
  it('blocks the plan when most cards are not found (a changed page, not a changed directory)', () => {
    const plan = planPrintReconcile([...real, ...Array.from({ length: 40 }, (_, i) => card(`z${i}`, `unknown ${i}`))], list)
    expect(plan.blocked).toMatch(/found on the print page/)
  })
})

describe('the nightly run and an unusable print page', () => {
  const untouched = new Proxy({}, { get: () => { throw new Error('the database must not be touched') } }) as never
  const html = (body: string, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/html' } })
  const run = (printAnswer: Response) => runDailySync(untouched, { dry: true }, { fetcher: (async (url: string) => (url === printListUrl() ? printAnswer : html('<html>תו על</html>'))) as unknown as typeof fetch })

  it('aborts on an HTTP error, writing and hiding nothing', async () => {
    const report = await run(html('nope', 503))
    expect(report.status).toBe('aborted_guard')
    expect(report.abortReason).toMatch(/print page could not be read: HTTP 503/)
  })
  it('aborts on fewer than 100 rows', async () => {
    const few = printHtml.split('<tr>').slice(0, 40).join('<tr>')
    const report = await run(html(few))
    expect(report.status).toBe('aborted_guard')
    expect(report.abortReason).toMatch(/print rows were found \(minimum 100\)/)
  })
  it('aborts on an empty answer', async () => {
    expect((await run(html(''))).abortReason).toMatch(/does not mention/)
  })
})
