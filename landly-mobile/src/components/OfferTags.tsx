import { StyleSheet, View } from 'react-native'
import { CATEGORY_TILES } from '@shared/categories'
import { redemptionTagKey, type HotelChannel, type RedemptionMethod, type RedemptionMode } from '@shared/offers/redemption'
import AppText from './AppText'
import CategoryIcon from './CategoryIcon'
import { useLang } from '../i18n/LangProvider'
import { colors } from '../theme'

// What kind of perk this is and how it's redeemed, as one quiet line under the
// photo, on the card and the offer screen alike (web: components/discover/
// OfferTags.tsx). A long category gives way to the method. `showCategory` is off
// in a list already scoped to one category, where every card would repeat it.
export default function OfferTags({ category, method, modes, bookingChannel, showCategory = true, showMethod = true, categoryName }: { /** Off on an offer page, whose hero picture carries the method as a corner badge (RedemptionBadge). */ showMethod?: boolean; /** A Raayonit hotel's booking channel; replaces the method's label. */ bookingChannel?: HotelChannel; /** A Raayonit venue's own category name, exactly as the hub's rows show it; replaces the GoLandly category. */ categoryName?: string; category: string; method: RedemptionMethod; modes?: RedemptionMode[]; showCategory?: boolean }) {
  const { t } = useLang()
  const tile = categoryName ? undefined : CATEGORY_TILES.find((c) => c.category === category)
  return (
    <View style={styles.row}>
      {showCategory && (
        <>
          <View style={styles.category}>
            {tile && <CategoryIcon category={tile.category} size={14} color={TEXT} />}
            <AppText style={[styles.text, styles.categoryText]} numberOfLines={1}>{tile ? t(tile.labelKey) : categoryName ?? category}</AppText>
          </View>
          {showMethod && <AppText style={[styles.text, styles.dot]} accessibilityElementsHidden importantForAccessibility="no">·</AppText>}
        </>
      )}
      {showMethod && <AppText style={styles.text} numberOfLines={1}>{t(redemptionTagKey({ redemptionMethod: method, redemptionModes: modes, bookingChannel }))}</AppText>}
    </View>
  )
}

// Web: text-slate-600.
const TEXT = colors.body

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  category: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1, minWidth: 0 },
  text: { fontSize: 12, lineHeight: 16, fontWeight: '500', color: TEXT },
  categoryText: { flexShrink: 1 },
  dot: { color: colors.textFaint },
})
