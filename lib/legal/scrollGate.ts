// The sign-up legal reader (web LegalReaderDialog, app LegalReaderSheet) unlocks each step only at the end of its
// text. One rule for both platforms, so "the end" can't drift between them.

export type LegalStep = 'terms' | 'privacy'
export const LEGAL_STEPS: readonly LegalStep[] = ['terms', 'privacy']

/** How close to the end counts as the end: scroll offsets are fractional under zoom and Dynamic Type. */
export const SCROLL_END_SLACK = 24

/**
 * True once the end of the text is on screen: the member scrolled there, or it all fits without scrolling. An
 * unmeasured view (0 high) never counts, so nothing unlocks before layout.
 */
export function reachedEnd(viewportHeight: number, contentHeight: number, offset: number): boolean {
  return viewportHeight > 0 && contentHeight > 0 && offset + viewportHeight >= contentHeight - SCROLL_END_SLACK
}
