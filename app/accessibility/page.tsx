import type { Metadata } from 'next'
import { Suspense } from 'react'
import Navbar from '@/components/layout/Navbar'
import Footer from '@/components/layout/Footer'
import BackToSettings from '@/components/settings/BackToSettings'
import AccessibilityStatement from '@/components/legal/AccessibilityStatement'

export const metadata: Metadata = {
  title: 'Accessibility Statement',
  description: 'How accessible the GoLandly website and app are, their known limitations, and how to reach our accessibility coordinator.',
  alternates: { canonical: 'https://www.golandly.com/accessibility' },
  robots: { index: true, follow: true },
}

export default function AccessibilityPage() {
  return (
    <>
      <Navbar />
      <main id="main-content" className="member-canvas below-header min-h-screen min-h-dvh overflow-x-clip">
        <div
          className="mx-auto w-full max-w-6xl py-6 sm:py-10"
          style={{ paddingLeft: 'max(16px, env(safe-area-inset-left))', paddingRight: 'max(16px, env(safe-area-inset-right))' }}
        >
          <Suspense fallback={null}>
            <BackToSettings className="mb-3 sm:mb-6" />
          </Suspense>
          <AccessibilityStatement />
        </div>
      </main>
      <Footer />
    </>
  )
}
