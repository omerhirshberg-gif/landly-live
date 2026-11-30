import { useMemo } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { useRouter } from 'expo-router'
import type { OfferDocument } from '@shared/firebase/offers'
import { searchHome } from '@shared/perks/homeSearch'
import { badgeKm, nearestBranchLabel, type LocationFilter } from '@shared/perks/locationFilter'
import { RAAYONIT_HUB } from '@shared/offers/offerRoutes'
import AppText from './AppText'
import ChainTile from './ChainTile'
import DirectionalIcon from './DirectionalIcon'
import OfferCard from './OfferCard'
import { useLang } from '../i18n/LangProvider'
import { openOffer } from '../lib/openOffer'
import { colors } from '../theme'

// What a search typed on Home shows (web: components/home/HomeSearchResults.tsx): GoLandly's own perks first, then the Raayonit Card businesses
// ("Via Raayonit Card"), nearest branch first under a location filter, with the unmapped nationwide chains apart, and a link to the hub.
export default function HomeSearchResults({ offers, query, filter }: { offers: readonly OfferDocument[]; query: string; filter: LocationFilter | null }) {
  const { t, lang } = useLang()
  const router = useRouter()
  const result = useMemo(() => searchHome(offers, query, filter, t as never, lang), [offers, query, filter, t, lang])
  if (!result) return null
  const { direct, raayonit, nationwide } = result
  const none = direct.length + raayonit.length + nationwide.length === 0
  return (
    <View style={styles.wrap}>
      {none && <AppText style={styles.empty}>{t('home_search_empty').replace('{q}', query.trim())}</AppText>}
      {direct.length > 0 && (
        <View style={styles.block}>
          <AppText accessibilityRole="header" style={styles.title}>{t('home_search_direct_title')}</AppText>
          {direct.map((o) => (
            <OfferCard key={o.id} offer={o} onOpen={openOffer} showCategoryBadge distanceKm={badgeKm(o, filter)} />
          ))}
        </View>
      )}
      {raayonit.length > 0 && (
        <View style={styles.block}>
          <AppText accessibilityRole="header" style={styles.title}>{t('home_search_raayonit_title')}</AppText>
          {raayonit.map((o) => <ChainTile key={o.id} offer={o} via place={nearestBranchLabel(o, filter, lang)} />)}
        </View>
      )}
      {nationwide.length > 0 && (
        <View style={styles.block}>
          <AppText accessibilityRole="header" style={styles.title}>{t('home_search_nationwide_title')}</AppText>
          {nationwide.map((o) => <ChainTile key={o.id} offer={o} via />)}
        </View>
      )}
      <Pressable accessibilityRole="link" onPress={() => router.push({ pathname: RAAYONIT_HUB, params: { q: query.trim() } } as never)} style={({ pressed }) => [styles.browse, pressed && styles.pressed]}>
        <AppText style={styles.browseText}>{t('home_search_browse_all')}</AppText>
        <DirectionalIcon name="chevronEnd" size={14} color={colors.brand} strokeWidth={2} />
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: 20, marginTop: 8 },
  block: { gap: 12 },
  title: { fontSize: 17, lineHeight: 24, fontWeight: '700', color: colors.heading },
  empty: { fontSize: 15, lineHeight: 22, color: colors.body, textAlign: 'center', marginTop: 24 },
  browse: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: 44 },
  browseText: { fontSize: 14, fontWeight: '700', color: colors.brand },
  pressed: { opacity: 0.75 },
})
