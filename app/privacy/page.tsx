import type { Metadata } from 'next'
import { Suspense } from 'react'
import Navbar from '@/components/layout/Navbar'
import LegalBar from '@/components/layout/LegalBar'
import BackToSettings from '@/components/settings/BackToSettings'
import LocalizedPrivacyPolicy from '@/components/legal/LocalizedPrivacyPolicy'

// The whole English policy is in the first HTML response, so it reads without
// JavaScript (in-app browsers, Google's OAuth reviewers); on the client it
// switches to the member's language.
export const metadata: Metadata = {
  title: 'Privacy Policy',
  description:
    'How GoLandly collects, uses, shares, protects and deletes personal information, including Google user data received through Sign in with Google, passkeys and the biometric app lock.',
  alternates: { canonical: 'https://www.golandly.com/privacy' },
  robots: { index: true, follow: true },
}

export default function PrivacyPage() {
  return (
    <>
      <Navbar />
      <main
        className="member-canvas below-header overflow-x-hidden"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div
          className="mx-auto w-full max-w-[832px] py-6 sm:py-12"
          style={{ paddingLeft: 'max(16px, env(safe-area-inset-left))', paddingRight: 'max(16px, env(safe-area-inset-right))' }}
        >
          <Suspense fallback={null}>
            <BackToSettings className="mb-3 sm:mb-6" />
          </Suspense>
          <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-12 shadow-card">
            <LocalizedPrivacyPolicy />
          </div>
        </div>
      </main>
      <LegalBar />
    </>
  )
}
