import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { sanitizeBranches } from '@/lib/inventory/raayonitSanitize'
import { applyListingKosher, type ListingRow } from '@/lib/inventory/raayonitListing'
import { KOSHER_SUFFIX, MEHADRIN_SUFFIX, planKosherFix } from '@/lib/inventory/raayonitKosherFix'
import { mergeNetworkMembers } from '@/lib/inventory/raayonitNetworkMembers'
import { fillKashrut, kashrutCardLine, kashrutHeaderRow, kashrutRowText, kashrutSummary, matchesKashrut, kosherCounts, kosherLevelOf, splitKosherSuffix, stricterLevel, withStricterKosher, type KosherLevel } from '@/lib/offers/kosher'
import { parseBranches } from '@/lib/offers/branches'
import { translations } from '@/lib/i18n/translations'
import { branchLabel, type RaayonitBrand } from '@/lib/inventory/raayonitCatalog'
import { bundledCatalog } from '@/lib/inventory/raayonitCatalogSync'
import { finalizeCatalog } from '@/lib/inventory/raayonitSanitize'

const branch = (name: string, address: string, kosher?: boolean, phone = '') => ({ name, address, phone, ...(kosher === undefined ? {} : { kosher }) })
const brand = (nameHe: string, branches: ReturnType<typeof branch>[], key = '151'): RaayonitBrand => ({ key, nameHe, nameEn: '', category: 'Restaurants and Cafes', logoUrl: '', siteUrl: '', restrictions: [], methods: ['in_store'], branches })
const row = (sid: string, title: string, address: string, kosher: boolean, kosherLevel?: KosherLevel): ListingRow => ({ rowId: `r${sid}`, sid, sectionId: '15', regionId: '1', title, address, phone: '', website: '', kosher, ...(kosherLevel ? { kosherLevel } : {}) })
const leveled = (name: string, address: string, kosherLevel: KosherLevel) => ({ ...branch(name, address, true), kosherLevel })

describe('sanitizeBranches keeps a kosher flag from a duplicate', () => {
  it('the first copy takes kosher: true from a later copy, in either order', () => {
    expect(sanitizeBranches([branch('סניף', 'הרצל 1'), branch('סניף', 'הרצל 1', true)])).toEqual([branch('סניף', 'הרצל 1', true)])
    expect(sanitizeBranches([branch('סניף', 'הרצל 1', true), branch('סניף', 'הרצל 1')])).toEqual([branch('סניף', 'הרצל 1', true)])
  })
  it('keeps a false or absent flag as it is and keeps the first copy\'s phone', () => {
    expect(sanitizeBranches([branch('סניף', 'הרצל 1', false, '03-1'), branch('סניף', 'הרצל 1', false, '03-2')])).toEqual([branch('סניף', 'הרצל 1', false, '03-1')])
    expect(sanitizeBranches([branch('סניף', 'הרצל 1'), branch('סניף', 'הרצל 1')])[0]!.kosher).toBeUndefined()
  })
})

describe('applyListingKosher', () => {
  const mex = brand('MEXICANA', [branch('ראשונים', 'קניון ראשונים, ראשון לציון'), branch('שרונה', 'שרונה מרקט, תל אביב'), branch('דיזנגוף', 'דיזנגוף 5, תל אביב')])
  const rows = [row('1', 'MEXICANA ראשונים', 'קניון ראשונים, ראשון לציון', true), row('2', 'MEXICANA שרונה', 'שרונה מרקט, תל אביב', true), row('3', 'MEXICANA דיזנגוף', 'דיזנגוף 5, תל אביב', false)]
  it('flags only the branches the listing marks kosher and leaves every other field alone', () => {
    const [out] = applyListingKosher([mex], rows)
    expect(out!.branches.map((b) => b.kosher)).toEqual([true, true, undefined])
    expect(out!.branches[0]).toMatchObject({ name: 'ראשונים', phone: '' })
  })
  it('is idempotent and returns the same brand object when nothing changes', () => {
    const once = applyListingKosher([mex], rows)
    expect(applyListingKosher(once, rows)[0]).toBe(once[0])
    expect(applyListingKosher([mex], [row('3', 'MEXICANA דיזנגוף', 'דיזנגוף 5, תל אביב', false)])[0]).toBe(mex)
  })
  it('does not flag another business at the same mall address', () => {
    const other = brand('ALDO', [branch('קניון', 'קניון ראשונים, ראשון לציון')], '254')
    expect(applyListingKosher([other], rows)[0]).toBe(other)
  })
  it('ignores a suspended row', () => {
    expect(applyListingKosher([mex], [row('1', 'MEXICANA ראשונים - האתר לא מכבד תווים עד להודעה חדשה', 'קניון ראשונים, ראשון לציון', true)])[0]).toBe(mex)
  })
})

describe('planKosherFix', () => {
  const live = brand('MEXICANA', [{ ...branch('ראשונים', 'קניון ראשונים, ראשון לציון'), kosher: true }, branch('דיזנגוף', 'דיזנגוף 5, תל אביב')])
  const card = () => ({
    branches: [{ name: 'ראשונים', address: 'קניון ראשונים, ראשון לציון', phone: '03-1', kosher: false, city: 'x', i18n: { en: { name: 'Rishonim', city: '', address: '' } } }, { name: 'דיזנגוף', address: 'דיזנגוף 5, תל אביב', phone: '', kosher: false }],
    participatingChains: [branchLabel(branch('ראשונים', 'קניון ראשונים, ראשון לציון')), branchLabel(branch('דיזנגוף', 'דיזנגוף 5, תל אביב'))], kosherBranchCount: 0,
  })
  it('turns on the kosher flag, the count and the chains suffix, keeping every other field (phones stay as stored, even empty)', () => {
    const fix = planKosherFix(card(), live)!
    expect(fix.flagged).toBe(1)
    expect(fix.kosherBranchCount).toBe(1)
    expect(fix.branches[0]).toMatchObject({ kosher: true, phone: '03-1', i18n: { en: { name: 'Rishonim' } } })
    expect(fix.branches[1]).toMatchObject({ kosher: false, phone: '' })
    expect(fix.participatingChains[0]!.endsWith(KOSHER_SUFFIX)).toBe(true)
    expect(fix.participatingChains[1]!.endsWith(KOSHER_SUFFIX)).toBe(false)
  })
  it('never turns a kosher branch off, and is a no-op once applied', () => {
    const c = card(); c.branches[1]!.kosher = true
    expect(planKosherFix(c, live)!.branches[1]!.kosher).toBe(true)
    const fix = planKosherFix(card(), live)!
    expect(planKosherFix({ branches: fix.branches, participatingChains: fix.participatingChains, kosherBranchCount: fix.kosherBranchCount }, live)).toBeNull()
  })
  it('skips a card with no stored branches', () => {
    expect(planKosherFix({ branches: [] }, live)).toBeNull()
    expect(planKosherFix({}, live)).toBeNull()
  })
})

describe('the bundled catalogue after the patch', () => {
  const brands = new Map(finalizeCatalog(bundledCatalog()).map((b) => [b.key, b]))
  const kosher = (key: string) => brands.get(key)!.branches.filter((b) => b.kosher).length
  it('carries the kosher branches of the 12 cards, partial ones included', () => {
    expect([kosher('232'), kosher('183'), kosher('209'), kosher('189'), kosher('25'), kosher('231'), kosher('151'), kosher('177'), kosher('22'), kosher('149'), kosher('98')]).toEqual([48, 12, 13, 9, 25, 14, 4, 2, 1, 1, 1])
    expect(kosher('216')).toBeGreaterThanOrEqual(6)
  })
})

describe('kosher levels (lib/offers/kosher.ts)', () => {
  it('reads a branch\'s level; a kosher branch stored before levels existed is plain kosher', () => {
    expect(kosherLevelOf({ kosher: true, kosherLevel: 'mehadrin' })).toBe('mehadrin')
    expect(kosherLevelOf({ kosher: true })).toBe('kosher')
    expect(kosherLevelOf({ kosher: false, kosherLevel: 'mehadrin' })).toBeNull()
    expect(kosherLevelOf(undefined)).toBeNull()
  })
  it('the stricter level wins in either order', () => {
    expect(stricterLevel('kosher', 'mehadrin')).toBe('mehadrin')
    expect(stricterLevel('mehadrin', 'kosher')).toBe('mehadrin')
    expect(stricterLevel(null, 'kosher')).toBe('kosher')
    expect(stricterLevel(undefined, null)).toBeNull()
    const k = leveled('a', 'b', 'kosher')
    expect(withStricterKosher(k, { kosher: true })).toBe(k)
    expect(withStricterKosher(k, { kosher: true, kosherLevel: 'mehadrin' })).toEqual(leveled('a', 'b', 'mehadrin'))
  })
  it('splits a chain entry\'s suffix and counts both levels', () => {
    expect(splitKosherSuffix(`x${MEHADRIN_SUFFIX}`)).toEqual({ base: 'x', level: 'mehadrin' })
    expect(splitKosherSuffix(`x${KOSHER_SUFFIX}`)).toEqual({ base: 'x', level: 'kosher' })
    expect(splitKosherSuffix('x')).toEqual({ base: 'x', level: null })
    expect(kosherCounts([leveled('a', '1', 'mehadrin'), branch('b', '2', true), branch('c', '3')])).toEqual({ kosherBranchCount: 2, mehadrinBranchCount: 1 })
  })
  const of = (total: number, kosher: number, mehadrin = 0) => ({ kosherBranchCount: kosher, mehadrinBranchCount: mehadrin, branches: Array.from({ length: total }) })
  it('sorts an offer into all mehadrin, all kosher, all kosher with some mehadrin, or partial', () => {
    expect(kashrutSummary(of(48, 48, 48))).toEqual({ tier: 'mehadrin', kosher: 48, mehadrin: 48, total: 48 })
    expect(kashrutSummary(of(9, 9))).toEqual({ tier: 'kosher', kosher: 9, mehadrin: 0, total: 9 })
    expect(kashrutSummary(of(25, 25, 13))?.tier).toBe('kosher_mixed')
    expect(kashrutSummary(of(7, 4))).toEqual({ tier: 'partial', kosher: 4, mehadrin: 0, total: 7 })
    expect(kashrutSummary(of(3, 0))).toBeNull()
    expect(kashrutSummary({})).toBeNull()
    // An older card: a count but no branch list, or more mehadrin than kosher, never reads as more than it holds.
    expect(kashrutSummary({ kosherBranchCount: 4 })).toEqual({ tier: 'kosher', kosher: 4, mehadrin: 0, total: 4 })
    expect(kashrutSummary({ kosherBranchCount: 2, mehadrinBranchCount: 5, branches: [1, 2, 3] })).toEqual({ tier: 'partial', kosher: 2, mehadrin: 2, total: 3 })
  })
  it('filters: Kosher takes any kosher branch (mehadrin and partial included), Kosher Mehadrin any mehadrin branch', () => {
    const list = [of(7, 4), of(9, 9), of(25, 25, 13), of(48, 48, 48), of(3, 0)]
    expect(list.filter((o) => matchesKashrut(o, 'all'))).toHaveLength(5)
    expect(list.filter((o) => matchesKashrut(o, 'kosher'))).toHaveLength(4)
    expect(list.filter((o) => matchesKashrut(o, 'mehadrin'))).toEqual([of(25, 25, 13), of(48, 48, 48)])
  })
  it('writes the header and card lines with the numbers as their own parts', () => {
    const en = (key: keyof typeof translations.en) => translations.en[key]
    const text = (parts: ReturnType<typeof fillKashrut>) => parts.map((p) => ('num' in p ? `[${p.num}]` : p.text)).join('')
    const head = (o: ReturnType<typeof of>) => kashrutRowText(kashrutHeaderRow(kashrutSummary(o)!, en))
    expect(head(of(48, 48, 48))).toBe('Kosher Mehadrin · in all 48 branches')
    expect(head(of(1, 1, 1))).toBe('Kosher Mehadrin')
    expect(head(of(9, 9))).toBe('Kosher · in all 9 branches')
    expect(head(of(1, 1))).toBe('Kosher')
    expect(head(of(8, 8, 7))).toBe('Kosher Mehadrin (7 branches) · Kosher (1 branch)')
    expect(head(of(2, 2, 1))).toBe('Kosher Mehadrin (1 branch) · Kosher (1 branch)')
    expect(head(of(7, 4))).toBe('Kosher · in 4 of 7 branches')
    expect(head(of(30, 25, 13))).toBe('Kosher Mehadrin (13) · Kosher (12) · of 30 branches')
    expect(head(of(30, 13, 13))).toBe('Kosher Mehadrin (13) · of 30 branches')
    // The numbers are their own parts, so each platform keeps them left-to-right.
    expect(kashrutHeaderRow(kashrutSummary(of(30, 25, 13))!, en).items[0]!.count!.parts).toEqual([{ text: '(' }, { num: 13 }, { text: ')' }])
    expect(text(kashrutCardLine(kashrutSummary(of(7, 4))!, en).parts)).toBe('Kosher')
    expect(text(kashrutCardLine(kashrutSummary(of(25, 25, 13))!, en).parts)).toBe('Kosher · Mehadrin')
    expect(text(kashrutCardLine(kashrutSummary(of(42, 25, 13))!, en).parts)).toBe('Kosher · Mehadrin')
    expect(text(kashrutCardLine(kashrutSummary(of(9, 9))!, en).parts)).toBe('Kosher')
    expect(text(kashrutCardLine(kashrutSummary(of(48, 48, 48))!, en).parts)).toBe('Kosher Mehadrin')
  })
  it('has every kashrut string, with its placeholders, in all five languages', () => {
    const vars: Record<string, string[]> = { kosher_in_all: ['{count}'], kosher_in_of: ['{kosher}', '{total}'], kosher_of_total: ['{total}'], kosher_count_many: ['{count}'], kosher_count_one: [], card_kosher_partial: ['{kosher}', '{total}'], card_kosher_mixed: ['{mehadrin}'], card_mehadrin_partial: ['{mehadrin}', '{total}'], filter_kashrut: [], filter_kashrut_all: [], filter_kashrut_kosher_hint: [], branch_kosher: [], branch_kosher_mehadrin: [] }
    for (const lang of ['he', 'en', 'ru', 'fr', 'es'] as const) {
      for (const [key, placeholders] of Object.entries(vars)) {
        const value = (translations[lang] as Record<string, string>)[key]
        expect(value, `${lang}.${key}`).toBeTruthy()
        for (const ph of placeholders) expect(value, `${lang}.${key}`).toContain(ph)
      }
    }
    expect(translations.he.kosher_in_of).toBe('ב-{kosher} מתוך {total} סניפים')
    expect(translations.he.kosher_count_one).toBe('(סניף אחד)')
  })
  it('the offer\'s branch list carries the level, and an old kosher branch reads as plain kosher', () => {
    const [m, k, n] = parseBranches([leveled('א', 'הרצל 1, תל אביב', 'mehadrin'), branch('ב', 'הרצל 2, תל אביב', true), branch('ג', 'הרצל 3, תל אביב')], 'x')
    expect([m!.kosherLevel, k!.kosherLevel, n!.kosherLevel]).toEqual(['mehadrin', 'kosher', undefined])
  })
})

describe('the stricter level survives every merge', () => {
  it('sanitizeBranches, in either order', () => {
    expect(sanitizeBranches([leveled('סניף', 'הרצל 1', 'kosher'), leveled('סניף', 'הרצל 1', 'mehadrin')])).toEqual([leveled('סניף', 'הרצל 1', 'mehadrin')])
    expect(sanitizeBranches([leveled('סניף', 'הרצל 1', 'mehadrin'), leveled('סניף', 'הרצל 1', 'kosher')])).toEqual([leveled('סניף', 'הרצל 1', 'mehadrin')])
    expect(sanitizeBranches([branch('סניף', 'הרצל 1'), leveled('סניף', 'הרצל 1', 'mehadrin')])).toEqual([leveled('סניף', 'הרצל 1', 'mehadrin')])
  })
  it('mergeNetworkMembers keeps the member\'s mehadrin level on a network branch, and never lowers it', () => {
    const net = brand('רשת', [branch('סניף', 'הרצל 1, חיפה'), leveled('סניף 2', 'הרצל 2, חיפה', 'mehadrin')], '90')
    const member = brand('רשת', [leveled('סניף', 'הרצל 1, חיפה', 'mehadrin'), leveled('סניף 2', 'הרצל 2, חיפה', 'kosher')], 'l-1')
    const out = mergeNetworkMembers(net, [member])
    expect(out.branches.map((b) => kosherLevelOf(b))).toEqual(['mehadrin', 'mehadrin'])
  })
  it('applyListingKosher raises kosher to mehadrin, fills a missing level, and takes the stricter of two rows at one address', () => {
    const b = brand('MEXICANA', [branch('ראשונים', 'קניון ראשונים, ראשון לציון', true), leveled('שרונה', 'שרונה מרקט, תל אביב', 'mehadrin')])
    const out = applyListingKosher([b], [
      row('1', 'MEXICANA ראשונים', 'קניון ראשונים, ראשון לציון', true, 'kosher'), row('4', 'MEXICANA ראשונים', 'קניון ראשונים, ראשון לציון', true, 'mehadrin'),
      row('2', 'MEXICANA שרונה', 'שרונה מרקט, תל אביב', true, 'kosher'),
    ])[0]!
    expect(out.branches.map((x) => x.kosherLevel)).toEqual(['mehadrin', 'mehadrin'])
    expect(applyListingKosher([out], [row('1', 'MEXICANA ראשונים', 'קניון ראשונים, ראשון לציון', true, 'kosher')])[0]).toBe(out)
  })
})

describe('planKosherFix with levels', () => {
  const live = brand('JAPAN', [leveled('א', 'הרצל 1, חיפה', 'mehadrin'), leveled('ב', 'הרצל 2, חיפה', 'kosher'), branch('ג', 'הרצל 3, חיפה')])
  const card = () => ({
    branches: [{ name: 'א', address: 'הרצל 1, חיפה', phone: '04-1', kosher: true }, { name: 'ב', address: 'הרצל 2, חיפה', phone: '', kosher: true }, { name: 'ג', address: 'הרצל 3, חיפה', phone: '', kosher: false }],
    participatingChains: [`${branchLabel(branch('א', 'הרצל 1, חיפה'))}${KOSHER_SUFFIX}`, `${branchLabel(branch('ב', 'הרצל 2, חיפה'))}${KOSHER_SUFFIX}`, branchLabel(branch('ג', 'הרצל 3, חיפה'))],
    kosherBranchCount: 2,
  })
  it('writes each branch\'s level, the mehadrin count and the mehadrin suffix; plain kosher keeps " · כשר"', () => {
    const fix = planKosherFix(card(), live)!
    expect(fix.branches.map((b) => b.kosherLevel)).toEqual(['mehadrin', 'kosher', undefined])
    expect(fix.branches[0]).toMatchObject({ phone: '04-1', kosher: true })
    expect([fix.kosherBranchCount, fix.mehadrinBranchCount, fix.flagged]).toEqual([2, 1, 2])
    expect(fix.participatingChains[0]!.endsWith(MEHADRIN_SUFFIX)).toBe(true)
    expect(fix.participatingChains[1]!.endsWith(MEHADRIN_SUFFIX)).toBe(false)
    expect(fix.participatingChains[1]!.endsWith(KOSHER_SUFFIX)).toBe(true)
    expect(fix.participatingChains[2]).toBe(branchLabel(branch('ג', 'הרצל 3, חיפה')))
  })
  it('is idempotent, and never lowers a stored mehadrin branch', () => {
    const fix = planKosherFix(card(), live)!
    expect(planKosherFix({ ...fix }, live)).toBeNull()
    const c = card(); (c.branches[1] as Record<string, unknown>).kosherLevel = 'mehadrin'
    expect(planKosherFix(c, live)!.branches[1]!.kosherLevel).toBe('mehadrin')
  })
})

describe('the bundled catalogue carries Raayonit\'s levels', () => {
  const brands = new Map(finalizeCatalog(bundledCatalog()).map((b) => [b.key, b]))
  const levels = (key: string) => kosherCounts(brands.get(key)!.branches)
  it('all-mehadrin, mixed and plain-kosher brands', () => {
    expect(levels('l-8942')).toEqual({ kosherBranchCount: 1, mehadrinBranchCount: 1 }) // Sheyan
    expect(levels('232')).toEqual({ kosherBranchCount: 48, mehadrinBranchCount: 48 }) // Pizza Story
    expect(levels('209')).toEqual({ kosherBranchCount: 13, mehadrinBranchCount: 9 }) // JAPAN JAPAN
    expect(levels('189')).toEqual({ kosherBranchCount: 9, mehadrinBranchCount: 0 }) // BISCOTTI
  })
})

describe('the kashrut lines keep their numbers left-to-right, on every surface', () => {
  const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
  it('web wraps each number in <bdi dir="ltr">, native in an LTR isolate with writingDirection ltr', () => {
    expect(read('components/offers/KashrutStatus.tsx')).toContain('<bdi key={i} dir="ltr">{p.num}</bdi>')
    const native = read('landly-mobile/src/components/KashrutStatus.tsx')
    expect(native).toContain('isolateLtr(String(p.num))')
    expect(native).toContain("num: { writingDirection: 'ltr' }")
  })
  it('shows the status under the title and the line on every business card, web and native', () => {
    for (const path of ['app/offers/[offerId]/page.tsx', 'components/offers/ChainOfferView.tsx', 'landly-mobile/src/app/offer/[offerId].tsx', 'landly-mobile/src/components/ChainOfferView.tsx']) expect(read(path), path).toContain('<KashrutStatus offer={offer}')
    for (const path of ['components/raayonit/ChainTile.tsx', 'landly-mobile/src/components/ChainTile.tsx']) {
      expect(read(path), path).toContain('<KashrutLine offer={offer} />')
      expect(read(path), path).toMatch(/marginTop: 'auto'|mt-auto/)
    }
  })
  it('pins the card line to the foot of the text block, 3px clear of what precedes it', () => {
    expect(read('components/offers/KashrutStatus.tsx')).toContain('mt-auto block pt-[3px]')
    expect(read('landly-mobile/src/components/KashrutStatus.tsx')).toContain("linePin: { marginTop: 'auto', paddingTop: 3 }")
  })
  it('renders nothing on a card with no kosher branch, not an empty slot', () => {
    for (const path of ['components/offers/KashrutStatus.tsx', 'landly-mobile/src/components/KashrutStatus.tsx']) {
      expect(read(path), path).toContain('if (!s) return null')
      expect(read(path), path).not.toContain('reserve')
    }
  })
})

describe('the kosher backfill script', () => {
  const src = readFileSync(new URL('../../scripts/fix-raayonit-kosher.mts', import.meta.url), 'utf8')
  it('targets only landly-dev and landly-be752 by --env, supports --dry, writes only the kosher fields and imports no translator', () => {
    expect(src).toContain("dev: ['landly-dev'], prod: ['landly-be752'], both: ['landly-dev', 'landly-be752']")
    expect(src).toContain("args.includes('--dry')")
    expect(src).toContain('data: { branches: fix.branches, kosherBranchCount: fix.kosherBranchCount, mehadrinBranchCount: fix.mehadrinBranchCount, participatingChains: fix.participatingChains }')
    expect(src).not.toMatch(/^import .*(translat|Translate)/im)
  })
})
