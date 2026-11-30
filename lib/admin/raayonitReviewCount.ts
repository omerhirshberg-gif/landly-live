'use client'

import { useEffect, useState } from 'react'
import { adminFetch } from '@/lib/admin/adminSession'

// How many Raayonit changes wait for the team, badged on the sidebar's Raayonit entry. The panel announces after every load or decision so the badge follows.
const EVENT = 'raayonit-review-changed'
export const announceRaayonitReview = () => { if (typeof window !== 'undefined') window.dispatchEvent(new Event(EVENT)) }

export function useRaayonitReviewCount(): number {
  const [n, setN] = useState(0)
  useEffect(() => {
    let alive = true
    const load = async () => {
      try {
        const res = await adminFetch('/api/admin/raayonit/offers?view=count')
        if (!res.ok) return
        const d = await res.json()
        if (alive) setN((Number(d.review) || 0) + (Number(d.staged) || 0))
      } catch { /* the badge is a convenience */ }
    }
    void load()
    window.addEventListener(EVENT, load)
    return () => { alive = false; window.removeEventListener(EVENT, load) }
  }, [])
  return n
}
