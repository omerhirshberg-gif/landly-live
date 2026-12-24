import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { cleanTermsText, dedupeTerms, termKey, splitTermLine } from '@/lib/offers/dedupeTerms'
import { localizeText } from '@/lib/i18n/contentTranslation'
import { groupListing, parseListingRows, parseListingSections } from '@/lib/inventory/raayonitListing'
import { parseNetworkPage } from '@/lib/inventory/raayonitCatalog'
import { cleanBrandTerms, sectionBlurbKeys, termsLines, termsText } from '@/lib/inventory/raayonitTermsCleanup'

const BLURB = 'התו אינו תקף לארוחות עסקיות ולמשלוחים (אלא אם מצוין אחרת).'
const row = (rowId: string, sid: string, section: string, title: string) =>
  `<div class="row supplier_item_${section}" id="summary_row_${rowId}" regid="1" stypeid="${section}" rtype="summary" rowid="${rowId}" vid="253" sid="${sid}" kashrut="0">
   <div class="title"><b>${title}</b></div><div class="kashrut">&nbsp;</div><div class="address phone-hide">הרצל 1, חיפה&nbsp;</div><div class="phones phone-hide">04-1111111&nbsp;</div>
   <div class="website phone-hide"><a href="http://x.example/" class="grid_website">&nbsp;</a></div></div><div class="details supplier_item_${section}" id="info_row_${rowId}" rtype="info"></div>`
const PAGE = `<div id="supplier_header_84"><div class="title">בתי קפה ומסעדות</div><div class="desc">- ${BLURB}</div></div>
  ${row('1', '10', '84', 'אווזי')}
  ${row('2', '20', '84', 'קפה נעמי')}
  ${row('3', '30', '84', "ג'אפן ג'אפן חדרה - התו תקף לטייק - אווי ומשלוחים טלפונית בלבד")}
  ${row('4', '31', '84', "ג'אפן ג'אפן ירושלים - התו תקף לטייק -אווי ומשלוחים טלפונית בלבד.")}`
const group = (infos: Map<string, { image: string; notes: string[]; text: string }> = new Map()) => groupListing(parseListingRows(PAGE), parseListingSections(PAGE), infos).brands

describe('venues with no notes box have no terms', () => {
  it('the section blurb alone is never a venue\'s term', () => {
    const brands = group()
    expect(brands.find((b) => b.nameHe === 'אווזי')!.restrictions).toEqual([])
    expect(brands.find((b) => b.nameHe === 'קפה נעמי')!.restrictions).toEqual([])
  })
  it('a venue with a notes box keeps its notes, with the section blurb ahead of them', () => {
    const brands = group(new Map([['20', { image: '', notes: ['עד 500 ₪ לשולחן.'], text: '' }]]))
    expect(brands.find((b) => b.nameHe === 'קפה נעמי')!.restrictions).toEqual([BLURB.replace(/\.$/, '.'), 'עד 500 ₪ לשולחן.'].map((l) => l.trim()))
  })
  it('no terms means an empty text, which hides the "תנאי מימוש" block on every surface', () => {
    expect(termsText([])).toBe('')
    expect(cleanTermsText('')).toBe('')
    expect(cleanTermsText('-\n - \n')).toBe('')
    expect(localizeText('', null, 'he', 'redemptionTerms').text).toBe('')
    expect(localizeText('- ', { sourceLang: 'he', fields: { en: { redemptionTerms: { text: '-', sourceHash: 'x', machine: true } } } }, 'en', 'redemptionTerms').text).toBe('')
    expect(readFileSync('components/offers/HowToRedeem.tsx', 'utf8')).toContain('{terms && <Fold')
    expect(readFileSync('landly-mobile/src/app/offer/[offerId].tsx', 'utf8')).toContain('{!!terms.text && (')
    expect(readFileSync('landly-mobile/src/app/voucher/[voucherId].tsx', 'utf8')).toContain('{!!terms.text && (')
  })
})

describe('repeated lines', () => {
  const takeaway = ['התו תקף לטייק-אווי ומשלוחים טלפונית בלבד.', 'התו תקף לטייק - אוויי ומשלוחים טלפונית בלבד', 'התו תקף לטייק -אוויי ומשלוחים טלפונית בלבד']
  it('JAPAN JAPAN: the takeaway line is kept once, the other line stays', () => {
    expect(dedupeTerms([...takeaway, 'התו אינו תקף לארוחות עסקיות.'])).toEqual([takeaway[0], 'התו אינו תקף לארוחות עסקיות.'])
    const brand = group().find((b) => b.nameHe === "ג'אפן ג'אפן")!
    expect(brand.restrictions.filter((l) => /טייק/.test(l))).toHaveLength(1)
  })
  it('ignores bullets, case, punctuation, spacing and a doubled letter', () => {
    expect(termKey('- Valid for TAKE-AWAY only.')).toBe(termKey('• valid for  take away only'))
    expect(dedupeTerms(['- a b', '* A  B.', '– a-b', ''])).toEqual(['a b'])
  })
  const same = {
    he: ['התו תקף לטייק-אווי בלבד.', 'התו תקף לטייק - אווי בלבד'],
    en: ['The voucher is valid for takeaway only.', 'The voucher is valid for take-away only'],
    ru: ['Купон действителен только на вынос.', 'Купон действителен только на вынос'],
    fr: ['Le bon est valable uniquement à emporter.', 'Le bon est valable uniquement à emporter.'],
    es: ['El cupón solo es válido para llevar.', 'El cupón solo es válido para llevar'],
  }
  it.each(Object.keys(same))('%s: a repeated condition shows once', (lang) => {
    const lines = same[lang as keyof typeof same]
    expect(cleanTermsText(lines.map((l) => `- ${l}`).join('\n'))).toBe(`- ${lines[0]}`)
  })
  it('the shared content reader cleans stored text in the source language and in a translation', () => {
    const src = '- התו תקף לטייק-אווי בלבד.\n- התו אינו תקף למבצעים.\n- התו תקף לטייק - אווי בלבד'
    expect(localizeText(src, null, 'he', 'redemptionTerms').text).toBe('- התו תקף לטייק-אווי בלבד.\n- התו אינו תקף למבצעים.')
    const tr = { sourceLang: 'he', fields: { en: { redemptionTerms: { text: '- Takeaway only.\n- No offers.\n- Takeaway only.', sourceHash: 'x', machine: true } } } }
    expect(localizeText(src, tr, 'en', 'redemptionTerms').text).toBe('- Takeaway only.\n- No offers.')
  })
  it('other fields are untouched, and a free-text paragraph keeps its own format', () => {
    expect(localizeText('a\na', null, 'he', 'title').text).toBe('a\na')
    expect(cleanTermsText('עד 500 ₪ לשולחן.\n\n\nללא כפל מבצעים.')).toBe('עד 500 ₪ לשולחן.\n\nללא כפל מבצעים.')
  })
})

describe('cleaning the stored offers', () => {
  const lists = [[BLURB], [BLURB], [BLURB], [BLURB, 'עד 500 ₪.'], ['לא תקף בחגים.']]
  it('finds the section blurb as the only term of several businesses and drops it, nothing else', () => {
    const keys = sectionBlurbKeys(lists)
    expect(keys.has(termKey(BLURB))).toBe(true)
    expect(cleanBrandTerms([`- ${BLURB}`], keys)).toEqual([])
    expect(cleanBrandTerms([BLURB, 'עד 500 ₪.'], keys)).toEqual([BLURB, 'עד 500 ₪.'])
    expect(cleanBrandTerms(['לא תקף בחגים.'], keys)).toEqual(['לא תקף בחגים.'])
    expect(termsLines(termsText(['a', 'b']))).toEqual(['a', 'b'])
  })
  it('a line that is the only term of fewer than three businesses is a real note and stays', () => {
    expect(cleanBrandTerms(['ייחודי'], sectionBlurbKeys([['ייחודי'], ['ייחודי']]))).toEqual(['ייחודי'])
  })
  it('the bundled snapshot carries no invented default and no repeated line', () => {
    const { brands } = JSON.parse(readFileSync('lib/inventory/raayonitCatalog.snapshot.json', 'utf8')) as { brands: { nameHe: string; restrictions: string[] }[] }
    expect(brands.filter((b) => b.restrictions.length === 1 && b.restrictions[0] === BLURB)).toEqual([])
    // Raayonit's own notes can hold two conditions on one line ("… - …"); the helpers split those, so a repeat is counted per condition.
    expect(brands.filter((b) => dedupeTerms(b.restrictions).length !== b.restrictions.flatMap(splitTermLine).length).map((b) => b.nameHe)).toEqual([])
    expect(brands.find((b) => b.nameHe === 'אווזי')?.restrictions ?? []).toEqual([])
  })
  it('the sync and the cleanup script use the same helpers, and the script is dry by default and refuses production', () => {
    expect(readFileSync('lib/inventory/raayonitCatalogSync.ts', 'utf8')).toContain('cleanBrandTerms(brand.restrictions)')
    const s = readFileSync('scripts/fix-raayonit-terms.mts', 'utf8')
    expect(s).toContain("includes('--live')")
    expect(s).toContain("projectId !== 'landly-dev'")
    expect(s).toContain('--allow-prod')
    expect(s.indexOf("if (!live) {")).toBeLessThan(s.indexOf('batch.commit()'))
  })
})

describe('Bleecker Bakery and any venue whose only text is the category blurb', () => {
  const NETWORK = (lines: string) => `<div class="current"><a href="#">BLEECKER Bakery</a></div><table><tr><td style="width:1px;"><div><img src="https://raayonit.blob.core.windows.net/website/VouchersImg/x.jpg" /></div></td><td style="color:#3b2301;"><div>${lines}</div><a href="https://b.example/" class="network_link">x</a></td></tr></table>`
  it('a network page that prints only the blurb (either wording, however many lines) has no terms', () => {
    expect(parseNetworkPage(NETWORK('- התו אינו תקף לארוחות עסקיות ולמשלוחים.'), '216')!.restrictions).toEqual([])
    expect(parseNetworkPage(NETWORK('- התו אינו תקף לארוחות עסקיות ולמשלוחים.<br />- התו אינו תקף לארוחות עסקיות ולמשלוחים (אלא אם מצוין אחרת).'), '216')!.restrictions).toEqual([])
    expect(parseNetworkPage(NETWORK('- התו אינו תקף לארוחות עסקיות ולמשלוחים.<br />- ללא כפל מבצעים.'), '216')!.restrictions).toHaveLength(2)
  })
  it('both blurb wordings together are cleared by the cleanup; real notes next to them are kept', () => {
    expect(cleanBrandTerms([BLURB, 'התו אינו תקף לארוחות עסקיות ולמשלוחים.'])).toEqual([])
    expect(cleanBrandTerms([BLURB, 'ללא כפל מבצעים.'])).toEqual([BLURB, 'ללא כפל מבצעים.'])
  })
  it('the bundled snapshot holds no Bleecker term, and the cleanup script clears the translations too', () => {
    const { brands } = JSON.parse(readFileSync('lib/inventory/raayonitCatalog.snapshot.json', 'utf8')) as { brands: { nameHe: string; restrictions: string[] }[] }
    expect(brands.filter((b) => /BLEECKER/i.test(b.nameHe)).flatMap((b) => b.restrictions)).toEqual([])
    expect(readFileSync('scripts/fix-raayonit-terms.mts', 'utf8')).toContain("cleaned === ''")
  })
})
