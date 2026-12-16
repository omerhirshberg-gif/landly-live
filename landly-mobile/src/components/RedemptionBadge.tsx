import { StyleSheet, View } from 'react-native'
import { redemptionTagKey, type HotelChannel, type RedemptionMethod, type RedemptionMode } from '@shared/offers/redemption'
import AppText from './AppText'
import { useLang } from '../i18n/LangProvider'
import { colors } from '../theme'

// How a perk is redeemed ("In store", "Online", "Book via Raayonit", ...), at the bottom-end corner of an offer page's hero picture:
// a small near-white label with a hairline border, placed by OfferHero.tsx. The offer page only; the directory cards keep their own footer line. Web: components/offers/RedemptionBadge.tsx.
export default function RedemptionBadge({ method, modes, bookingChannel }: { method: RedemptionMethod; modes?: RedemptionMode[]; bookingChannel?: HotelChannel }) {
  const { t } = useLang()
  return (
    <View style={styles.badge}>
      <AppText numberOfLines={1} style={styles.text}>{t(redemptionTagKey({ redemptionMethod: method, redemptionModes: modes, bookingChannel }))}</AppText>
    </View>
  )
}

const styles = StyleSheet.create({
  badge: {
    maxWidth: 240, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, borderCurve: 'continuous', backgroundColor: 'rgba(255,255,255,0.95)',
    borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(226,232,240,0.8)', shadowColor: '#0F172A', shadowOpacity: 0.08, shadowRadius: 2, shadowOffset: { width: 0, height: 1 }, elevation: 1,
  },
  text: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: colors.textStrong },
})
