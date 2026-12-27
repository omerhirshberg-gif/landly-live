'use client'

import { formatIsraeliDateTime } from '@/lib/admin/formatDate'
import { useAdminT } from '@/lib/admin/translations'
import { adminCategoryOf } from '@/lib/inventory/raayonitCardGroups'
import { isRaayonitCategoryId, raayonitCategoryName } from '@/lib/offers/raayonitCategories'
import type { Card } from '@/components/admin/inventory/useRaayonitCards'

/** A business's name, kind, branches and Raayonit categories (its own first, then the others it is listed under), and when it was archived. */
export default function CardInfo({ card }: { card: Card }) {
  const { t, locale } = useAdminT()
  const own = adminCategoryOf(card.raayonitCategories)
  const names = [own, ...card.raayonitCategories.filter((id) => id !== own)].filter(isRaayonitCategoryId).map((id) => raayonitCategoryName(id, locale))
  const general = card.perkScope === 'multi_chain'
  return (
    <div className="min-w-0 flex-1">
      <p className="line-clamp-2 text-sm font-semibold text-adm-text"><bdi dir="auto">{card.title}</bdi></p>
      <p className="mt-0.5 text-xs text-adm-muted">
        {t(general ? 'rc.general' : 'rc.brand')}
        {card.chainsCount > 0 ? <> · <bdi dir="ltr" className="tabular-nums">{card.chainsCount}</bdi> {t(general ? 'rc.chains' : 'rc.branches')}</> : null}
        {!general && names.length > 1 ? <> · {t('rc.alsoIn')} {names.slice(1).join(', ')}</> : null}
      </p>
      {card.tab === 'archive' && (
        <p className="mt-0.5 text-xs text-adm-muted">{t('rc.archivedReason')} · {t('rc.removedOn')} <bdi dir="ltr" className="tabular-nums">{formatIsraeliDateTime(card.archivedAt)}</bdi></p>
      )}
    </div>
  )
}
