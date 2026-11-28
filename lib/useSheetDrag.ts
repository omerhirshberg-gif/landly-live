'use client'

import { useEffect, useRef, type RefObject } from 'react'

// Drag-down to dismiss for a phone bottom sheet (native twin: landly-mobile/src/components/SwipeSheet.tsx).
//
// The sheet follows the finger one to one. Letting go past a third of its height, or with a quick flick, carries it
// off the screen; letting go sooner springs it back. The whole sheet is the grip, but a list inside it keeps its own
// scroll: the sheet only moves when the finger travels down while every scroller under the finger sits at its top
// edge (the top 56px, handle and title, always drags). Sideways swipes (a rail of pills) and upward ones are left to
// the page. The scrim fades with the drag. Escape, the scrim tap and the close button stay with each sheet.
//
// Imperative on purpose: a style written per touchmove must not go through React state. The panel needs
// `overscroll-behavior: contain` on its lists (the sheets have it) so the page behind never chains a scroll.

const GRIP_PX = 56
const SLOP_PX = 8
const DISMISS_FRACTION = 0.3
const DISMISS_VELOCITY = 0.55 // px per ms
const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)'

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

function scrolledAncestor(from: EventTarget | null, panel: HTMLElement): boolean {
  let node = from instanceof Element ? from : null
  while (node) {
    if (node.scrollTop > 0) return true
    if (node === panel) break
    node = node.parentElement
  }
  return false
}

export function useSheetDrag(ref: RefObject<HTMLElement | null>, active: boolean, onClose: () => void): void {
  const closeRef = useRef(onClose)
  useEffect(() => {
    closeRef.current = onClose
  })

  useEffect(() => {
    const panel = ref.current
    if (!active || !panel) return
    const scrim = panel.parentElement?.querySelector<HTMLElement>('.perks-scrim') ?? null

    let mode: 'idle' | 'pending' | 'drag' | 'ignore' = 'idle'
    let startX = 0
    let startY = 0
    let dy = 0
    let lastY = 0
    let lastT = 0
    let velocity = 0
    let timer: ReturnType<typeof setTimeout> | undefined

    const paint = (offset: number, animate: boolean, ms = 0) => {
      const height = panel.offsetHeight || 1
      panel.style.animation = 'none'
      panel.style.transition = animate && !reducedMotion() ? `transform ${ms}ms ${EASE}` : 'none'
      panel.style.transform = offset === 0 && animate ? 'translate3d(0,0,0)' : `translate3d(0,${offset}px,0)`
      if (scrim) {
        scrim.style.animation = 'none'
        scrim.style.transition = animate && !reducedMotion() ? `opacity ${ms}ms ${EASE}` : 'none'
        scrim.style.opacity = String(Math.max(0, Math.min(1, 1 - offset / height)))
      }
    }
    const reset = () => {
      panel.style.transition = ''
      panel.style.transform = ''
      panel.style.animation = ''
      if (scrim) {
        scrim.style.transition = ''
        scrim.style.opacity = ''
        scrim.style.animation = ''
      }
    }

    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1 || mode === 'drag') {
        mode = 'ignore'
        return
      }
      clearTimeout(timer)
      const touch = e.touches[0]!
      const onGrip = touch.clientY - panel.getBoundingClientRect().top < GRIP_PX
      mode = !onGrip && scrolledAncestor(e.target, panel) ? 'ignore' : 'pending'
      startX = touch.clientX
      startY = touch.clientY
      lastY = startY
      lastT = e.timeStamp
      velocity = 0
      dy = 0
    }

    const onMove = (e: TouchEvent) => {
      if (mode === 'idle' || mode === 'ignore') return
      const touch = e.touches[0]
      if (!touch) return
      const moveX = touch.clientX - startX
      const moveY = touch.clientY - startY
      if (mode === 'pending') {
        if (Math.abs(moveX) < SLOP_PX && Math.abs(moveY) < SLOP_PX) return
        // Only a mostly vertical, downward move takes the sheet; the rest belongs to the page and its scrollers.
        if (moveY > 0 && Math.abs(moveY) > Math.abs(moveX)) {
          mode = 'drag'
          const active = document.activeElement
          if (active instanceof HTMLElement && panel.contains(active) && /^(INPUT|TEXTAREA)$/.test(active.tagName)) active.blur()
        } else {
          mode = 'ignore'
          return
        }
      }
      // Past the starting slop the sheet follows the finger exactly; above its resting place it resists.
      const raw = moveY - SLOP_PX
      dy = raw >= 0 ? raw : raw / 6
      const dt = e.timeStamp - lastT
      if (dt > 0) velocity = (touch.clientY - lastY) / dt
      lastY = touch.clientY
      lastT = e.timeStamp
      if (e.cancelable) e.preventDefault()
      paint(dy, false)
    }

    const onEnd = () => {
      if (mode !== 'drag') {
        mode = 'idle'
        return
      }
      mode = 'idle'
      const height = panel.offsetHeight || 1
      if (dy > height * DISMISS_FRACTION || velocity > DISMISS_VELOCITY) {
        const remaining = Math.max(0, height - dy)
        const ms = Math.round(Math.min(300, Math.max(140, remaining / Math.max(velocity, 1.2))))
        paint(height, true, ms)
        timer = setTimeout(() => closeRef.current(), reducedMotion() ? 0 : ms)
      } else {
        paint(0, true, 320)
        timer = setTimeout(reset, reducedMotion() ? 0 : 340)
      }
    }

    panel.addEventListener('touchstart', onStart, { passive: true })
    panel.addEventListener('touchmove', onMove, { passive: false })
    panel.addEventListener('touchend', onEnd, { passive: true })
    panel.addEventListener('touchcancel', onEnd, { passive: true })
    return () => {
      clearTimeout(timer)
      panel.removeEventListener('touchstart', onStart)
      panel.removeEventListener('touchmove', onMove)
      panel.removeEventListener('touchend', onEnd)
      panel.removeEventListener('touchcancel', onEnd)
      if (mode === 'drag') reset()
    }
  }, [ref, active])
}
