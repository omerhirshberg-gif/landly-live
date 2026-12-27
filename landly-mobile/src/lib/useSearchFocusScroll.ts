import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { Keyboard, type LayoutChangeEvent, type ScrollView } from 'react-native'
import { useFocusEffect } from 'expo-router'
import { useReducedMotion } from 'react-native-reanimated'

/** The space kept between the fixed app bar and the search field. */
const GAP = 8
/** How long the reserved height outlives the search, so a tap that closes the keyboard lands before anything moves. */
const RELEASE_MS = 400

// Focusing a search field partway down a screen scrolls it to just under the app bar, so its results sit above the keyboard (web:
// lib/useSearchFocusScroll.ts). `block` is the view that starts with the field and holds the results, inside `section`, a direct child of the
// scroll content. From focus until the field is both left and empty the block is at least one screen tall, so a single result can still reach the top;
// `viewport` is the scroll view's tallest height, since Android's shrinks with the keyboard. The scroll view must not set
// automaticallyAdjustKeyboardInsets: that runs a scroll of its own beside the keyboard.
export function useSearchFocusScroll({ scroller, viewport, query }: { scroller: RefObject<ScrollView | null>; viewport: number; query: string }) {
  const reduced = useReducedMotion()
  const [focused, setFocused] = useState(false)
  const [lingering, setLingering] = useState(false)
  const sectionY = useRef(0)
  const blockY = useRef(0)
  const wanted = focused || (lingering && query !== '')

  useEffect(() => {
    if (wanted || !lingering) return
    const id = setTimeout(() => setLingering(false), RELEASE_MS)
    return () => clearTimeout(id)
  }, [wanted, lingering])

  useEffect(() => {
    if (!focused) return
    const align = () => scroller.current?.scrollTo({ y: Math.max(0, sectionY.current + blockY.current - GAP), animated: !reduced })
    // Next frame: the reserved height is laid out by then. Once more when the keyboard is up, in case the resize cut the first scroll short.
    const frame = requestAnimationFrame(align)
    const shown = Keyboard.addListener('keyboardDidShow', () => { shown.remove(); align() })
    return () => { cancelAnimationFrame(frame); shown.remove() }
  }, [focused, reduced, scroller])

  // Opening a business closes the keyboard, so it is not back up on return.
  useFocusEffect(useCallback(() => () => Keyboard.dismiss(), []))

  return {
    onSectionLayout: (e: LayoutChangeEvent) => { sectionY.current = e.nativeEvent.layout.y },
    onBlockLayout: (e: LayoutChangeEvent) => { blockY.current = e.nativeEvent.layout.y },
    minHeight: focused || lingering ? Math.max(0, viewport - GAP) : undefined,
    onFocus: () => { setFocused(true); setLingering(true) },
    onBlur: () => setFocused(false),
  }
}
