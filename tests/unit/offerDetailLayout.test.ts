import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { chainLayout } from '@/lib/offers/chainLayout'
import { translations } from '@/lib/i18n/translations'

const read = (p: string) => readFileSync(p, 'utf8')

describe('chain offer page: one card order on every offer', () => {
  it('both the store list and "About the business": a balanced pair, above the full-width redeem card (Mr Pretzels, Emek Museum, 4Chef, Max Brenner)', () => {
    expect(chainLayout({ hasList: true, hasAbout: true, hasTerms: false })).toEqual({ info: 'pair', order: ['list', 'about', 'redeem'], redeem: 'steps' })
    expect(chainLayout({ hasList: true, hasAbout: true, hasTerms: true })).toEqual({ info: 'pair', order: ['list', 'about', 'redeem'], redeem: 'split' })
  })
  it('only one of the two: it spans the whole row, with no empty side column (Bleecker Bakery: branches only; a single venue: description only)', () => {
    expect(chainLayout({ hasList: true, hasAbout: false, hasTerms: false })).toMatchObject({ info: 'list', order: ['list', 'redeem'] })
    expect(chainLayout({ hasList: false, hasAbout: true, hasTerms: true })).toMatchObject({ info: 'about', order: ['about', 'redeem'] })
  })
  it('neither: no info row at all, only the redeem card (Mega Sport, a nationwide chain with no description)', () => {
    expect(chainLayout({ hasList: false, hasAbout: false, hasTerms: true })).toEqual({ info: 'none', order: ['redeem'], redeem: 'split' })
    expect(chainLayout({ hasList: false, hasAbout: false, hasTerms: false })).toEqual({ info: 'none', order: ['redeem'], redeem: 'steps' })
  })
  it('the redeem card is always last and splits steps | terms only when there are terms', () => {
    for (const hasList of [true, false]) for (const hasAbout of [true, false]) for (const hasTerms of [true, false]) {
      const l = chainLayout({ hasList, hasAbout, hasTerms })
      expect(l.order[l.order.length - 1]).toBe('redeem')
      expect(l.redeem).toBe(hasTerms ? 'split' : 'steps')
    }
  })
  it('the section titles exist in Hebrew and English and the about card is titled after the business', () => {
    expect(translations.he.offer_about_title).toBe('על בית העסק')
    expect(translations.en.offer_about_title).toBe('About the business')
    expect(translations.he.perk_stores_title).toBeTruthy()
    expect(translations.en.perk_stores_title).toBeTruthy()
    expect(translations.he.redeem_how_title).toBeTruthy()
    expect(translations.en.redeem_how_title).toBeTruthy()
    expect(translations.he.voucher_redemption_terms_label).toBeTruthy()
    expect(translations.en.voucher_redemption_terms_label).toBeTruthy()
  })
})

describe('web and native render that order', () => {
  const web = read('components/offers/ChainOfferView.tsx')
  const native = read('landly-mobile/src/components/ChainOfferView.tsx')
  it('web: the store list and the about card share one row (a pair only from lg), then a split HowToRedeem, full width', () => {
    const list = web.indexOf('id="chain-branches-title"')
    const about = web.indexOf('id="chain-about-title"')
    const redeem = web.indexOf('<HowToRedeem')
    expect(list).toBeGreaterThan(0)
    expect(about).toBeGreaterThan(list)
    expect(redeem).toBeGreaterThan(about)
    expect(web).toContain("lg:grid lg:grid-cols-2 lg:items-stretch")
    expect(web).toContain('variant="split"')
    expect(web).toContain('chainLayout(')
    expect(native).toContain('chainLayout(')
    expect(web).not.toContain('lg:col-span-7')
    expect(web).not.toContain('<aside')
  })
  it('native: the same order, the pair only from 600pt, the redeem card split whenever there are terms', () => {
    const pair = native.indexOf("layout.info === 'pair' && wide")
    const redeem = native.indexOf('{redeem}')
    expect(pair).toBeGreaterThan(0)
    expect(redeem).toBeGreaterThan(pair)
    expect(native).toContain("const split = wide && layout.redeem === 'split'")
    expect(native).toContain("alignItems: 'stretch'")
  })
  it('the steps-only redeem card is not narrowed, so it spans the card', () => {
    expect(read('components/offers/HowToRedeem.tsx')).not.toContain("'max-w-2xl'")
  })
})
