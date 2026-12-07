import { memo, useState } from 'react'
import { Pressable, StyleSheet, View, type ImageSourcePropType } from 'react-native'
import type { OfferDocument } from '@shared/firebase/offers'
import { raayonitCategoryCardName } from '@shared/offers/raayonitCategories'
import { localizedBusinessName } from '@shared/business/businessText'
import { redemptionLabelKey } from '@shared/offers/raayonitRegions'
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

// A venue as a framed white card: the picture edge to edge on top, then the name, the category and a quiet redemption line with "Details".
// No pill boxes and no branch counts inside (the offer page has them). The text flows tightly from the top (web: components/raayonit/ChainTile.tsx):
// the name and the category take the lines they need (up to two each, never cut with "..."), a kashrut line only when a branch is kosher, and
// no blank line is held for any of them. Every card in a row or grid is the same height because the row stretches each card to the tallest
// and the redemption / "Details" footer is pinned to the card's bottom. The place and "via" lines apply to a whole list, so they never make one card taller than its neighbours.
export default memo(function ChainTile({ offer, dismiss, place, via = false }: { offer: OfferDocument; dismiss?: () => void; /** Home search: a line saying the offer is honoured through the Raayonit Card. */ via?: boolean; /** Under a position filter: the closest branch's city and distance. */ place?: { city: string; distance: string } | null }) {
  const { t, lang } = useLang()
  const [failed, setFailed] = useState(false)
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
        <AppText autoDir numberOfLines={2} style={styles.name}>{label}</AppText>
        {offer.raayonitCategory && <AppText autoDir numberOfLines={2} style={styles.count}>{raayonitCategoryCardName(offer.raayonitCategory, lang)}</AppText>}
        <KashrutLine offer={offer} />
        {place && (
          <View style={styles.nearRow}>
            <LineIcon name="pin" size={12} color={colors.brand} strokeWidth={1.75} />
            <AppText autoDir numberOfLines={1} style={styles.nearText}>{place.city ? `${place.city} · ${isolateLtr(place.distance)}` : isolateLtr(place.distance)}</AppText>
          </View>
        )}
        {via && (
          <View style={styles.nearRow}>
            <LineIcon name="creditCard" size={12} color={colors.textFaint} strokeWidth={1.75} />
            <AppText autoDir numberOfLines={1} style={styles.viaText}>{t('home_via_raayonit')}</AppText>
          </View>
        )}
        <View style={styles.footRow}>
          <View style={styles.redeemSlot}>
            <AppText numberOfLines={2} style={styles.redeem}>{t(redemptionLabelKey(offer))}</AppText>
          </View>
          <View style={styles.details}>
            <AppText numberOfLines={1} style={styles.detailsText}>{t('raayonit_details_link')}</AppText>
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
  // Grows with the card (the row stretches it to the tallest neighbour); the footer's auto margin takes the slack, never the text.
  body: { flexGrow: 1, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 10, gap: 3 },
  name: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: colors.textStrong },
  count: { fontSize: 12, lineHeight: 16, color: '#64748B' },
  nearRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  nearText: { flexShrink: 1, fontSize: 12, lineHeight: 16, fontWeight: '600', color: colors.brand },
  viaText: { flexShrink: 1, fontSize: 12, lineHeight: 16, fontWeight: '500', color: '#64748B' },
  footRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 8, marginTop: 'auto', paddingTop: 8 },
  // A one-line label sits on the bottom line, level with "Details"; a two-line one grows upward.
  redeemSlot: { flex: 1, minWidth: 0, justifyContent: 'flex-end' },
  redeem: { fontSize: 12, lineHeight: 16, color: '#475569' },
  details: { flexShrink: 0, flexDirection: 'row', alignItems: 'center', gap: 2 },
  detailsText: { fontSize: 12, lineHeight: 16, fontWeight: '700', color: colors.brand },
})
