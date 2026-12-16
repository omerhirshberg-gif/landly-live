// What an offer page's hero shows, decided once for the website (components/offers/OfferHero.tsx) and the Expo app
// (landly-mobile/src/components/OfferHero.tsx). Only the business's own visual assets: a photo, its logo, or, with neither,
// its name in type. Never a category panel or a stock picture. Pure.
import { perkImageFit } from './imageFit'

export type HeroMedia =
  /** A photograph. `cover` fills the frame; `contain` shows a square, tall or very wide one whole over a soft blur of itself. */
  | { kind: 'photo'; src: string; fit: 'cover' | 'contain' }
  /** The business's logo, whole and centred over a faint mirror of itself. */
  | { kind: 'logo'; src: string }
  /** The multi-chain pass belongs to no single business: its own mark is the issuer's. */
  | { kind: 'issuer' }
  /** No usable picture: the business's name on a neutral surface. */
  | { kind: 'name' }

export type HeroOffer = {
  fulfillmentType?: string
  perkScope?: string
  imageUrl?: string
  businessLogoUrl?: string
  logoKind?: string
}

type Size = { width: number; height: number } | null

/** A photo fills the frame between these ratios (width / height); outside them a 4:3 crop would cut too much away. */
export const HERO_COVER_MIN_RATIO = 1.2
export const HERO_COVER_MAX_RATIO = 1.9

export function heroPhotoFit(size: Size): 'cover' | 'contain' {
  if (!size || size.width <= 0 || size.height <= 0) return 'cover'
  const ratio = size.width / size.height
  return ratio >= HERO_COVER_MIN_RATIO && ratio <= HERO_COVER_MAX_RATIO ? 'cover' : 'contain'
}

/** `size` is the offer image's own size once it has loaded; `failed` holds the links that did not load. */
export function heroMedia(offer: HeroOffer, size: Size = null, failed: readonly string[] = []): HeroMedia {
  const raayonit = offer.fulfillmentType === 'raayonit_pool'
  const image = (offer.imageUrl ?? '').trim()
  const logo = (offer.businessLogoUrl ?? '').trim()
  const kind = raayonit ? offer.logoKind : undefined

  if (image && !failed.includes(image) && kind !== 'fallback') {
    if (kind === 'logo') return { kind: 'logo', src: image }
    if (kind === 'photo' || raayonit) return { kind: 'photo', src: image, fit: heroPhotoFit(size) }
    // An admin-pasted link says nothing about itself: its name and, once loaded, its size tell a logo from a photo.
    if (perkImageFit(image, size) === 'contain') return { kind: 'logo', src: image }
    return { kind: 'photo', src: image, fit: heroPhotoFit(size) }
  }
  if (raayonit && offer.perkScope === 'multi_chain') return { kind: 'issuer' }
  if (logo && !failed.includes(logo) && kind !== 'fallback') return { kind: 'logo', src: logo }
  return { kind: 'name' }
}

/** The corner badge's logo: only beside a photo, and only a logo that is not that photo, so a logo never shows twice. */
export function heroBadgeLogo(offer: HeroOffer, media: HeroMedia): string | null {
  const logo = (offer.businessLogoUrl ?? '').trim()
  return media.kind === 'photo' && logo && logo !== media.src ? logo : null
}
