import { useSyncExternalStore } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { fetchPushFlag } from '@shared/push/pushClient'
import type { PushPermission, PushRowFacts } from '@shared/push/pushPreference'
import { API_BASE_URL } from '../env'
import { notificationsModule, readNotificationPermission } from './notificationPermission'

// What Settings > Notifications needs to draw the push row on its first frame, held in memory (web:
// lib/push/webPushSnapshot.ts). The deployment's answer is kept on disk per API origin and "on for this phone" per
// member; the system permission is only ever read from the system.

const flagKey = `landly.push.flag.${API_BASE_URL}`
const registeredKey = (uid: string) => `landly.push.on.${uid}`

let flag: boolean | null = null
let permission: PushPermission | null = null
const registered = new Map<string, boolean>()
let flagRequest: Promise<void> | null = null

const listeners = new Set<() => void>()
const emit = () => listeners.forEach((listener) => listener())
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function refreshFlag(): Promise<void> {
  flagRequest ??= (async () => {
    const request = fetchPushFlag(API_BASE_URL)
    if (flag === null) {
      const stored = await AsyncStorage.getItem(flagKey).catch(() => null)
      if (flag === null && (stored === '1' || stored === '0')) {
        flag = stored === '1'
        emit()
      }
    }
    const answer = await request
    if (answer === null) return
    flag = answer
    emit()
    await AsyncStorage.setItem(flagKey, answer ? '1' : '0').catch(() => undefined)
  })().finally(() => {
    flagRequest = null
  })
  return flagRequest
}

async function refreshPermission(): Promise<void> {
  const value = await readNotificationPermission()
  // With the module present, 'unsupported' is a failed read: it says nothing about this phone.
  if ((value === 'unsupported' && notificationsModule()) || value === permission) return
  permission = value
  emit()
}

/** Whether push is on for this member on this phone. */
export async function isPushRegistered(uid: string): Promise<boolean> {
  const known = registered.get(uid)
  if (known !== undefined) return known
  const stored = (await AsyncStorage.getItem(registeredKey(uid)).catch(() => null)) === '1'
  // A tap may have answered while the disk was being read; that answer wins.
  const value = registered.get(uid) ?? stored
  registered.set(uid, value)
  emit()
  return value
}

export async function rememberPushRegistered(uid: string, on: boolean): Promise<void> {
  registered.set(uid, on)
  emit()
  await (on ? AsyncStorage.setItem(registeredKey(uid), '1') : AsyncStorage.removeItem(registeredKey(uid))).catch(() => undefined)
}

/** Reads what this phone knows about itself. Quick, local, and never prompts. */
export async function refreshPushDeviceFacts(uid: string): Promise<void> {
  await Promise.all([refreshPermission(), isPushRegistered(uid)])
}

/** Fills the snapshot: at launch, on return to the app, and when the screen opens. Never prompts. */
export function warmPushSnapshot(uid: string): void {
  void refreshFlag()
  void refreshPushDeviceFacts(uid)
}

export function usePushRowFacts(uid: string): PushRowFacts {
  return {
    enabled: useSyncExternalStore(subscribe, () => flag),
    support: notificationsModule() ? 'supported' : 'unsupported',
    permission: useSyncExternalStore(subscribe, () => permission),
    registered: useSyncExternalStore(subscribe, () => registered.get(uid) ?? null),
  }
}
