'use client'

import type { MouseEvent } from 'react'
import { useLang } from '@/lib/i18n/useLang'

// The first Tab stop on every page (WCAG 2.4.1): moves focus to the page's <main>, past the navigation.
export default function SkipLink() {
  const { t } = useLang()
  const skip = (event: MouseEvent) => {
    const main = document.querySelector('main')
    if (!main) return
    event.preventDefault()
    main.setAttribute('tabindex', '-1')
    main.focus()
  }
  return (
    <a href="#main-content" onClick={skip} className="skip-link">
      {t('skip_to_content')}
    </a>
  )
}
