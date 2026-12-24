// The slides of Home's Raayonit Card banner (web: components/perks/RaayonitBanner.tsx, native: landly-mobile/src/components/RaayonitBanner.tsx).
// Each leads with a benefit, over its own wide photo (public/images/raayonit-banner, the same files in landly-mobile/assets/raayonit-banner; licences in
// docs/IMAGE_LICENSES.md), and opens the Raayonit tab.
export const BANNER_SLIDES = [
  { key: 'chains_banner_1', photo: 'dining' },
  { key: 'chains_banner_2', photo: 'spa' },
  { key: 'chains_banner_3', photo: 'shopping' },
] as const
export type BannerKey = (typeof BANNER_SLIDES)[number]['key']
/** Time each slide stays up before the next one slides in. */
export const BANNER_INTERVAL_MS = 6000
/** The slide that follows `index`, wrapping around. */
export const nextSlide = (index: number, total: number, step: 1 | -1 = 1) => (index + step + total) % total

// ── The seamless loop ───────────────────────────────────────────────────
// Both banners render a track with a clone at each end: [last, ...slides, first]. Going forward from the last slide slides on to the first slide's
// clone, and going back from the first slide slides on to the last slide's clone, so the strip always moves the way the user (or the timer) went.
// Once that slide has come to rest the track jumps, unanimated, to the real slide it copies: the picture doesn't change, so the jump can't be seen,
// and the dots (always the real index, 0..total-1) don't move. Positions count track slots from the leading clone (0) to the trailing one (total + 1).

export type BannerTrackItem<T> = { slide: T; real: number; clone: boolean }

/** The rendered track: the last slide cloned in front, the slides, then the first slide cloned after them. */
export function bannerTrack<T>(slides: readonly T[]): BannerTrackItem<T>[] {
  if (slides.length < 2) return slides.map((slide, real) => ({ slide, real, clone: false }))
  const total = slides.length
  return [
    { slide: slides[total - 1]!, real: total - 1, clone: true },
    ...slides.map((slide, real) => ({ slide, real, clone: false })),
    { slide: slides[0]!, real: 0, clone: true },
  ]
}

/** The track slot that shows real slide `real`. */
export const trackPosition = (real: number): number => real + 1

/** The real slide a track slot shows (a clone shows the slide it copies). */
export const realIndexAt = (position: number, total: number): number => (((Math.round(position) - 1) % total) + total) % total

/** The slot the next slide sits in: on from the last slide, that is the first slide's clone. */
export const forwardPosition = (real: number): number => trackPosition(real) + 1

/** The slot the previous slide sits in: back from the first slide, that is the last slide's clone. */
export const backPosition = (real: number): number => trackPosition(real) - 1

/** Where a track at rest on `position` jumps to without animation: the real slide for a clone, or null when it's already on a real slide. */
export function wrapPosition(position: number, total: number): number | null {
  const p = Math.round(position)
  if (p <= 0) return total
  if (p >= total + 1) return 1
  return null
}

/**
 * A slot's horizontal scroll offset for a row of equal `width` slides. In a right-to-left row (the web banner in Hebrew) the row starts at the
 * right edge and scrollLeft runs negative as it moves on, as every current browser reports it.
 */
export const scrollOffsetFor = (position: number, width: number, rtl = false): number => (rtl ? -1 : 1) * position * width

/** The slot nearest a scroll offset, in either direction. */
export const positionAt = (offset: number, width: number): number => (width > 0 ? Math.round(Math.abs(offset) / width) : 1)
