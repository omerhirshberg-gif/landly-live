import { describe, expect, it } from 'vitest'
import { applyHotelChannel, channelOfNotes, channelPhoneMismatch, isSectionBlurb, notesSayRaayonit } from '@/lib/inventory/raayonitHotelChannel'
import { groupListing, type ListingRow, type ListingSection, type SupplierInfo } from '@/lib/inventory/raayonitListing'
import { finalizeCatalog } from '@/lib/inventory/raayonitSanitize'
import { HOTEL_CAP, inferRedemption, REDEMPTION_LANGS } from '@/lib/inventory/raayonitRedemption'
import { translateAll } from '@/lib/inventory/raayonitCatalogSync'
import { HOTEL_CHANNEL_LABEL_KEYS, normalizeBookingChannel, redemptionCalloutKey } from '@/lib/offers/redemption'
import { parseBranches } from '@/lib/offers/branches'
import { hotelChannelWarnings, type PrintList } from '@/lib/inventory/raayonitPrintList'
import { translations } from '@/lib/i18n/translations'

const BLURB = 'בבתי המלון והארחה יש להיכנס למידע הנוסף בעמודה השמאלית טרם ההזמנה, ישנן מלונות שההזמנות יבוצעו דרך חברת רעיונית בלבד, ובחלק מהמלונות ניתן לממש עד 50% ממחיר העסקה.'
const NOTES = ['ההזמנות יבוצעו דרך חברת רעיונית בלבד ובכפוף לאישור.', 'ניתן לממש עד 50% ממחיר העסקה, היתרה תשולם באחד מאמצעי התשלום המקובלים בבית העסק.', 'הזמנות באמצעות מספר טלפון: 03-9223392 שלוחה 4.']
const HE = /[֐-׿]/

const hotel = (over: Record<string, unknown> = {}) => ({ key: 'k', nameHe: 'מלון', nameEn: '', category: 'Israel and Global Tourism', logoUrl: '', siteUrl: '', restrictions: [], methods: [], branches: [{ name: 'a', address: 'x', phone: '' }], ...over }) as Parameters<typeof applyHotelChannel>[0]

describe('hotel booking channel from the venue\'s own notes', () => {
  it('a "הערות" box that names Raayonit or its line is the Raayonit channel; no box is direct', () => {
    expect(channelOfNotes(NOTES)).toBe('raayonit')
    expect(channelOfNotes(['הזמנות באמצעות מספר טלפון: 03-9223392 שלוחה 4.'])).toBe('raayonit')
    expect(channelOfNotes([])).toBe('direct')
  })
  it('the section-wide blurb never decides a venue\'s channel', () => {
    expect(isSectionBlurb(BLURB)).toBe(true)
    expect(notesSayRaayonit([BLURB])).toBe(false)
    expect(channelOfNotes([BLURB])).toBe('direct')
  })
  it('drops the blurb from a venue\'s terms and sets the channel on the brand and its branches', () => {
    const direct = applyHotelChannel(hotel({ restrictions: [BLURB] }))
    expect(direct.restrictions).toEqual([])
    expect(direct.bookingChannel).toBe('direct')
    expect(direct.branches[0]!.bookingChannel).toBe('direct')
    const via = applyHotelChannel(hotel({ restrictions: [BLURB, ...NOTES] }))
    expect(via.restrictions).toEqual(NOTES)
    expect(via.bookingChannel).toBe('raayonit')
  })
  it('keeps each branch\'s own channel and calls the brand mixed when they differ; idempotent; other categories untouched', () => {
    const mixed = applyHotelChannel(hotel({ restrictions: NOTES, branches: [{ name: 'a', address: '1', phone: '', bookingChannel: 'raayonit' }, { name: 'b', address: '2', phone: '', bookingChannel: 'direct' }] }))
    expect(mixed.bookingChannel).toBe('mixed')
    expect(mixed.branches.map((b) => b.bookingChannel)).toEqual(['raayonit', 'direct'])
    expect(applyHotelChannel(mixed)).toEqual(mixed)
    const cafe = hotel({ category: 'Restaurants and Cafes', restrictions: [BLURB] })
    expect(applyHotelChannel(cafe)).toBe(cafe)
  })
  it('finalizeCatalog applies it', () => {
    const [b] = finalizeCatalog([hotel({ restrictions: [BLURB] })])
    expect(b!.bookingChannel).toBe('direct')
    expect(b!.restrictions).toEqual([])
  })
  it('warns when a direct venue is printed with the Raayonit line, never the other way round', () => {
    expect(channelPhoneMismatch({ nameHe: 'מלון', bookingChannel: 'direct' }, ['03-9223392'])).toContain('מלון')
    expect(channelPhoneMismatch({ nameHe: 'מלון', bookingChannel: 'direct' }, ['04-1234567'])).toBeNull()
    expect(channelPhoneMismatch({ nameHe: 'מלון', bookingChannel: 'raayonit' }, ['04-1234567'])).toBeNull()
  })
})

describe('the hotels listing reads each row\'s pane', () => {
  const sections: ListingSection[] = [{ id: '78', title: 'בתי מלון', description: BLURB }]
  const row = (sid: string, title: string): ListingRow => ({ rowId: sid, sid, sectionId: '78', regionId: '1', title, address: 'רחוב 1, חיפה', phone: '', website: '', kosher: false })
  const info = (notes: string[]): SupplierInfo => ({ image: '', notes, text: '' })
  it('sets the channel per row from its notes box and keeps the section blurb out of the terms', () => {
    const { brands } = groupListing([row('1', 'הבקתות של סיון'), row('2', 'מלון נס עמים'), row('3', 'לאונרדו פלאזה חיפה')], sections, new Map([['1', info([])], ['2', info([])], ['3', info(NOTES)]]))
    const by = (n: string) => brands.find((b) => b.nameHe.includes(n))!
    expect(by('סיון').restrictions).toEqual([])
    expect(by('סיון').branches[0]!.bookingChannel).toBe('direct')
    expect(by('נס עמים').branches[0]!.bookingChannel).toBe('direct')
    expect(by('לאונרדו').branches[0]!.bookingChannel).toBe('raayonit')
    expect(by('לאונרדו').restrictions).toEqual(NOTES)
  })
  it('reads no channel for a row whose pane was not fetched', () => {
    const { brands } = groupListing([row('1', 'הבקתות של סיון')], sections, new Map())
    expect(brands[0]!.branches[0]!.bookingChannel).toBeUndefined()
  })
})

describe('the redemption plan per channel', () => {
  const plan = (restrictions: string[], bookingChannel?: 'raayonit' | 'direct' | 'mixed') => inferRedemption({ nameHe: 'מלון', nameEn: '', category: 'Israel and Global Tourism', restrictions, methods: [], bookingChannel })
  it('Raayonit channel: advance booking through the call centre, in every language, 50% only when the venue states it', () => {
    const p = plan(NOTES)
    expect(p.kind).toBe('hotel_raayonit')
    expect(p.method).toBe('advance_booking')
    for (const l of REDEMPTION_LANGS) { expect(p.instructions[l]).toContain('03-9223392'); expect(p.instructions[l]).toContain(HOTEL_CAP[l]) }
    expect(plan([NOTES[0]!, NOTES[2]!]).instructions.en).not.toContain('50%')
  })
  it('direct channel: the venue\'s own phone, no Raayonit line or 50% hint', () => {
    const p = plan([BLURB])
    expect(p.kind).toBe('hotel_direct')
    expect(p.method).toBe('phone_booking')
    for (const l of REDEMPTION_LANGS) { expect(p.instructions[l]).not.toContain('03-9223392'); expect(p.instructions[l]).not.toContain('50%') }
    expect(p.instructions.en).toContain('book directly')
  })
  it('mixed brand: a neutral plan that points to each branch', () => {
    const p = plan(NOTES, 'mixed')
    expect(p.kind).toBe('hotel_mixed')
    expect(p.instructions.en).toContain('each branch')
  })
  it('every language has wording, and Hebrew letters stay out of the other languages', () => {
    for (const c of ['raayonit', 'direct', 'mixed'] as const) for (const l of REDEMPTION_LANGS) {
      const text = plan(NOTES, c).instructions[l]
      expect(text.trim()).not.toBe('')
      if (l !== 'he') expect(HE.test(text)).toBe(false)
    }
  })
})

describe('terms translation', () => {
  const lines = ['ההזמנות יבוצעו דרך חברת רעיונית בלבד ובכפוף לאישור.']
  it('reuses translated lines when no translator is wired, so a run without one never wipes them', async () => {
    const cache = { 'en|ההזמנות יבוצעו דרך חברת Raayonit בלבד ובכפוף לאישור.': 'Bookings only through Raayonit, subject to approval.' }
    const out = await translateAll(lines, null, cache)
    expect(out.en.get(lines[0]!)).toBe('Bookings only through Raayonit, subject to approval.')
    expect(out.ru.has(lines[0]!)).toBe(false)
  })
  it('never accepts Hebrew as a translation', async () => {
    const out = await translateAll(lines, async (texts) => texts, {})
    expect(out.en.size).toBe(0)
  })
  it('translates only what the cache lacks', async () => {
    const asked: string[][] = []
    const out = await translateAll(lines, async (texts, lang) => { asked.push(texts); return texts.map(() => `T-${lang}`) }, {})
    expect(out.fr.get(lines[0]!)).toBe('T-fr')
    expect(asked).toHaveLength(4)
  })
})

describe('offer fields and labels', () => {
  it('normalizes the channel and parses the branch channel', () => {
    expect(normalizeBookingChannel('direct')).toBe('direct')
    expect(normalizeBookingChannel('x')).toBeUndefined()
    expect(parseBranches([{ name: 'a', bookingChannel: 'direct' }, { name: 'b', bookingChannel: 'x' }]).map((b) => b.bookingChannel)).toEqual(['direct', undefined])
  })
  it('titles the callout by channel, else by method', () => {
    expect(redemptionCalloutKey('advance_booking', 'direct')).toBe('redeem_channel_hotel_direct')
    // A hotel with no channel stored: 'advance_booking' is the Raayonit-booked method.
    expect(redemptionCalloutKey('advance_booking')).toBe('redeem_channel_hotel_raayonit')
    expect(redemptionCalloutKey('phone_booking')).toBe('redeem_method_phone_booking')
  })
  it('has the channel labels in all five languages', () => {
    for (const lang of ['he', 'en', 'ru', 'fr', 'es'] as const) {
      const dict = translations[lang] as Record<string, string>
      for (const key of [...Object.values(HOTEL_CHANNEL_LABEL_KEYS), 'branch_book_raayonit', 'branch_book_direct']) expect(dict[key], `${lang}.${key}`).toBeTruthy()
    }
  })
})

describe('print list cross-check', () => {
  const list: PrintList = { rows: [{ section: 'בתי מלון והארחה', category: 'hotels', name: 'מלון הדגמה', location: 'חיפה', phone: '03-9223392' }, { section: 'בתי מלון והארחה', category: 'hotels', name: 'צימר הדגמה', location: 'גליל', phone: '04-6000000' }], sections: [] }
  it('flags a direct venue printed with the Raayonit line, and nothing else', () => {
    const out = hotelChannelWarnings(list, [{ key: 'a', nameHe: 'מלון הדגמה', bookingChannel: 'direct' }, { key: 'b', nameHe: 'צימר הדגמה', bookingChannel: 'direct' }])
    expect(out).toHaveLength(1)
    expect(out[0]).toContain('מלון הדגמה')
    expect(hotelChannelWarnings(list, [{ key: 'a', nameHe: 'מלון הדגמה', bookingChannel: 'raayonit' }])).toEqual([])
  })
})

describe('numbers in instructions', () => {
  it('splits phone numbers and percentages out as runs, and joins the hyphen so a number never breaks', async () => {
    const { splitNumbers, isolateNumbersNoBreak } = await import('@/lib/inventory/raayonitRedemption')
    expect(splitNumbers('Call 03-9223392 ext. 4 for 50%')).toEqual([{ text: 'Call ', number: false }, { text: '03-9223392', number: true }, { text: ' ext. 4 for ', number: false }, { text: '50%', number: true }])
    expect(isolateNumbersNoBreak('03-9223392')).toBe('⁦03-⁠9223392⁩')
  })
})

describe('outer chain cards say how a hotel books, like its own page', () => {
  const hotelOffer = (name: string, bookingChannel: 'raayonit' | 'direct' | 'mixed') => ({ id: name, data: { fulfillmentType: 'raayonit_pool', brandName: name, chainsCount: 1, redemptionMethod: bookingChannel === 'direct' ? 'phone_booking' : 'advance_booking', bookingChannel } })
  it('withLiveBrandIndex carries each brand\'s channel onto the multi-chain card\'s index', async () => {
    const { withLiveBrandIndex } = await import('@/lib/offers/availability')
    const { parseBrandIndex } = await import('@/lib/offers/branches')
    const out = withLiveBrandIndex([hotelOffer('Brown', 'raayonit'), hotelOffer('Leonardo', 'raayonit'), hotelOffer('שלה ביער', 'direct'), hotelOffer('Fiori 41', 'direct'), { id: 'cafe', data: { fulfillmentType: 'raayonit_pool', brandName: 'Cafe' } }, { id: 'multi', data: { fulfillmentType: 'raayonit_pool', perkScope: 'multi_chain' } }])
    const index = out.at(-1)!.data.brandIndex as { name: string; bookingChannel?: string }[]
    const by = (n: string) => index.find((b) => b.name === n)
    expect(by('Brown')?.bookingChannel).toBe('raayonit')
    expect(by('Leonardo')?.bookingChannel).toBe('raayonit')
    expect(by('שלה ביער')?.bookingChannel).toBe('direct')
    expect(by('Fiori 41')?.bookingChannel).toBe('direct')
    expect(by('Cafe')?.bookingChannel).toBeUndefined()
    expect(parseBrandIndex(index.map((b) => ({ offerId: b.name, ...b, logoUrl: '' }))).find((b) => b.name === 'Brown')?.bookingChannel).toBe('raayonit')
  })
  it('a hotel card\'s label is the channel label in all five languages, the same text its own page shows; other venues keep their badge', async () => {
    const { redemptionLabelKey } = await import('@/lib/offers/raayonitRegions')
    const text = (lang: 'he' | 'en' | 'ru' | 'fr' | 'es', o: Parameters<typeof redemptionLabelKey>[0]) => (translations[lang] as Record<string, string>)[redemptionLabelKey(o)]
    const raay = { redemptionMethod: 'advance_booking' as const, bookingChannel: 'raayonit' as const }
    const direct = { redemptionMethod: 'phone_booking' as const, bookingChannel: 'direct' as const }
    const mixed = { redemptionMethod: 'advance_booking' as const, bookingChannel: 'mixed' as const }
    expect(text('en', raay)).toBe('Book via Raayonit')
    expect(text('he', raay)).toBe('הזמנה דרך רעיונית')
    expect(text('en', direct)).toBe('Book via the hotel')
    expect(text('he', direct)).toBe('הזמנה דרך המלון')
    expect(text('en', mixed)).toBe('Booking varies by property')
    expect(text('he', mixed)).toBe('הזמנה לפי סניף')
    for (const lang of ['ru', 'fr', 'es'] as const) for (const o of [raay, direct, mixed]) expect(text(lang, o)).toBeTruthy()
    // The inner page's callout uses the same keys.
    for (const c of ['raayonit', 'direct', 'mixed'] as const) expect(redemptionLabelKey({ redemptionMethod: 'advance_booking', bookingChannel: c })).toBe(redemptionCalloutKey('advance_booking', c))
    // Non-hotels keep their accurate label.
    expect(text('en', { redemptionMethod: 'phone_booking' })).toBe('By phone')
    expect(text('en', { redemptionMethod: 'in_store' })).toBe('In-store')
    expect(text('en', { redemptionMethod: 'online' })).toBe('Online')
  })
  it('says it shorter on a card, and only for hotels', async () => {
    const { redemptionCardLabelKey } = await import('@/lib/offers/raayonitRegions')
    for (const [c, en] of [['raayonit', 'Via Raayonit'], ['direct', 'Via hotel'], ['mixed', 'Varies by hotel']] as const) {
      const key = redemptionCardLabelKey({ redemptionMethod: 'advance_booking', bookingChannel: c })
      expect((translations.en as Record<string, string>)[key]).toBe(en)
      for (const lang of ['he', 'ru', 'fr', 'es'] as const) expect((translations[lang] as Record<string, string>)[key]).toBeTruthy()
    }
    expect(redemptionCardLabelKey({ redemptionMethod: 'phone_booking' } as never)).toBe('raayonit_badge_phone')
  })
  it('both platforms\' venue tiles render it', async () => {
    const { readFileSync } = await import('node:fs')
    for (const f of ['components/raayonit/ChainTile.tsx', 'landly-mobile/src/components/ChainTile.tsx']) expect(readFileSync(f, 'utf8')).toContain('redemptionCardLabelKey(offer)')
  })
})
