import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(p, 'utf8')

// "Find your business" and "Search brands" keep one frame whatever the category or search leaves (90 results, 1, or none):
// the header, search and pills are pinned and only the results scroll.
describe('fixed modal frames', () => {
  it('web: both dialogs have a fixed height, clip the shell and scroll only the results', () => {
    const find = read('components/member/FindBusinessDialog.tsx')
    expect(find).toContain('h-[min(82dvh,600px)]')
    expect(find).toContain('h-[min(86dvh,600px)]')
    expect(find).not.toMatch(/max-h-\[(92|86)dvh\]/)
    expect(find).toContain('min-h-0 flex-1 space-y-2 overflow-y-auto')
    const brands = read('components/offers/BrandStrip.tsx')
    expect(brands).toContain('h-[min(82dvh,600px)] w-full max-w-[760px] flex-col overflow-hidden')
    expect(brands).not.toContain('max-h-[88dvh]')
    expect(brands).toContain('min-h-0 flex-1 content-start')
  })
  it('web: the pill track fades before the chevrons, mirrored in Hebrew', () => {
    for (const f of ['components/member/FindBusinessDialog.tsx', 'components/offers/BrandStrip.tsx']) {
      expect(read(f)).toContain('rtl:[mask-image:linear-gradient(to_left,')
    }
  })
  it('native: both sheets have a fixed height and a flexible scroll area', () => {
    const find = read('landly-mobile/src/components/FindBusinessSheet.tsx')
    expect(find).toContain('sheetHeightFor(windowHeight)')
    expect(find).not.toContain("maxHeight: '92%'")
    expect(find).toContain('fill: { flex: 1, minHeight: 0 }')
    const brands = read('landly-mobile/src/components/BrandStrip.tsx')
    expect(brands).toContain('sheetHeightFor(windowHeight)')
    expect(brands).not.toContain("maxHeight: '82%'")
    expect(brands).toContain('list: { flex: 1, minHeight: 0 }')
  })
})
