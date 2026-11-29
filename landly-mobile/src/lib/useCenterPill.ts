import { useCallback, useRef } from 'react'
import type { LayoutChangeEvent, ScrollView } from 'react-native'

// A pill row reopened on a remembered category (Back from a business) scrolls that pill into view once, so the active state is never off-screen.
// Layout x and scrollTo x are both measured from the row's left edge, in either reading direction.
// The scroll waits one frame: a native scroll command sent from inside the layout pass that is still mounting the row can reach a view that
// is not attached yet. It is also best effort, so a missing ref or a non-finite x never throws.
export default function useCenterPill(activeId: string, ref: { current: ScrollView | null }) {
  const done = useRef(false)
  return useCallback((id: string) => (e: LayoutChangeEvent) => {
    if (done.current || activeId === 'all' || id !== activeId) return
    const x = e.nativeEvent.layout.x
    if (!Number.isFinite(x)) return
    done.current = true
    requestAnimationFrame(() => {
      try { ref.current?.scrollTo({ x: Math.max(0, x - 40), animated: false }) } catch { /* the pill stays where it is */ }
    })
  }, [activeId, ref])
}
