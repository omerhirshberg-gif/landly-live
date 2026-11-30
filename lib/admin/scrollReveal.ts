// After something opens below the fold (a tab, a filter, an expanded diff, an accordion), bring it into view so nobody has to scroll for it. Smooth, except for
// people who asked for reduced motion. The sticky admin header (72px on phones, 64px from lg) and the sticky filter bar are cleared, so the revealed rows are
// never hidden under them. Browser only; a no-op on the server.
export const STICKY_OFFSET = 88

const reduced = () => { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches } catch { return false } }

/**
 * `top`: for a tab or a filter, whose whole content changed: scroll so its top sits under the sticky bar, but only when it is off screen.
 * `nearest`: for something that grew in place (an expanded diff): scroll just enough to show its end.
 */
export function scrollRevealIntoView(el: Element | null | undefined, align: 'top' | 'nearest' = 'nearest'): void {
  if (!el || typeof window === 'undefined') return
  const behavior: ScrollBehavior = reduced() ? 'auto' : 'smooth'
  requestAnimationFrame(() => {
    const r = el.getBoundingClientRect()
    if (align === 'top') {
      if (r.top < STICKY_OFFSET || r.top > window.innerHeight * 0.7) window.scrollTo({ top: Math.max(0, window.scrollY + r.top - STICKY_OFFSET - 8), behavior })
      return
    }
    if (r.bottom > window.innerHeight - 16 || r.top < STICKY_OFFSET) el.scrollIntoView({ behavior, block: 'nearest' })
  })
}
