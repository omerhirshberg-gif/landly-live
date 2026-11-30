import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { groupListing, parseListingRows, parseListingSections, parseSupplierInfo, type SupplierInfo } from '@/lib/inventory/raayonitListing'
import { cleanDescription, noteKey, settleDescriptions } from '@/lib/inventory/raayonitDescription'
import { newReport, reusableTranslations, translateNotes } from '@/lib/inventory/raayonitDescriptionTranslate'
import { NAME_GLOSSARY_VERSION, protect, protectedTranslator, verify } from '@/lib/translate/protectNames'
import { localizedNote, parseBranches } from '@/lib/offers/branches'
import type { Translator } from '@/lib/translate/offerTranslations'

const row = (rowId: string, sid: string, title: string) =>
  `<div class="row supplier_item_15" id="summary_row_${rowId}" regid="1" stypeid="15" rtype="summary" rowid="${rowId}" vid="253" sid="${sid}" kashrut="0">
   <div class="title"><b>${title}</b></div><div class="kashrut">&nbsp;</div><div class="address phone-hide">הרצל ${rowId}, חיפה&nbsp;</div><div class="phones phone-hide">04-1111111&nbsp;</div>
   <div class="website phone-hide"><a href="http://x.example/" class="grid_website">&nbsp;</a></div></div><div class="details supplier_item_15" id="info_row_${rowId}" rtype="info"></div>`
const PAGE = (titles: string[]) => `<div id="supplier_header_15"><div class="title">בתי קפה</div></div>${titles.map((t, i) => row(String(i + 1), String(10 + i), t)).join('')}`
const pane = (description: string, notes = '') => `<div><table><tr><td style="width:1px;"><img src="/img/x.jpg"/></td><td style="color:#777;">
  ${description}
 </td></tr></table></div>${notes ? `<div class="bold" style="x">הערות</div><div style="y">${notes}</div>` : ''}`
const infosOf = (descs: string[]) => new Map<string, SupplierInfo>(descs.map((d, i) => [String(10 + i), parseSupplierInfo(pane(d))]))
const groupOf = (titles: string[], descs: string[]) => groupListing(parseListingRows(PAGE(titles)), parseListingSections(PAGE(titles)), infosOf(descs)).brands

const LONG = (n: number) => `${'מקום נעים עם אווירה משפחתית. '.repeat(14)}סניף ${n}.`

describe('the venue description is read from the pane, exactly, and apart from the terms', () => {
  it('takes the grey cell, keeps paragraph breaks and never the notes box', () => {
    const info = parseSupplierInfo(pane('שורה ראשונה&nbsp;<br />\nשורה שנייה &quot;ציטוט&quot;', '- ללא כפל מבצעים.'))
    expect(info.description).toBe('שורה ראשונה\nשורה שנייה "ציטוט"')
    expect(info.notes).toEqual(['ללא כפל מבצעים.'])
    expect(parseSupplierInfo('<div>no cell</div>').description).toBe('')
    expect(cleanDescription('  a   b \r\n\n\n\n c ')).toBe('a b\n\nc')
  })
})

describe('one text per branch, or one text for the business, never a guess', () => {
  it('Bleecker Bakery: every branch differs, so no business description; each branch keeps its own full text (no cut at 160 characters)', () => {
    const brands = groupOf(['בליקר בייקרי חיפה', 'בליקר בייקרי עכו', 'בליקר בייקרי פתח תקווה'], [LONG(1), LONG(2), LONG(3)])
    const branches = brands.flatMap((b) => b.branches)
    expect(branches.map((b) => b.note)).toEqual([LONG(1), LONG(2), LONG(3)])
    expect(LONG(1).length).toBeGreaterThan(300)
    const settled = settleDescriptions(branches)
    expect(settled.description).toBe('')
    expect(settled.notes).toEqual([LONG(1), LONG(2), LONG(3)])
  })
  it('a tie is not a majority: two texts of two rows each leave every branch with its own text', () => {
    const settled = settleDescriptions([{ note: LONG(1) }, { note: LONG(2) }, { note: LONG(1) }, { note: LONG(2) }])
    expect(settled.description).toBe('')
    expect(settled.notes).toEqual([LONG(1), LONG(2), LONG(1), LONG(2)])
  })
  it('4Chef: the chain text most branches print is the business description, once; only the Tel Aviv outlier keeps its full own text', () => {
    const chain = LONG(4)
    const tlv = LONG(9)
    const branches = groupOf(['4Chef - הרצליה', '4Chef - הוד השרון', '4Chef - תל אביב', '4Chef - מודיעין', '4Chef - אשדוד'], [chain, chain, tlv, `${chain}  `, chain]).flatMap((b) => b.branches)
    const settled = settleDescriptions(branches)
    expect(settled.checked).toBe(true)
    expect(settled.description).toBe(chain)
    expect(settled.notes).toEqual(['', '', tlv, '', ''])
  })
  it('whitespace differences do not split a majority, and rows that print nothing do not count against it', () => {
    const settled = settleDescriptions([{ note: 'אבג דהו' }, { note: 'אבג   דהו\n' }, { note: '' }, { note: 'אחר לגמרי' }, {}])
    expect(settled.description).toBe('אבג דהו')
    expect(settled.notes).toEqual(['', '', '', 'אחר לגמרי', ''])
  })
  it('Max Brenner: the same text in every row is the business description, shown once, and no branch repeats it', () => {
    const branches = groupOf(['מקס ברנר חיפה', 'מקס ברנר עכו', 'מקס ברנר אילת'], [LONG(7), LONG(7), LONG(7)]).flatMap((b) => b.branches)
    const settled = settleDescriptions(branches)
    expect(settled.description).toBe(LONG(7))
    expect(settled.notes.every((n) => n === '')).toBe(true)
  })
  it('a text that differs by one letter is not "the same", even when another row prints nothing', () => {
    expect(settleDescriptions([{ note: 'אבג' }, { note: 'אבד' }]).description).toBe('')
    const mixed = settleDescriptions([{ note: 'אבג' }, { note: 'אבד' }, { note: '' }])
    expect(mixed.description).toBe('')
    expect(mixed.notes).toEqual(['אבג', 'אבד', ''])
  })
  it('4Chef: one row prints the chain text and the others print nothing, so it is the chain description, once', () => {
    const settled = settleDescriptions([{ note: LONG(3) }, { note: '' }, { note: '' }, {}])
    expect(settled).toMatchObject({ checked: true, description: LONG(3) })
    expect(settled.notes.every((n) => n === '')).toBe(true)
  })
  it('a single venue shows its text as the description; a catalogue built without panes changes nothing', () => {
    expect(settleDescriptions([{ note: 'חנל\'ה קופי בר' }])).toMatchObject({ checked: true, description: 'חנל\'ה קופי בר', notes: [''] })
    expect(settleDescriptions([{}, {}])).toMatchObject({ checked: false })
  })
  it('the description never enters the redemption terms', () => {
    const [brand] = groupOf(['חנל\'ה'], ['חנל\'ה קופי בר הוא בר קפה'])
    expect(brand!.restrictions).toEqual([])
  })
})

// A translator that "translates" by wrapping the text, keeping every name it was given.
const fake = (calls: { lang: string; texts: string[] }[], mangle?: (text: string) => string): Translator => ({
  detect: async () => 'he',
  translate: async (texts, lang) => { calls.push({ lang, texts }); return texts.map((t) => (mangle ? mangle(t) : `[${lang}] ${t}`)) },
})

describe('names are protected through translation', () => {
  it('writes each known name in the target language before translating, in all four languages', () => {
    const text = 'חנל\'ה היא בר קפה בראשון לציון, ומקס ברנר בנמל תל אביב, ואצה - סושי בר בחולון, והדרל\'ה ליד מחנה יהודה.'
    const en = protect(text, 'en')
    expect(en.text).toContain('Chanale')
    expect(en.text).toContain('Max Brenner')
    expect(en.text).toContain('Atza Sushi Bar')
    expect(en.text).toContain('Haderale')
    expect(en.text).toContain('Mahane Yehuda')
    expect(en.text).toContain('Rishon LeZion')
    expect(protect(text, 'ru').text).toContain('Макс Бреннер')
    expect(protect(text, 'fr').text).toContain('Max Brenner')
    expect(protect(text, 'es').text).toContain('Mahane Yehuda')
    expect(en.required).toEqual(expect.arrayContaining(['Chanale', 'Max Brenner']))
  })
  it('a prefix letter stays attached with a hyphen (בחולון)', () => {
    expect(protect('בחולון', 'en').text).toBe('ב-Holon')
  })
  it('an unknown name in a name position stays in Hebrew and is reported; a loanword is left to the translator', () => {
    const p = protect('רשת פלוני\'ה נפתחה, עם סנדוויצ\'ים.', 'en')
    expect(p.unmapped).toEqual(["פלוני'ה"])
    expect(p.required).toContain("פלוני'ה")
    expect(protect('סנדוויצ\'ים טובים', 'en').unmapped).toEqual([])
  })
  it('a result missing a protected name is dropped (the page shows the Hebrew), a good one is kept', async () => {
    const calls: { lang: string; texts: string[] }[] = []
    const report = { unmapped: new Set<string>(), failed: [] as { lang: string; text: string }[] }
    const ok = await protectedTranslator(fake(calls), report).translate(['מקס ברנר בחולון'], 'en', 'he')
    expect(ok[0]).toContain('Max Brenner')
    const bad = await protectedTranslator(fake(calls, () => 'Chocolate Brenner in town'), report).translate(['מקס ברנר בחולון'], 'en', 'he')
    expect(bad[0]).toBe('')
    expect(report.failed).toHaveLength(1)
    expect(verify('x', { required: [] })).toBe('x')
  })
  it('other targets and sources pass through untouched', async () => {
    const calls: { lang: string; texts: string[] }[] = []
    await protectedTranslator(fake(calls)).translate(['מקס ברנר'], 'de', 'he')
    expect(calls[0]!.texts).toEqual(['מקס ברנר'])
  })
})

describe('translations are cached, and cost nothing on a repeat', () => {
  const notes = [LONG(1), LONG(2)]
  it('translates each note once per language, and a second run sends nothing', async () => {
    const calls: { lang: string; texts: string[] }[] = []
    const first = await translateNotes(notes, undefined, fake(calls))
    expect(calls.map((c) => c.lang).sort()).toEqual(['en', 'es', 'fr', 'ru'])
    expect(first[noteKey(LONG(1))]).toMatchObject({ v: NAME_GLOSSARY_VERSION })
    calls.length = 0
    const second = await translateNotes(notes, first, fake(calls))
    expect(calls).toHaveLength(0)
    expect(second).toEqual(first)
  })
  it('a changed note is sent alone, and a note no longer used is dropped', async () => {
    const calls: { lang: string; texts: string[] }[] = []
    const first = await translateNotes(notes, undefined, fake(calls))
    calls.length = 0
    const next = await translateNotes([LONG(1), 'חדש'], first, fake(calls))
    expect(calls.every((c) => c.texts.length === 1 && c.texts[0] === 'חדש')).toBe(true)
    expect(Object.keys(next)).toHaveLength(2)
    expect(next[noteKey(LONG(2))]).toBeUndefined()
  })
  it('an older name list means the description is translated again; with no translator nothing is sent', async () => {
    const stale = { sourceLang: 'he', fields: { en: { description: { text: 'x', sourceHash: 'h', machine: true }, title: { text: 't', sourceHash: 'h', machine: false } } } }
    const fresh = reusableTranslations(stale, NAME_GLOSSARY_VERSION - 1)
    expect(fresh.fields.en).toEqual({ title: stale.fields.en.title })
    expect(reusableTranslations(stale, NAME_GLOSSARY_VERSION)).toBe(stale)
    expect(await translateNotes(notes, undefined, null)).toEqual({})
    void newReport
  })
})

describe('the branch card and the reader', () => {
  it('parseBranches carries a branch note and its translations, found by the note key', () => {
    const note = 'הטקסט המלא של הסניף'
    const [b] = parseBranches([{ name: 'סניף', city: 'חיפה', address: 'הרצל 1', phone: '', note }], 'x', { [noteKey(note)]: { en: 'The branch text', ru: 'Текст филиала' } })
    expect(b).toMatchObject({ note, noteI18n: { en: 'The branch text', ru: 'Текст филиала' } })
    expect(localizedNote(b!, 'en')).toEqual({ text: 'The branch text', lang: 'en' })
    expect(localizedNote(b!, 'fr')).toEqual({ text: note, lang: 'he' })
    expect(localizedNote({}, 'en').text).toBe('')
  })
  it('both strips show the note with a Read more, in all five languages', () => {
    expect(readFileSync('components/offers/BranchStrip.tsx', 'utf8')).toContain('localizedNote')
    expect(readFileSync('landly-mobile/src/components/BranchStrip.tsx', 'utf8')).toContain('localizedNote')
    const t = readFileSync('lib/i18n/translations.ts', 'utf8')
    expect(t.match(/branch_note_more:/g)).toHaveLength(5)
    expect(t.match(/branch_note_less:/g)).toHaveLength(5)
  })
})

describe('the backfill script', () => {
  it('is dry by default, refuses any project but landly-dev, and counts before it writes', () => {
    const s = readFileSync('scripts/fix-raayonit-descriptions.mts', 'utf8')
    expect(s).toContain("includes('--live')")
    expect(s).toContain("projectId !== 'landly-dev'")
    expect(s).toContain('--allow-prod')
    expect(s.indexOf('if (!live)')).toBeLessThan(s.indexOf('batch.commit()'))
    expect(s).toContain('Names not in the glossary')
    expect(s).not.toMatch(/\.env/)
  })
})

describe('the description card is titled after the business, not the perk', () => {
  it('offer_about_title reads "About the business" in all five languages', async () => {
    const { translations } = await import('@/lib/i18n/translations')
    expect(translations.he.offer_about_title).toBe('על בית העסק')
    expect(translations.en.offer_about_title).toBe('About the business')
    expect(translations.ru.offer_about_title).toBe('О заведении')
    expect(translations.fr.offer_about_title).toBe("À propos de l'établissement")
    expect(translations.es.offer_about_title).toBe('Sobre el negocio')
  })
})
