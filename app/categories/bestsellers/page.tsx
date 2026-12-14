'use client'

import Navbar from '@/components/layout/Navbar'
import { Award } from 'lucide-react'
import OfferListView from '@/components/discover/OfferListView'
import { landlyOffers } from '@/lib/offers/discoverTab'
import { useLang } from '@/lib/i18n/useLang'
import { getBestsellerOffers } from '@/lib/firebase/offers'

export default function BestsellerOffersPage() {
  const { t } = useLang()

  return (
    <>
      <Navbar />
      <main className="below-header member-canvas">
        <OfferListView icon={Award} title={t('row_bestsellers')} depKey="bestsellers" fetchOffers={() => getBestsellerOffers().then(landlyOffers)} />
      </main>
    </>
  )
}
