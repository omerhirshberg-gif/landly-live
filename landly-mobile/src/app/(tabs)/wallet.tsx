import { useEffect, useState, type ReactNode } from 'react'
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useAuth } from '@shared/firebase/useAuth'
import { useMemberProfile } from '@shared/firebase/useMemberProfile'
import { useVouchers } from '@shared/firebase/VouchersProvider'
import type { VoucherDocument } from '@shared/firebase/vouchers'
import { totalSaved } from '@shared/member/savings'
import { splitWalletLists } from '@shared/vouchers/walletLists'
import AppText from '../../components/AppText'
import Button from '../../components/Button'
import DashboardStats from '../../components/DashboardStats'
import FeedCell, { feedColumnWrapper } from '../../components/FeedCell'
import Notice from '../../components/Notice'
import RedeemedPass from '../../components/RedeemedPass'
import PastPass from '../../components/PastPass'
import TabScreen from '../../components/TabScreen'
import ScreenTitleRow from '../../components/ScreenTitleRow'
import SegmentBadge from '../../components/SegmentBadge'
import SegmentedControl from '../../components/SegmentedControl'
import VoucherPass from '../../components/VoucherPass'
import { PassListSkeleton } from '../../components/Skeleton'
import { useLang } from '../../i18n/LangProvider'
import { PASS_ICONS } from '../../lib/categoryGlyphs'
import { useLayout } from '../../lib/useLayout'
import { colors, header } from '../../theme'
import LineIcon, { type LineIconName } from '../../components/LineIcon'

type Voucher = VoucherDocument & { id: string }
type PassTab = 'perks' | 'redeemed' | 'past'

// The member dashboard (web: /member): the My Pass title and customer-type
// badge (no welcome: Home already greets the member), the Active / Redeemed / Saved snapshot, then My Perks (scannable passes)
// and Redeemed. Both lists are live from Firestore: a purchase on the
// website appears within moments, and a pass the business redeems moves
// across the same way.
export default function WalletScreen() {
  const { t } = useLang()
  // Passes two to a row on an unfolded foldable, three on a tablet; the key
  // remounts the list when folding changes the count, as numColumns requires.
  const { columns, paddingLeft, paddingRight } = useLayout()
  const { user } = useAuth()
  const router = useRouter()
  const { loaded, profile } = useMemberProfile(user)
  const [tab, setTab] = useState<PassTab>('perks')
  const [saved, setSaved] = useState<number | null>(null)
  // The shared listeners (Home reads the same active list); pull-to-refresh re-opens them after an error.
  const { active, redeemed, closed, failed, reload } = useVouchers({ redeemed: true })
  // Read once per mount (render stays pure); a pass past its date moves to Past.
  const [now] = useState(Date.now)
  const { usable, past } = splitWalletLists(active, closed, now)

  // Savings count from purchase (lib/member/savings.ts): active and redeemed passes alike.
  useEffect(() => {
    if (!user || !active || !redeemed) return
    let cancelled = false
    totalSaved(user.uid, [...active, ...redeemed])
      .then((amount) => {
        if (!cancelled) setSaved(amount)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [user, active, redeemed])

  const list = tab === 'perks' ? usable : tab === 'redeemed' ? redeemed : past

  return (
    <TabScreen>
      <FlatList<Voucher>
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
        key={'cols-' + columns}
        data={list ?? []}
        keyExtractor={(voucher) => voucher.id}
        numColumns={columns}
        columnWrapperStyle={feedColumnWrapper(columns)}
        renderItem={({ item }) => (
          <FeedCell>{tab === 'perks' ? <VoucherPass voucher={item} /> : tab === 'redeemed' ? <RedeemedPass voucher={item} /> : <PastPass voucher={item} now={now} />}</FeedCell>
        )}
        contentContainerStyle={[styles.content, { paddingLeft, paddingRight }]}
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={<RefreshControl refreshing={false} onRefresh={reload} tintColor={colors.brand} />}
        ListHeaderComponent={
          <View style={styles.header}>
            <View style={styles.identity}>
              <ScreenTitleRow title={t('pass_screen_title')} style={styles.titleRow} />
              {/* The badge waits for the profile read, so a fallback never flashes first; its slot holds the space. */}
              <View style={styles.badgeSlot}>
                {loaded && <SegmentBadge customerType={profile?.customerType} customerTypeOther={profile?.customerTypeOther} />}
              </View>
            </View>

            <DashboardStats activePerks={usable?.length ?? null} redeemed={redeemed?.length ?? null} saved={saved} />

            <SegmentedControl
              tone="brand"
              value={tab}
              onChange={setTab}
              options={[
                { value: 'perks', label: t('dash_tab_perks') },
                { value: 'redeemed', label: t('dash_tab_redeemed') },
                { value: 'past', label: t('dash_tab_past') },
              ]}
            />
            {failed && <Notice message={t('mobile_load_error')} />}
          </View>
        }
        ListEmptyComponent={
          list === null ? (
            failed ? null : <PassListSkeleton />
          ) : tab === 'perks' ? (
            <EmptyState icon={PASS_ICONS.emptyActive} title={t('dash_perks_empty_title')} sub={t('dash_perks_empty_sub')}>
              <Button label={t('nav_cta')} onPress={() => router.navigate({ pathname: '/perks', params: { cat: '', sort: '' } })} />
            </EmptyState>
          ) : tab === 'redeemed' ? (
            <EmptyState icon={PASS_ICONS.emptyRedeemed} title={t('dash_redeemed_empty_title')} sub={t('dash_redeemed_empty_sub')} />
          ) : (
            <EmptyState icon={PASS_ICONS.emptyRedeemed} title={t('dash_past_empty_title')} sub={t('dash_past_empty_sub')} />
          )
        }
      />
    </TabScreen>
  )
}

function EmptyState({ icon, title, sub, children }: { icon: LineIconName; title: string; sub: string; children?: ReactNode }) {
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}>
        <LineIcon name={icon} size={30} color={colors.brand} strokeWidth={1.75} />
      </View>
      <AppText style={styles.emptyTitle}>{title}</AppText>
      <AppText style={styles.emptySub}>{sub}</AppText>
      {children && <View style={styles.emptyAction}>{children}</View>}
    </View>
  )
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingTop: header.top, paddingBottom: 24, flexGrow: 1 },
  // Title and badge, the stats, then the tabs: header.gap apart, and header.gap before the first pass.
  header: { marginBottom: header.gap, gap: 0 },
  identity: { marginBottom: header.gap, alignItems: 'flex-start', gap: 10 },
  titleRow: { alignSelf: 'stretch' },
  badgeSlot: { minHeight: 26, maxWidth: '100%' },
  empty: { alignItems: 'center', marginTop: 40, paddingHorizontal: 24 },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.borderLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  emptyTitle: { fontSize: 17, fontWeight: '700', color: colors.heading, textAlign: 'center', marginBottom: 4 },
  emptySub: { fontSize: 14, lineHeight: 20, color: colors.body, textAlign: 'center' },
  emptyAction: { alignSelf: 'stretch', marginTop: 20 },
})
