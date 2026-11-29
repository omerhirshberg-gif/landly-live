import { memo, useMemo, useState } from 'react'
import { ScrollView, StyleSheet, View, type ImageSourcePropType } from 'react-native'
import { useRouter } from 'expo-router'
import type { OfferDocument } from '@shared/firebase/offers'
import { RAAYONIT_HUB } from '@shared/offers/offerRoutes'
import { logoWallOffers } from '@shared/home/logoWall'
import { isolateLtr } from '@shared/home/superShowcase'
import { roundedCount } from '@shared/offers/raayonitPreview'
import { localizedBusinessName } from '@shared/business/businessText'
import BrandMedia from './BrandMedia'
import ScalePressable from './ScalePressable'
import SectionHeader from './SectionHeader'
import { useLang } from '../i18n/LangProvider'
import { openOffer } from '../lib/openOffer'
import { brandImageSource } from '../lib/raayonitBrandImages'
import { useLayout } from '../lib/useLayout'
import { colors } from '../theme'

const MARK = require('../../assets/images/raayonit-logo.png') as ImageSourcePropType

// One flat white tile: the chain's logo alone (no blurred backdrop), or the Raayonit mark if that logo can't load, never an empty grey box.
function LogoTile({ offer, name }: { offer: OfferDocument; name: string }) {
  const [failed, setFailed] = useState(false)
  const source = failed ? MARK : brandImageSource(offer.imageUrl) ?? MARK
  return (
    <ScalePressable accessibilityRole="button" accessibilityLabel={name} onPress={() => openOffer(offer)} style={styles.tile}>
      <BrandMedia source={source} flat recyclingKey={offer.id} inset={10} onError={() => setFailed(true)} />
    </ScalePressable>
  )
}

// Home's "Where your card works" (web: components/home/BrandLogoWall.tsx): a strip of real chain logos on white tiles, as a gift-card shop shows
// where its card is accepted. A tile opens that chain's offer screen; the header's link opens the hub. Nothing renders without logos.
export default memo(function BrandLogoWall({ offers }: { offers: OfferDocument[] }) {
  const { t, lang } = useLang()
  const router = useRouter()
  const { paddingLeft, paddingRight } = useLayout()
  const tiles = useMemo(() => logoWallOffers(offers), [offers])
  if (tiles.length < 4) return null
  return (
    <View>
      <SectionHeader
        title={t('home_logo_wall_title')}
        action={t('businesses_see_all').replace('{count}+', isolateLtr(`${roundedCount(offers.length)}+`))}
        onAction={() => router.push(RAAYONIT_HUB)}
      />
      <View style={{ marginLeft: -paddingLeft, marginRight: -paddingRight }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} showsVerticalScrollIndicator={false} contentContainerStyle={[styles.row, { paddingLeft, paddingRight }]}>
          {tiles.map((o) => {
            return <LogoTile key={o.id} offer={o} name={localizedBusinessName(o, lang).text} />
          })}
        </ScrollView>
      </View>
    </View>
  )
})

const styles = StyleSheet.create({
  row: { gap: 10, paddingVertical: 4 },
  tile: { width: 104, height: 72, borderRadius: 16, borderCurve: 'continuous', borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#FFFFFF', overflow: 'hidden' },
})
