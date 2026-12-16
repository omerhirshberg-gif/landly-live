'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { useLang } from '@/lib/i18n/useLang'
import { TranslationKey } from '@/lib/i18n/translations'
import { splitEmails } from '@/lib/legal/bidi'
import { termsSections, TERMS_CANCELLATION_ID } from '@/lib/legal/termsSections'
import { useRaayonitConfirmed } from '@/lib/flags/raayonitDisplayStore'

// The Terms of Service on /terms, from the sections the app's Terms screen
// also renders (lib/legal/termsSections.ts). Client-rendered through useLang
// so it follows the member's language (and RTL for Hebrew); the server HTML
// is the English default. A section's link is website-only: the app's text
// names the same Settings path instead.
const LINKS: Partial<Record<TranslationKey, { href: string; label: TranslationKey }>> = {
  terms_h4: { href: '/settings/delete-account', label: 'terms_p4_link' },
}

// Email addresses keep their left-to-right order inside Hebrew sentences.
function Text({ value }: { value: string }) {
  return <>{splitEmails(value).map((piece, i) => (piece.ltr ? <bdi key={i}>{piece.text}</bdi> : piece.text))}</>
}

export default function TermsContent() {
  const { t, lang, isRtl } = useLang()
  const sections = termsSections(useRaayonitConfirmed())

  // The server HTML is English. Once the member's language is in, the text
  // above the anchor has changed height, so a #cancellation link is re-applied.
  useEffect(() => {
    if (window.location.hash !== `#${TERMS_CANCELLATION_ID}`) return
    document.getElementById(TERMS_CANCELLATION_ID)?.scrollIntoView()
  }, [lang])

  return (
    <article dir={isRtl ? 'rtl' : 'ltr'} className="text-body text-copy leading-relaxed">
      <h1 className="text-2xl sm:text-3xl font-black text-ink mb-2" style={{ letterSpacing: '-0.02em' }}>{t('terms_title')}</h1>
      <p className="text-sm text-slate-500 mb-8">
        <strong className="font-semibold">{t('terms_updated_label')}</strong> <span>{t('terms_updated_date')}</span>
      </p>
      <div className="space-y-7">
        {sections.map((s) => {
          const link = LINKS[s.heading]
          return (
            <section key={s.heading} id={s.heading === 'terms_h2' ? TERMS_CANCELLATION_ID : undefined} className={s.heading === 'terms_h2' ? 'scroll-mt-[calc(var(--header-offset)+1rem)]' : undefined}>
              <h2 className="font-bold text-ink text-lg mb-2">{t(s.heading)}</h2>
              {s.body.map((p) =>
                Array.isArray(p) ? (
                  <p key={p[1]} className="mt-2 first:mt-0"><strong className="text-ink">{t(p[0])}</strong> <span><Text value={t(p[1])} /></span></p>
                ) : (
                  <p key={p}><Text value={t(p)} /></p>
                )
              )}
              {link && (
                <p className="mt-3">
                  <Link href={link.href} className="inline-flex min-h-[44px] items-center gap-2 font-semibold text-brand underline-offset-4 hover:underline">
                    {t(link.label)}
                    <ArrowRight aria-hidden="true" className="h-3.5 w-3.5 rtl:-scale-x-100" strokeWidth={2} />
                  </Link>
                </p>
              )}
            </section>
          )
        })}
      </div>
    </article>
  )
}
