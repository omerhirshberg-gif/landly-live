// The fixed height of a list sheet ("Find your business", "Search brands"): 78% of the window, never above 620pt and never below 360pt.
// A window that has not measured yet (0, NaN, undefined) must not reach a style: a non-finite height is an invalid native layout prop.
export const SHEET_MAX = 620
export const SHEET_MIN = 360

export function sheetHeightFor(windowHeight: number): number {
  const h = Number.isFinite(windowHeight) && windowHeight > 0 ? windowHeight * 0.78 : SHEET_MAX
  return Math.round(Math.max(SHEET_MIN, Math.min(h, SHEET_MAX)))
}
