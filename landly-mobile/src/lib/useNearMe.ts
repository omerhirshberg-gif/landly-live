import { useState } from 'react'
import { Linking, Platform } from 'react-native'
import * as Location from 'expo-location'
import type { Coordinates } from '@shared/geo'
import { useLang } from '../i18n/LangProvider'
import { impact } from '../lib/haptics'

export type GeoState = 'idle' | 'requesting' | 'denied' | 'unavailable'

// Asking for a position gives up after 10 s; the permission prompt waits for the member's answer (up to 60 s).
const FIX_GUARD_MS = 10_000
const PROMPT_GUARD_MS = 60_000
// A cached fix this young answers at once.
const FIX_MAX_AGE_MS = 5 * 60_000

const withTimeout = <T,>(promise: Promise<T>, ms: number): Promise<T> => {
  let timer: ReturnType<typeof setTimeout>
  return Promise.race([promise, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), ms) })]).finally(() => clearTimeout(timer))
}

/** The locate request behind Near Me (permission, services check, timeout), shared by the button and the Filter sheet's "Near me" row. */
export function useNearMe({ active, onLocate, onClear, onError }: {
  active: boolean
  onLocate: (coords: Coordinates) => void
  onClear: () => void
  onError: (message: string | null) => void
}) {
  const { t } = useLang()
  const [state, setState] = useState<GeoState>('idle')
  const [canAskAgain, setCanAskAgain] = useState(true)
  const fail = (next: GeoState, message: string) => {
    setState(next)
    onError(message)
  }

  const locate = async () => {
    impact()
    if (active) {
      setState('idle')
      onError(null)
      onClear()
      return
    }
    if (!canAskAgain && Platform.OS !== 'web') {
      Linking.openSettings().catch(() => {})
      return
    }
    setState('requesting')
    onError(null)
    try {
      if (Platform.OS !== 'web' && !(await Location.hasServicesEnabledAsync())) {
        // Android can switch location on from a system dialog; iOS only from Settings.
        const enabled = Platform.OS === 'android' && (await Location.enableNetworkProviderAsync().then(() => true, () => false))
        if (!enabled) return fail('unavailable', t('geo_off'))
      }
      const permission = await withTimeout(Location.requestForegroundPermissionsAsync(), PROMPT_GUARD_MS)
      if (!permission.granted) {
        setCanAskAgain(permission.canAskAgain)
        return fail('denied', t('mobile_geo_denied'))
      }
      // A recent fix answers instantly; otherwise wait for a fresh one.
      const position =
        (await Location.getLastKnownPositionAsync({ maxAge: FIX_MAX_AGE_MS })) ??
        (await withTimeout(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low }), FIX_GUARD_MS))
      setState('idle')
      onLocate({ lat: position.coords.latitude, lng: position.coords.longitude })
    } catch (error) {
      fail('unavailable', t(error instanceof Error && error.message === 'timeout' ? 'geo_timeout' : 'mobile_geo_unavailable'))
    }
  }

  return { locate, state }
}

