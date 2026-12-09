import { useCallback, useRef, useState, type RefObject } from 'react'
import { Platform, useWindowDimensions, type NativeSyntheticEvent, type Text, type TextLayoutEventData } from 'react-native'
import { danglingSeparators, useFitWrappedLine } from '@shared/layout/fitWrappedLine'

type Fit = { key: string; width?: number; hidden: number[] }

/**
 * A centred " · "-joined line beside an icon (the chain header's kashrut row and its issuer footnote), kept as one tight group when it wraps:
 * the Text narrows to its widest line, so a row with `justifyContent: 'center'` keeps the icon next to the words, and a separator at a line
 * break turns transparent (it keeps its width, so the breaks never move). Native reads the lines from onTextLayout; react-native-web, which
 * has no onTextLayout, measures the DOM (lib/layout/fitWrappedLine.ts, as the website does). `text` is the line's content: a new one measures afresh.
 *
 * A new window size or text size (rotation, a split view, Dynamic Type) measures afresh too. Spread `text` on the Text and give separator i
 * `hidden(i) ? transparent : its colour`. `shrink: false` (a start-aligned line that fills its row) only hides the separators.
 */
export function useFitLine(text: string, shrink = true) {
  const ref = useRef<Text>(null)
  const { width: windowWidth, fontScale } = useWindowDimensions()
  const key = `${text}|${Math.round(windowWidth)}|${fontScale}`
  const [fit, setFit] = useState<Fit | null>(null)
  const fitRef = useRef<Fit | null>(null)
  const web = Platform.OS === 'web'
  useFitWrappedLine(ref as unknown as RefObject<HTMLElement | null>, key, web, shrink)

  // A fit made for another text or window no longer applies: the Text lays out at full width again and onTextLayout measures it.
  const current = !web && fit?.key === key ? fit : null

  const onTextLayout = useCallback((e: NativeSyntheticEvent<TextLayoutEventData>) => {
    if (web || fitRef.current?.key === key) return
    const lines = e.nativeEvent.lines
    if (!lines.length) return
    const widest = Math.max(...lines.map((l) => l.width))
    const next = { key, width: shrink && lines.length > 1 ? Math.ceil(widest) + 1 : undefined, hidden: danglingSeparators(lines.map((l) => l.text)) }
    fitRef.current = next
    setFit(next)
  }, [key, web, shrink])

  return {
    text: { ref, onTextLayout, style: current?.width ? { width: current.width } : null },
    hidden: (i: number) => !!current?.hidden.includes(i),
  }
}
