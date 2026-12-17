import { useCallback, useState } from 'react'
import { nextPushRowVisit, relaidPushRowVisit, type PushRowFacts, type PushRowLayout, type PushRowVisit } from './pushPreference'

/**
 * Locks the push row's layout for one visit to Settings > Notifications (website and app). `ready` is false only while
 * a server-rendered page hydrates: the facts aren't the device's yet, so nothing is locked from them.
 */
export function usePushRowVisit(facts: PushRowFacts, ready = true): { layout: PushRowLayout; collapsing: boolean; relayout: () => void } {
  const [visit, setVisit] = useState<PushRowVisit | null>(null)
  const [asked, setAsked] = useState(false)
  let current = visit
  if (ready) {
    current = nextPushRowVisit(visit, facts)
    if (asked) {
      current = relaidPushRowVisit(current, facts)
      setAsked(false)
    }
    if (current !== visit) setVisit(current)
  }
  const relayout = useCallback(() => setAsked(true), [])
  return { layout: current?.layout ?? 'switch', collapsing: current?.collapsing ?? false, relayout }
}
