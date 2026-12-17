'use client'

import { useSyncExternalStore } from 'react'
import { fetchPushFlag } from './pushClient'
import type { PushRowFacts, PushSupport } from './pushPreference'
import { browserPushPermission, browserPushSupport } from './webPush'

// What /settings/notifications needs to draw the push row on its first frame (app: landly-mobile/src/lib/push/
// pushSnapshot.ts). localStorage is per origin, so the deployment's answer is per deployment; "on in this browser" is
// per member. Permission and support are read from the browser each time.
//
// Everything is read through useSyncExternalStore: the server and the hydrating render get the fixed values at the
// bottom, and the browser's own values only arrive in the render after.

const FLAG_KEY = 'landly.push.flag'
const registeredKey = (uid: string) => `landly.push.on.${uid}`

// What this tab has learned, which also covers a browser whose localStorage throws.
let flag: boolean | null = null
const registered = new Map<string, boolean>()
let flagRequest: Promise<void> | null = null

const listeners = new Set<() => void>()
const emit = () => listeners.forEach((listener) => listener())

/** Re-renders subscribers after something only the browser knows may have changed (the permission, mostly). */
export const notifyWebPushChanged = emit

function subscribe(listener: () => void) {
  listeners.add(listener)
  const onStorage = () => {
    // Another tab wrote: drop what we held, so the next read comes from storage.
    registered.clear()
    listener()
  }
  window.addEventListener('storage', onStorage)
  document.addEventListener('visibilitychange', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
    document.removeEventListener('visibilitychange', listener)
  }
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {}
}

export function cachedPushFlag(): boolean | null {
  if (flag !== null) return flag
  const stored = read(FLAG_KEY)
  return stored === '1' ? true : stored === '0' ? false : null
}

export function isWebPushRegistered(uid: string): boolean {
  return registered.get(uid) ?? read(registeredKey(uid)) === '1'
}

export function rememberWebPushRegistered(uid: string, on: boolean) {
  registered.set(uid, on)
  write(registeredKey(uid), on ? '1' : null)
  emit()
}

/** Asks the deployment whether it offers push. A failed request changes nothing. Never prompts. */
export function warmWebPushSnapshot(): Promise<void> {
  flagRequest ??= fetchPushFlag()
    .then((answer) => {
      if (answer === null) return
      flag = answer
      write(FLAG_KEY, answer ? '1' : '0')
      emit()
    })
    .finally(() => {
      flagRequest = null
    })
  return flagRequest
}

const never = () => () => {}
const serverFlag = () => null
const serverSupport = (): PushSupport => 'supported'
const serverPermission = () => null
const serverRegistered = () => null

export function useWebPushRowFacts(uid: string): { facts: PushRowFacts; hydrated: boolean } {
  return {
    hydrated: useSyncExternalStore(never, () => true, () => false),
    facts: {
      enabled: useSyncExternalStore(subscribe, cachedPushFlag, serverFlag),
      support: useSyncExternalStore(subscribe, browserPushSupport, serverSupport),
      permission: useSyncExternalStore(subscribe, browserPushPermission, serverPermission),
      registered: useSyncExternalStore<boolean | null>(subscribe, () => isWebPushRegistered(uid), serverRegistered),
    },
  }
}
