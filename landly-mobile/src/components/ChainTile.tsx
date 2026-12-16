import { memo, useState } from 'react'
import { Pressable, StyleSheet, useWindowDimensions, View, type ImageSourcePropType } from 'react-native'
import type { OfferDocument } from '@shared/firebase/offers'
import { raayonitCategoryCardName } from '@shared/offers/raayonitCategories'
import { localizedBusinessName } from '@shared/business/businessText'
import { redemptionCardLabelKey } from '@shared/offers/raayonitRegions'
import { isolateLtr } from '@shared/home/superShowcase'
import AppText from './AppText'
import { KashrutLine, kashrutCardText } from './KashrutStatus'
import DirectionalIcon from './DirectionalIcon'
import LineIcon from './LineIcon'
import { useLang } from '../i18n/LangProvider'
import { openOffer } from '../lib/openOffer'
import { openAfterSheet } from '../lib/openAfterSheet'
import BrandMedia from './BrandMedia'
import { secureImageUrl } from '../lib/imageSource'
import { bundledBrandImage } from '../lib/raayonitBrandImages'
import { webOnly } from '../lib/webStyles'
import { colors } from '../theme'

// eslint-disable-next-line @typescript-eslint/no-require-imports
const MARK = require('../../assets/images/raayonit-logo.png') as ImageSourcePropType

// A venue as a framed white card: the picture edge to edge on top, then the category, the name 3pt under it, (only when a branch is kosher)
// kashrut pinned to the foot of that block, and the footer with the redemption label and "Details" pinned to the card's foot (web: components/raayonit/ChainTile.tsx).
// The stack as a whole reserves its tallest form (a two-line name, category, kashrut), so every card of one width is equally tall and the
// spare space falls between the name and the kashrut line or the footer. The height follows the text size (Dynamic Type). The distance and "via" lines are a list's:
// `placeSlot` reserves the distance line for a card with none, so its neighbours stay level.
export default memo(function ChainTile({ offer, dismiss, place, placeSlot = false, via = false, footerWidth = 0 }: { /** The list's longest redemption label (cardFooterWidth), so its cards agree on "Details". */ footerWidth?: number; offer: OfferDocument; /** The list shows distances: keep the line even without one. */ placeSlot?: boolean; dismiss?: () => void; /** Home search: a line saying the offer is honoured through the Raayonit Card. */ via?: boolean; /** Under a position filter: the closest branch's city and distance. */ place?: { city: string; distance: string } | null }) {
  const { t, lang } = useLang()
  const [failed, setFailed] = useState(false)
  const { fontScale } = useWindowDimensions()
  const line = { height: 16 * fontScale }
  const listLines = (place || placeSlot ? 1 : 0) + (via ? 1 : 0)
  const label = localizedBusinessName(offer, lang).text
  const url = offer.imageUrl
  const source = failed || !url ? MARK : bundledBrandImage(url) ?? { uri: secureImageUrl(url) }
  const photo = offer.logoKind === 'photo'
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={[label, kashrutCardText(offer, t)].filter(Boolean).join(', ')} onPress={() => openAfterSheet(dismiss, () => openOffer(offer))} style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
      <View style={styles.stage}>
        <BrandMedia source={source} cover={!failed && !!url && photo} recyclingKey={offer.id} onError={() => setFailed(true)} />
      </View>
      <View style={styles.body}>
        <View style={{ flexGrow: 1, minHeight: 78 * fontScale + listLines * (16 * fontScale + 3) }}>
          {offer.raayonitCategory && (
            <View style={line}>
              <AppText autoDir numberOfLines={1} style={styles.count}>{raayonitCategoryCardName(offer.raayonitCategory, lang)}</AppText>
            </View>
          )}
          <AppText autoDir numberOfLines={2} style={[styles.name, !!offer.raayonitCategory && styles.nameBelow]}>{label}</AppText>
          {place && (
            <View style={[styles.nearRow, line]}>
              <LineIcon name="pin" size={12} color={colors.brand} strokeWidth={1.75} />
              <AppText autoDir numberOfLines={1} style={styles.nearText}>{place.city ? `${place.city} · ${isolateLtr(place.distance)}` : isolateLtr(place.distance)}</AppText>
            </View>
          )}
          {via && (
            <View style={[styles.nearRow, line]}>
              <LineIcon name="creditCard" size={12} color={colors.textFaint} strokeWidth={1.75} />
              <AppText autoDir numberOfLines={1} style={styles.viaText}>{t('home_via_raayonit')}</AppText>
            </View>
          )}
          <KashrutLine offer={offer} />
        </View>
        <View style={styles.footRow}>
          <View style={styles.redeemSlot}>
            <View style={{ width: footerWidth * fontScale }} />
            <AppText numberOfLines={1} style={styles.redeem}>{t(redemptionCardLabelKey(offer))}</AppText>
          </View>
          <View style={styles.details}>
            {/* The word wraps out of this one-line box, and is clipped, when it does not fit whole beside the label: the chevron stays. */}
            <View style={[styles.wordBox, line]}>
              <View style={[styles.wordStrut, line]} />
              <AppText numberOfLines={1} style={styles.detailsText}>{t('raayonit_details_link')}</AppText>
            </View>
            <DirectionalIcon name="chevronEnd" size={14} color={colors.brand} strokeWidth={2} />
          </View>
        </View>
      </View>
    </Pressable>
  )
})

const styles = StyleSheet.create({
  pressed: { opacity: 0.75 },
  // The frame: white, hairline border, 16pt corners, a whisper of elevation; the picture is clipped to it.
  card: { flexGrow: 1, width: '100%', borderRadius: 16, borderCurve: 'continuous', borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#FFFFFF', overflow: 'hidden', shadowColor: '#0B1B3D', shadowOpacity: 0.05, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 1, ...webOnly({ cursor: 'pointer' }) },
  stage: { aspectRatio: 16 / 10, backgroundColor: '#EEF2F7', overflow: 'hidden' },
  // Grows with the card; the footer's auto margin takes any slack.
  body: { flexGrow: 1, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 10 },
  name: { fontSize: 15, lineHeight: 20, fontWeight: '600', letterSpacing: -0.3, color: colors.textStrong },
  nameBelow: { marginTop: 3 },
  count: { fontSize: 12, lineHeight: 16, color: '#64748B' },
  nearRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 3 },
  nearText: { flexShrink: 1, fontSize: 12, lineHeight: 16, fontWeight: '600', color: colors.brand },
  viaText: { flexShrink: 1, fontSize: 12, lineHeight: 16, fontWeight: '500', color: '#64748B' },
  footRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 'auto', paddingTop: 8 },
  redeemSlot: { flexShrink: 1, minWidth: 0 },
  redeem: { fontSize: 12, lineHeight: 16, color: '#475569' },
  details: { flex: 1, minWidth: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 2 },
  wordBox: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', overflow: 'hidden' },
  wordStrut: { width: 1 },
  detailsText: { fontSize: 12, lineHeight: 16, fontWeight: '700', color: colors.brand },
})
