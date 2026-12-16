import { describe, expect, it } from 'vitest'
import { heroBadgeLogo, heroMedia, heroPhotoFit } from '@/lib/offers/heroMedia'
import { translations } from '@/lib/i18n/translations'

const chain = { fulfillmentType: 'raayonit_pool', perkScope: 'single_business', businessLogoUrl: '' }
const CAPRI = { ...chain, imageUrl: '/images/raayonit-brands/l-10338.jpg', logoKind: 'logo' }

describe('heroMedia: a Raayonit chain', () => {
  it('Capri is its own logo, whatever the bitmap measures, and gets no second logo in the corner', () => {
    for (const size of [null, { width: 447, height: 447 }, { width: 1600, height: 1000 }]) {
      const media = heroMedia(CAPRI, size)
      expect(media).toEqual({ kind: 'logo', src: CAPRI.imageUrl })
      expect(heroBadgeLogo(CAPRI, media)).toBeNull()
    }
  })
  it('a landscape photo fills the frame', () => {
    expect(heroMedia({ ...chain, imageUrl: '/p.jpg', logoKind: 'photo' }, { width: 720, height: 480 })).toEqual({ kind: 'photo', src: '/p.jpg', fit: 'cover' })
  })
  it.each([[600, 600], [500, 720], [720, 300]])('a %ix%i photo is shown whole', (width, height) => {
    expect(heroMedia({ ...chain, imageUrl: '/p.jpg', logoKind: 'photo' }, { width, height })).toMatchObject({ kind: 'photo', fit: 'contain' })
  })
  it('no image, or the stored fallback mark, is the business name and never the Raayonit logo', () => {
    expect(heroMedia({ ...chain, imageUrl: '', logoKind: 'fallback' })).toEqual({ kind: 'name' })
    expect(heroMedia({ ...chain, imageUrl: '/images/mark.png', logoKind: 'fallback' })).toEqual({ kind: 'name' })
  })
  it('a picture that fails to load falls through to the name', () => {
    expect(heroMedia(CAPRI, null, [CAPRI.imageUrl])).toEqual({ kind: 'name' })
  })
  it('the multi-chain pass with no picture keeps its issuer mark', () => {
    expect(heroMedia({ ...chain, perkScope: 'multi_chain', imageUrl: '' })).toEqual({ kind: 'issuer' })
  })
})

describe('heroMedia: a regular perk', () => {
  const logo = 'https://cdn.example/nadi.png'
  const photo = 'https://cdn.example/deal.jpg'
  it('a photo plus a separate logo gets the corner badge', () => {
    const offer = { imageUrl: photo, businessLogoUrl: logo }
    const media = heroMedia(offer, { width: 1600, height: 1000 })
    expect(media).toEqual({ kind: 'photo', src: photo, fit: 'cover' })
    expect(heroBadgeLogo(offer, media)).toBe(logo)
  })
  it('a photo with no logo, or whose logo is the photo itself, gets none', () => {
    for (const businessLogoUrl of ['', photo]) {
      const offer = { imageUrl: photo, businessLogoUrl }
      expect(heroBadgeLogo(offer, heroMedia(offer, { width: 1600, height: 1000 }))).toBeNull()
    }
  })
  it('an image that is really a logo is the logo hero', () => {
    expect(heroMedia({ imageUrl: 'https://cdn.example/brand-logo.png' })).toMatchObject({ kind: 'logo' })
    expect(heroMedia({ imageUrl: photo }, { width: 400, height: 400 })).toMatchObject({ kind: 'logo' })
  })
  it('no photo falls back to the business logo, then to the name', () => {
    expect(heroMedia({ imageUrl: '', businessLogoUrl: logo })).toEqual({ kind: 'logo', src: logo })
    expect(heroMedia({ imageUrl: photo, businessLogoUrl: logo }, null, [photo])).toEqual({ kind: 'logo', src: logo })
    expect(heroMedia({ imageUrl: photo, businessLogoUrl: logo }, null, [photo, logo])).toEqual({ kind: 'name' })
  })
  it('logoKind means nothing outside Raayonit', () => {
    expect(heroMedia({ imageUrl: '', businessLogoUrl: logo, logoKind: 'fallback' })).toEqual({ kind: 'logo', src: logo })
  })
  it('an unmeasured photo starts as cover', () => {
    expect(heroPhotoFit(null)).toBe('cover')
  })
})

describe('share copy', () => {
  it.each(['en', 'he', 'ru', 'fr', 'es'] as const)('exists in %s', (lang) => {
    expect(translations[lang].offer_share).toBeTruthy()
    expect(translations[lang].offer_link_copied).toBeTruthy()
  })
})
