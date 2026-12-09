import { useLayoutEffect, type RefObject } from 'react'

// A centred line of " · "-joined segments ("Valid here and at 230+ chains · Issued by Raayonit Ltd.", "Kosher Mehadrin (13) · Kosher (12) ·
// of 42 branches") that sits beside an icon. Two things go wrong when it wraps: the text box keeps the full available width, so the icon is
// pushed to the frame's far edge, away from the words; and the separator is left hanging at the end of a line (or opens the next one).
// The fix, the same on every platform: once laid out, the box narrows to its widest line, and a separator at a line break turns invisible.
// It stays in the flow (visibility / a transparent colour), so the line breaks never move and the measurement is stable.
// Web: useFitWrappedLine below. Native: landly-mobile/src/lib/useFitLine.ts reads the same from onTextLayout.

const SEPARATOR = '·'
const EDGE = /^[\s⁦-⁩]+|[\s⁦-⁩]+$/g

/**
 * Which separators (by order in the text, from 0) touch a line break, given the laid-out lines' text: a line that ends with one, or a line
 * after the first that starts with one.
 */
export function danglingSeparators(lines: readonly string[]): number[] {
  const out: number[] = []
  let seen = 0
  lines.forEach((line, i) => {
    const count = line.split(SEPARATOR).length - 1
    const trimmed = line.replace(EDGE, '')
    if (i > 0 && count > 0 && trimmed.startsWith(SEPARATOR)) out.push(seen)
    if (i < lines.length - 1 && count > 0 && trimmed.endsWith(SEPARATOR) && !out.includes(seen + count - 1)) out.push(seen + count - 1)
    seen += count
  })
  return out
}

const isSeparator = (node: Element) => node.childElementCount === 0 && node.textContent?.trim() === SEPARATOR
const centreY = (r: DOMRect) => r.top + r.height / 2
const solid = (rects: DOMRectList) => Array.from(rects).filter((r) => r.width > 0.5)

/**
 * Narrows `el` to its widest line (unless `shrink` is false: a start-aligned line that fills its row) and hides any separator at a line break
 * (see above). Safe to call again: it starts from scratch.
 */
export function fitWrappedLine(el: HTMLElement, shrink = true) {
  el.style.width = ''
  const separators = Array.from(el.querySelectorAll('*')).filter(isSeparator) as HTMLElement[]
  for (const s of separators) s.style.visibility = ''
  const range = document.createRange()
  range.selectNodeContents(el)
  const rects = solid(range.getClientRects())
  if (rects.length === 0) return
  const lineHeight = Math.min(...rects.map((r) => r.height))
  const lines = new Set(rects.map((r) => Math.round(centreY(r) / (lineHeight / 2))))
  if (lines.size <= 1) return
  for (const s of separators) {
    const own = s.getBoundingClientRect()
    range.setStartAfter(s)
    range.setEnd(el, el.childNodes.length)
    const next = solid(range.getClientRects())[0]
    range.setStart(el, 0)
    range.setEndBefore(s)
    const before = solid(range.getClientRects()).at(-1)
    const breaksAfter = !!next && centreY(next) > centreY(own) + own.height / 2
    const breaksBefore = !!before && centreY(own) > centreY(before) + before.height / 2
    if (breaksAfter || breaksBefore) s.style.visibility = 'hidden'
  }
  if (!shrink) return
  range.selectNodeContents(el)
  const all = solid(range.getClientRects())
  const width = Math.max(...all.map((r) => r.right)) - Math.min(...all.map((r) => r.left))
  el.style.width = `${Math.ceil(width) + 1}px`
}

/** Keeps `fitWrappedLine` applied to `ref` as the window resizes, the web fonts arrive or `key` (the text) changes. */
export function useFitWrappedLine(ref: RefObject<HTMLElement | null>, key: unknown, enabled = true, shrink = true) {
  useLayoutEffect(() => {
    const el = ref.current
    if (!enabled || !el || typeof window === 'undefined' || typeof el.getBoundingClientRect !== 'function') return
    let frame = 0
    const run = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => fitWrappedLine(el, shrink))
    }
    fitWrappedLine(el, shrink)
    window.addEventListener('resize', run)
    void document.fonts?.ready.then(run)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', run)
    }
  }, [ref, key, enabled, shrink])
}
