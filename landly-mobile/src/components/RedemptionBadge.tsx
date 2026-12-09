import { StyleSheet, View } from 'react-native'
import { redemptionTagKey, type HotelChannel, type RedemptionMethod, type RedemptionMode } from '@shared/offers/redemption'
import AppText from './AppText'
import Corner from './Corner'
import { useLang } from '../i18n/LangProvider'
import { colors } from '../theme'

// How a perk is redeemed ("In store", "Online", "Book via Raayonit", ...), pinned to the top-start corner of an offer page's hero picture:
// a small near-white label with a hairline border, the left corner in English and the right one in Hebrew. The offer page only; the directory
// cards keep their own footer line. `start` moves it clear of a back button sitting in the same corner. Web: components/offers/RedemptionBadge.tsx.
export default function RedemptionBadge({ method, modes, bookingChannel, start = 12 }: { method: RedemptionMethod; modes?: RedemptionMode[]; bookingChannel?: HotelChannel; start?: number }) {
  const { t } = useLang()
  return (
    // zIndex 10: always above the hero's image layers (a square product photo such as babycakes' would otherwise paint over it on iOS).
    <Corner at="top-start" top={12} start={start} zIndex={10}>
      <View style={styles.badge}>
        <AppText numberOfLines={1} style={styles.text}>{t(redemptionTagKey({ redemptionMethod: method, redemptionModes: modes, bookingChannel }))}</AppText>
      </View>
    </Corner>
  )
}

const styles = StyleSheet.create({
  badge: {
    maxWidth: 240, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, borderCurve: 'continuous', backgroundColor: 'rgba(255,255,255,0.95)',
    borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(226,232,240,0.8)', shadowColor: '#0F172A', shadowOpacity: 0.08, shadowRadius: 2, shadowOffset: { width: 0, height: 1 }, elevation: 1,
  },
  text: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: colors.textStrong },
})
