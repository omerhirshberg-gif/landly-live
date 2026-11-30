import { useSyncExternalStore } from 'react'

// The text typed in the persistent search bar while it is not on /categories, shared with Home so a search typed there answers on Home itself
// (components/home/HomeSearchResults.tsx). In memory only; the bar clears it when it goes away.
let current = ''
const listeners = new Set<() => void>()

export function setHomeQuery(next: string): void {
  if (next === current) return
  current = next
  listeners.forEach((l) => l())
}

export function useHomeQuery(): string {
  return useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => { listeners.delete(cb) } },
    () => current,
    () => '',
  )
}
