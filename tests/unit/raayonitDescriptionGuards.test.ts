import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { protect, verify } from '@/lib/translate/protectNames'
import { buildOfferTranslations, hashSource, type Translator } from '@/lib/translate/offerTranslations'
import { hebrewOnlyDescriptionLangs, isRaayonitCard, reviewedDescriptionOverrides, translatorForOffer } from '@/lib/inventory/raayonitDescriptionTranslate'
import { keptDescriptionSource } from '@/lib/inventory/raayonitCatalogSync'
import { localizeText, showsMachineTranslation } from '@/lib/i18n/contentTranslation'
import { parseOfferTranslations } from '@/lib/offers/offerText'

// Avazi Tel Aviv's "About the business" text (Raayonit), the case that showed Hebrew in every language.
const HE = 'בשנת 1970 נוסדה מסעדת יהודה אווזי בשכונת התקווה. גם היום, בכל מסעדה ברשת מסעדות אווזי, נשמרת המסורת המיוחדת של שכונת התקווה.'
const EN = "Yehuda Avazi's restaurant opened in 1970 in the Hatikva Quarter. Today every restaurant in the Avazi chain keeps the Hatikva Quarter's tradition alive."
const LITERAL = 'Yehuda Geese restaurant was founded in 1970 in the Hope neighbourhood. Today, in every restaurant of the Geese chain, the tradition of the Hope neighbourhood is kept.'
const HASH = hashSource(HE)
const fake = (reply: string): Translator => ({ detect: async () => 'he', translate: vi.fn(async (texts: string[]) => texts.map(() => reply)) })
const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')

describe('the description glossary protects Avazi and Hatikva', () => {
  it('requires both names in every language, so a literal "geese" / "hope" translation is rejected', () => {
    expect(protect(HE, 'en').required).toEqual(expect.arrayContaining(['Avazi', 'Hatikva']))
    expect(protect(HE, 'ru').required).toEqual(expect.arrayContaining(['Авази', 'ха-Тиква']))
    expect(verify(LITERAL, protect(HE, 'en'))).toBeNull()
    expect(verify(EN, protect(HE, 'en'))).toBe(EN)
  })
})

describe('"Translate missing" translates a Raayonit card the way the sync does', () => {
  it('sends a Raayonit card through the name-protecting translator, and any other offer through the plain one', async () => {
    expect(isRaayonitCard({ fulfillmentType: 'raayonit_pool' })).toBe(true)
    expect(isRaayonitCard({ source: 'raayonit-sync' })).toBe(true)
    expect(isRaayonitCard({ fulfillmentType: 'landly_direct' })).toBe(false)
    // A result that lost a protected name is dropped (the page keeps the Hebrew) rather than saved as "Yehuda Geese".
    expect(await translatorForOffer({ fulfillmentType: 'raayonit_pool' }, fake(LITERAL)).translate([HE], 'en', 'he')).toEqual([''])
    expect(await translatorForOffer({ fulfillmentType: 'raayonit_pool' }, fake(EN)).translate([HE], 'en', 'he')).toEqual([EN])
    const plain = fake(LITERAL)
    expect(translatorForOffer({ fulfillmentType: 'landly_direct' }, plain)).toBe(plain)
  })
  it('is wired into the admin route', () => {
    const route = read('app/api/admin/offers/translate/route.ts')
    expect(route).toContain('translatorForOffer(data, translator)')
  })
})

describe('a Hebrew-only description is reported, never left silently', () => {
  const entry = (text: string, hash = HASH, machine = true) => ({ description: { text, sourceHash: hash, machine } })
  it('lists the languages that would still show the Hebrew', () => {
    expect(hebrewOnlyDescriptionLangs(HE, null, HASH)).toEqual(['en', 'ru', 'fr', 'es'])
    expect(hebrewOnlyDescriptionLangs(HE, { fields: { en: entry(EN), ru: entry('Авази ха-Тиква'), fr: entry(HE), es: entry('Avazi', 'old') } }, HASH)).toEqual(['fr', 'es'])
    expect(hebrewOnlyDescriptionLangs('', null, HASH)).toEqual([])
  })
  it('is logged by the catalogue sync after its translation step', () => {
    const sync = read('lib/inventory/raayonitCatalogSync.ts')
    expect(sync).toContain('hebrewOnlyDescriptionLangs(w.text.description')
    expect(sync).toMatch(/console\.warn\(`Raayonit card \$\{w\.ref\.id\}.*still Hebrew-only/)
  })
})

describe('a reviewed description survives the sync until its Hebrew changes', () => {
  const stored = { sourceLang: 'he', fields: { en: { description: { text: EN, sourceHash: HASH, machine: false } } } }
  const source = { title: 'תו על — אווזי תל אביב', description: HE, redemptionTerms: '', redemptionInstructions: '' }
  it('passes a reviewed text on as an override while its hash matches', () => {
    expect(reviewedDescriptionOverrides(stored, HASH)).toEqual({ en: { description: EN } })
    expect(reviewedDescriptionOverrides(stored, hashSource(`${HE} חדש`))).toEqual({})
    expect(reviewedDescriptionOverrides({ fields: { en: { description: { text: EN, sourceHash: HASH, machine: true } } } }, HASH)).toEqual({})
  })
  it('keeps it through a save with translation switched off', async () => {
    const built = await buildOfferTranslations(source, parseOfferTranslations(stored), reviewedDescriptionOverrides(stored, HASH) as never, null)
    expect(built.translations?.fields.en?.description).toEqual({ text: EN, sourceHash: HASH, machine: false })
  })
  it('translates against the description the card holds when a write leaves it as it is', () => {
    expect(keptDescriptionSource({ title: 't', description: '' }, { title: 't' }, { description: HE })).toEqual({ title: 't', description: HE })
    expect(keptDescriptionSource({ title: 't', description: 'new' }, { description: 'new' }, { description: HE }).description).toBe('new')
    expect(keptDescriptionSource({ title: 't', description: '' }, { description: '' }, { description: HE }).description).toBe('')
  })
})

describe('every surface shows the reviewed text as the business wrote it', () => {
  const stored = parseOfferTranslations({ sourceLang: 'he', fields: { en: { description: { text: EN, sourceHash: HASH, machine: false } } } })
  it('localizes it with no "translated automatically" line (shared by the app and the website)', () => {
    expect(localizeText(HE, stored, 'en', 'description')).toEqual({ text: EN, lang: 'en', machine: false })
    expect(showsMachineTranslation(stored, 'en', { description: HE })).toBe(false)
    expect(localizeText(HE, stored, 'he', 'description').text).toBe(HE)
  })
  it('reads it through the shared localized content on native and web, single-business and chain pages alike', () => {
    for (const path of ['app/offers/[offerId]/page.tsx', 'landly-mobile/src/app/offer/[offerId].tsx', 'components/offers/ChainOfferView.tsx', 'landly-mobile/src/components/ChainOfferView.tsx']) {
      expect(read(path), path).toContain("content.text('description')")
    }
  })
})
