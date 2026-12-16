'use client'

import { ACCESSIBILITY_CONTACT, ACCESSIBILITY_SECTIONS, accessibilityWhatsAppLink } from '@/lib/legal/accessibilityStatement'
import { useLang } from '@/lib/i18n/useLang'

// /accessibility in the member's language (server HTML is English, as on /privacy). The app renders the same sections
// (landly-mobile/src/app/settings/accessibility.tsx). The coordinator sits beside the statement from lg.
export default function AccessibilityStatement() {
  const { t, lang } = useLang()
  const contact = ACCESSIBILITY_SECTIONS.find((s) => s.id === 'contact')!

  return (
    <div lang={lang} dir={lang === 'he' ? 'rtl' : 'ltr'} className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start lg:gap-8">
      <article className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-[0_8px_30px_rgb(0,0,0,0.04)] sm:p-10">
        <h1 className="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">{t('a11y_title')}</h1>
        <p className="mt-1 text-sm text-slate-500">{t('a11y_updated_label')} {t('a11y_updated_date')}</p>
        <p className="mt-5 max-w-3xl text-base leading-7 text-slate-700">{t('a11y_intro')}</p>
        {ACCESSIBILITY_SECTIONS.filter((s) => s.id !== 'contact').map((section) => (
          <section key={section.id} aria-labelledby={`a11y-${section.id}`} className="mt-8">
            <h2 id={`a11y-${section.id}`} className="text-lg font-bold text-ink">{t(section.heading)}</h2>
            {section.paragraphs?.map((key) => <p key={key} className="mt-2 max-w-3xl text-base leading-7 text-slate-700">{t(key)}</p>)}
            {section.items && (
              <ul className="mt-2 max-w-3xl list-disc space-y-1.5 ps-5 text-base leading-7 text-slate-700 marker:text-slate-500">
                {section.items.map((key) => <li key={key}>{t(key)}</li>)}
              </ul>
            )}
          </section>
        ))}
      </article>

      <section aria-labelledby="a11y-contact" className="rounded-3xl border border-slate-200/80 bg-gradient-to-br from-blue-50/40 to-indigo-50/20 p-6 lg:sticky lg:top-[calc(var(--header-offset)+1rem)]">
        <h2 id="a11y-contact" className="text-lg font-bold text-ink">{t(contact.heading)}</h2>
        {contact.paragraphs?.map((key) => <p key={key} className="mt-2 text-sm leading-6 text-slate-700">{t(key)}</p>)}
        <dl className="mt-4 divide-y divide-slate-200/80 border-t border-slate-200/80">
          {ACCESSIBILITY_CONTACT.map((row) => {
            const value = row.valueKey ? t(row.valueKey) : row.value!
            const whatsapp = row.kind === 'whatsapp'
            const href = whatsapp ? accessibilityWhatsAppLink(t('a11y_whatsapp_message')) : row.kind === 'email' ? `mailto:${value}` : null
            return (
              <div key={row.kind} className="py-3">
                <dt className="text-xs font-semibold text-slate-500">{t(row.label)}</dt>
                <dd className="mt-0.5 text-base font-bold text-ink">
                  {href ? (
                    <a
                      href={href}
                      {...(whatsapp && { target: '_blank', rel: 'noopener noreferrer', 'aria-label': `${t(row.label)}: ${value}. ${t('a11y_whatsapp_hint')}` })}
                      className="inline-flex min-h-11 items-center text-brand underline-offset-4 hover:underline"
                    >
                      <bdi dir="ltr">{value}</bdi>
                    </a>
                  ) : value}
                </dd>
              </div>
            )
          })}
        </dl>
      </section>
    </div>
  )
}
