'use client'

import Link from 'next/link'
import { useAuth } from '@/lib/firebase/useAuth'
import { useLang } from '@/lib/i18n/useLang'
import { TERMS_CANCELLATION_PATH } from '@/lib/legal/termsSections'

const LINKS = [
  { href: '/terms', label: 'nav_terms_link' },
  { href: '/privacy', label: 'nav_privacy_link' },
  { href: '/accessibility', label: 'nav_accessibility' },
  { href: TERMS_CANCELLATION_PATH, label: 'legal_cancel_link' },
  { href: '/support', label: 'nav_support' },
] as const

// The legal links for public pages that have no marketing footer. Guests only:
// members reach the same pages from Settings, the drawer and the avatar menu.
// Nothing renders until auth has answered, so a member never sees it flash.
export default function LegalBar() {
  const { user, loading } = useAuth()
  const { t } = useLang()
  if (loading || user) return null

  return (
    <footer
      data-legal-bar=""
      // The WhatsApp button rises above the bar, so it never covers a link.
      data-floating-clearance=""
      className="border-t border-slate-200/80 bg-white/80 px-4 pt-3 text-xs text-slate-500 backdrop-blur-md"
      style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))' }}
    >
      <nav aria-label={t('footer_nav_label')} className="mx-auto flex max-w-3xl flex-wrap items-center justify-center">
        {/* Each separator rides with the link before it, so a wrapped line never starts with a dot */}
        {LINKS.map((link, i) => (
          <span key={link.href} className="inline-flex items-center">
            <Link
              href={link.href}
              className="tap-target inline-flex min-h-9 items-center font-medium text-slate-600 underline-offset-4 transition-colors duration-150 [@media(hover:hover)]:hover:text-brand [@media(hover:hover)]:hover:underline focus-visible:text-brand focus-visible:underline"
            >
              {t(link.label)}
            </Link>
            {i < LINKS.length - 1 && <span aria-hidden="true" className="mx-2 select-none text-slate-300 sm:mx-2.5">·</span>}
          </span>
        ))}
      </nav>
      <p className="mt-1 text-center">
        © {new Date().getFullYear()} <bdi>GoLandly</bdi>. {t('footer_copyright_notice')}
      </p>
    </footer>
  )
}
