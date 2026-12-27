import { useEffect, useState, type RefObject } from 'react'

const TOUCH = '(hover: none) and (pointer: coarse)'
/** How long the reserved height outlives the search, so a tap that closes the keyboard lands before anything moves. */
const RELEASE_MS = 400
/** How long after focus the keyboard's own resize is still corrected for. */
const SETTLE_MS = 1000
/** A vertical finger movement past this is a scroll, not a tap. */
const DRAG_PX = 10

/** A device whose only pointer is a finger, so focusing a field raises an on-screen keyboard. */
export const isTouchFirst = () => window.matchMedia(TOUCH).matches

// Focusing a search field partway down a page scrolls `anchorRef` (it carries the scroll-margin for the fixed header) to the top on touch devices, so
// its results sit above the on-screen keyboard; a mouse-driven browser never moves (native: landly-mobile/src/lib/useSearchFocusScroll.ts). `reserve` is true while the results need a screen's height to let the field reach the top.
export function useSearchFocusScroll({ anchorRef, query }: { anchorRef: RefObject<HTMLElement | null>; query: string }) {
  const [focused, setFocused] = useState(false)
  const [lingering, setLingering] = useState(false)
  const wanted = focused || (lingering && query !== '')

  useEffect(() => {
    if (wanted || !lingering) return
    const id = window.setTimeout(() => setLingering(false), RELEASE_MS)
    return () => window.clearTimeout(id)
  }, [wanted, lingering])

  useEffect(() => {
    if (!focused) return
    const align = () => {
      const anchor = anchorRef.current
      if (!anchor) return
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      // 'instant', not 'auto': the page's own scroll-behavior is smooth.
      anchor.scrollIntoView({ block: 'start', behavior: reduced ? 'instant' : 'smooth' })
    }
    const frame = requestAnimationFrame(align)
    // iOS Safari scrolls a focused field into view by itself as the keyboard rises: align again once its resize has settled.
    const viewport = window.visualViewport
    let settle = 0
    const onResize = () => { window.clearTimeout(settle); settle = window.setTimeout(() => { stop(); align() }, 120) }
    const stop = () => viewport?.removeEventListener('resize', onResize)
    viewport?.addEventListener('resize', onResize)
    const limit = window.setTimeout(stop, SETTLE_MS)
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(settle)
      window.clearTimeout(limit)
      stop()
    }
  }, [focused, anchorRef])

  return {
    reserve: focused || lingering,
    onFocus: () => { if (isTouchFirst()) { setFocused(true); setLingering(true) } },
    onBlur: () => setFocused(false),
  }
}

// Dragging the page or a list closes the on-screen keyboard, as keyboardDismissMode="on-drag" does in the app; a tap, or a drag inside the field
// itself (moving the caret), never does.
export function useBlurOnDrag(inputRef: RefObject<HTMLInputElement | null>) {
  useEffect(() => {
    let from: number | null = null
    const onStart = (e: TouchEvent) => {
      const input = inputRef.current
      from = input && document.activeElement === input && !input.contains(e.target as Node) ? e.touches[0].clientY : null
    }
    const onMove = (e: TouchEvent) => {
      if (from === null || Math.abs(e.touches[0].clientY - from) < DRAG_PX) return
      from = null
      inputRef.current?.blur()
    }
    window.addEventListener('touchstart', onStart, { passive: true })
    window.addEventListener('touchmove', onMove, { passive: true })
    return () => { window.removeEventListener('touchstart', onStart); window.removeEventListener('touchmove', onMove) }
  }, [inputRef])
}
