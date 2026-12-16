import type { Metadata } from 'next'
import LegalBar from '@/components/layout/LegalBar'

// /support is a client component, so its tab title lives here.
export const metadata: Metadata = { title: 'Support' }

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <LegalBar />
    </>
  )
}
