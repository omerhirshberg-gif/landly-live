'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { MoreHorizontal, Plus } from 'lucide-react'
import { scrollRevealIntoView } from '@/lib/admin/scrollReveal'
import type { StockCard } from '@/lib/admin/stockCards'
import { useAdminT } from '@/lib/admin/translations'
import Alert from '@/components/admin/Alert'
import { CardSkeletons } from '@/components/admin/Card'
import PageHeader from '@/components/admin/PageHeader'
import RowActionsMenu from '@/components/admin/RowActionsMenu'
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from '@/components/admin/formStyles'
import BusinessesTab from '@/components/admin/inventory/BusinessesTab'
import InventoryTabs, { parseInventoryTab, type InventoryTab } from '@/components/admin/inventory/InventoryTabs'
import NewVoucherTypeSheet from '@/components/admin/inventory/NewVoucherTypeSheet'
import PendingReviewTab from '@/components/admin/inventory/PendingReviewTab'
import RaayonitStockModal from '@/components/admin/inventory/RaayonitStockModal'
import RaayonitSyncPanel, { useSyncStatus } from '@/components/admin/inventory/RaayonitSyncPanel'
import Rich from '@/components/admin/inventory/Rich'
import ShowRaayonitDialog from '@/components/admin/inventory/ShowRaayonitDialog'
import StockTab from '@/components/admin/inventory/StockTab'
import { useRaayonitCards } from '@/components/admin/inventory/useRaayonitCards'
import { useStock } from '@/components/admin/inventory/useStock'

// Raayonit vouchers: one header (status, Add codes, and everything rarely used behind one menu) over four tabs. Stock & codes, the single
// list of changes to approve, the businesses, and the two syncs. The open tab is in the address (?tab=), so a reload keeps it.
export default function InventoryPage() {
  const { t } = useAdminT()
  const [tab, setTab] = useState<InventoryTab>('stock')
  const [notice, setNotice] = useState<string | null>(null)
  // 'any': every stock, split by the sheet's amounts; otherwise the one stock it was opened from.
  const [adding, setAdding] = useState<StockCard | 'any' | null>(null)
  const [creating, setCreating] = useState(false)
  const [switching, setSwitching] = useState(false)
  const stock = useStock()
  const reloadStock = stock.reload
  const store = useRaayonitCards(useCallback(() => void reloadStock(), [reloadStock]))
  const sync = useSyncStatus()
  const fileRef = useRef<HTMLInputElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  useEffect(() => { setTab(parseInventoryTab(new URLSearchParams(window.location.search).get('tab'))) }, [])
  const select = (next: InventoryTab) => {
    setTab(next)
    const url = new URL(window.location.href)
    if (next === 'stock') url.searchParams.delete('tab')
    else url.searchParams.set('tab', next)
    window.history.replaceState(window.history.state, '', url)
    scrollRevealIntoView(panelRef.current, 'top')
  }

  const { data, cards } = stock
  const active = store.cards === null ? null : store.directory.active.length
  const displayOn = data ? data.raayonitDisplay : null

  return (
    <>
      <PageHeader
        visibleTitle
        title={t('route.Inventory')}
        className="!mb-2 !border-b-0 !pb-3"
        subtitle={
          <p data-testid="inventory-status">
            {active === null ? t('inv.status.loading') : <Rich text={t('inv.status.active')} vars={{ n: active }} />}
            {sync.health !== 'loading' && <> · <span className={sync.health === 'problem' ? 'font-semibold text-adm-warn' : ''}>{t(`inv.status.sync.${sync.health}`)}</span></>}
          </p>
        }
        actions={
          <div className="flex w-full gap-2 sm:w-auto">
            <button type="button" className={`${PRIMARY_BUTTON} flex-1 sm:flex-none`} onClick={() => setAdding('any')} disabled={cards.length === 0}>
              <Plus className="size-4" strokeWidth={2} aria-hidden="true" />{t('inv.uploadRaayonit')}
            </button>
            <RowActionsMenu
              label={t('inv.more')}
              triggerClassName={`${SECONDARY_BUTTON} !px-4`}
              trigger={<><MoreHorizontal className="size-5" strokeWidth={1.75} aria-hidden="true" /><span className="hidden sm:inline">{t('inv.more')}</span></>}
              actions={[
                { label: t('inv.raayonit.new'), icon: 'fa-plus', onSelect: () => setCreating(true) },
                { label: t('rc.uploadSheet'), icon: 'fa-file-arrow-up', onSelect: () => fileRef.current?.click() },
                { label: t('rc.template'), icon: 'fa-download', onSelect: () => void store.downloadTemplate() },
                ...(displayOn === null ? [] : [{ label: t(displayOn ? 'inv.show.menuOn' : 'inv.show.menuOff'), icon: displayOn ? 'fa-eye' : 'fa-eye-slash', danger: true, onSelect: () => setSwitching(true) }]),
              ]}
            />
            <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { void store.readSheet(e.target.files?.[0]); e.target.value = '' }} />
          </div>
        }
      />
      {data && !data.encryptionConfigured && (
        <Alert tone="warning" className="mb-4">
          <bdi dir="ltr" className="font-mono">POOL_CODES_KEY</bdi> {t('inv.keyMissing')} <bdi dir="ltr" className="font-mono">openssl rand -base64 32</bdi>.
        </Alert>
      )}
      {store.busy === 'sheet' && <Alert tone="warning" className="mb-4">{t('rc.syncing')}</Alert>}
      {notice && <Alert tone="success" className="mb-4">{notice}</Alert>}
      {store.message && <Alert tone={store.message.tone} className="mb-4">{store.message.text}</Alert>}

      <InventoryTabs tab={tab} onSelect={select} counts={{ ...(store.pendingCount > 0 ? { review: store.pendingCount } : {}), ...(active !== null ? { businesses: active } : {}) }} />
      <div id="inv-panel" ref={panelRef} role="tabpanel" aria-labelledby={`inv-tab-${tab}`} className="scroll-mt-24 lg:scroll-mt-20">
        {tab === 'stock' && (stock.failed ? (
          <Alert><p>{t('inv.loadFailed')}</p><button type="button" className="mt-1 min-h-11 font-semibold underline" onClick={() => void reloadStock()}>{t('rc.rv.retry')}</button></Alert>
        ) : !data ? (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3"><CardSkeletons count={3} className="h-60" /></div>
        ) : (
          <StockTab cards={cards} batches={data.batches} alerts={data.alerts} onAddCodes={setAdding} onNewType={() => setCreating(true)} onChanged={reloadStock} />
        ))}
        {tab === 'review' && <PendingReviewTab store={store} displayOn={displayOn} />}
        {tab === 'businesses' && <BusinessesTab store={store} />}
        {tab === 'sync' && <RaayonitSyncPanel sync={sync} approval={store.pendingCount} onChanged={() => { void store.load(); void reloadStock() }} />}
      </div>

      {creating && <NewVoucherTypeSheet onClose={() => setCreating(false)} onDone={() => { setCreating(false); void reloadStock() }} />}
      {switching && displayOn !== null && <ShowRaayonitDialog on={displayOn} onClose={() => setSwitching(false)} onDone={(message) => { setSwitching(false); setNotice(message); void reloadStock() }} />}
      {adding && <RaayonitStockModal stocks={cards} fixed={adding === 'any' ? undefined : adding} onClose={() => setAdding(null)} onDone={(message) => { setAdding(null); setNotice(message); void reloadStock() }} />}
    </>
  )
}
