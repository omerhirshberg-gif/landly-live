// How the "Best value · 13% off" strip fits its denomination tile, decided once for the website (components/raayonit/RaayonitHero.tsx) and the
// Expo app (landly-mobile/src/components/RaayonitHero.tsx). One line while it fits at no less than MIN_SCALE of its size; a longer label (Russian,
// French, Spanish on a phone) breaks at its own " · " into two lines. Never clipped. Pure; widths are measured by the caller at full size.

export const MIN_SCALE = 0.82
export const BADGE_SEPARATOR = ' · '

/**
 * `slack` is how much wider than linear the text gets when it is shrunk (1 for a font that scales linearly; the system fonts on
 * Apple platforms track wider at small sizes). It applies only once shrinking is needed.
 */
export function fitBadge(room: number, full: number, parts: readonly number[], slack = 1): { split: boolean; scale: number } {
  if (room <= 0 || full <= 0 || full <= room) return { split: false, scale: 1 }
  full *= slack
  parts = parts.map((part) => (part > room ? part * slack : part))
  if (room / full >= MIN_SCALE || parts.length < 2) return { split: false, scale: room / full }
  return { split: true, scale: Math.min(1, room / Math.max(...parts)) }
}
