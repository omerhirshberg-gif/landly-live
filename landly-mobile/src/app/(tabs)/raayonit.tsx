import { ScrollView, StyleSheet, useWindowDimensions } from 'react-native'
import { Redirect, useLocalSearchParams } from 'expo-router'
import { useRaayonitGate } from '@shared/flags/raayonitDisplayStore'
import { isFlagship, isRaayonitOffer } from '@shared/offers/discoverTab'
import { useOffers } from '@shared/offers/useOffers'
import { useMemo, useRef, useState } from 'react'
import RaayonitHero from '../../components/RaayonitHero'
import TabScreen from '../../components/TabScreen'
import ScreenTitleRow from '../../components/ScreenTitleRow'
import RaayonitTab from '../../components/RaayonitTab'
import { useLang } from '../../i18n/LangProvider'
import { useLayout } from '../../lib/useLayout'
import { isWeb } from '../../lib/webStyles'
import { header } from '../../theme'

// The Raayonit Card tab (web: app/raayonit/page.tsx): the purchase block with its 1-tap Buy, then the search, all 18 Raayonit categories
// and the full grid of chains. `?category=` pre-selects a category. It is the one /raayonit route (a group adds nothing to the URL), so deep
// links and every `router.push('/raayonit')` land on the tab.
export { default as ErrorBoundary } from '../../components/RouteErrorBoundary'

// The admin switch (raayonitDisplay) closes the route itself, not just the tab: a deep link or a pending push lands on Home.
export default function RaayonitTabScreen() {
  const gate = useRaayonitGate()
  if (gate === 'off') return <Redirect href="/" />
  if (gate === 'pending') return null
  return <RaayonitTabContent />
}

function RaayonitTabContent() {
  const { t } = useLang()
  const { paddingLeft, paddingRight } = useLayout()
  const { category, landly, q } = useLocalSearchParams<{ category?: string; landly?: string; q?: string }>()
  const { offers } = useOffers()
  const raayonit = useMemo(() => (offers ?? []).filter(isRaayonitOffer), [offers])
  const flagship = useMemo(() => raayonit.find(isFlagship) ?? null, [raayonit])
  const chains = useMemo(() => raayonit.filter((o) => !isFlagship(o)), [raayonit])
  const scroller = useRef<ScrollView>(null)
  // The scroll view's tallest height (Android's shrinks while the keyboard is up); a rotation or a fold starts it over.
  const { width } = useWindowDimensions()
  const [size, setSize] = useState({ width: 0, height: 0 })
  return (
    <TabScreen>
      <ScrollView
        ref={scroller}
        onLayout={(e) => { const { height } = e.nativeEvent.layout; setSize((s) => (s.width !== width || height > s.height ? { width, height } : s)) }}
        // react-native-web blurs on every scroll in this mode, the search's own included, so it is for the apps only.
        keyboardDismissMode={isWeb ? 'none' : 'on-drag'}
        showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} contentInsetAdjustmentBehavior="automatic" keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, { paddingLeft, paddingRight }]}>
        <ScreenTitleRow title={t('raayonit_page_title')} style={styles.title} />
        <RaayonitHero offer={flagship} buy />
        <RaayonitTab key={`${category ?? 'all'}|${landly ?? ''}|${q ?? ''}`} offers={chains} initialCategory={category} initialLandly={landly} initialQuery={q} scroller={scroller} viewport={size.height} />
      </ScrollView>
    </TabScreen>
  )
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingTop: header.top, paddingBottom: 24 },
  title: { marginBottom: header.gap },
})
