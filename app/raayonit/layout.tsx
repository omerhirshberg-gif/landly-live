import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { connection } from 'next/server'
import { getPublicRaayonitDisplay } from '@/lib/flags/featureFlags.server'
import LegalBar from '@/components/layout/LegalBar'
import { pageMetadata } from '@/lib/seo/site'

export const metadata: Metadata = pageMetadata({
  title: 'Raayonit Card',
  description: 'The Raayonit Card and every business that accepts it: restaurants, hotels, spas, attractions and more across Israel.',
  path: '/raayonit',
})

// While the admin switch (raayonitDisplay) is off, /raayonit and /raayonit/card send everyone home. Decided per request, so no
// prerendered copy of either page can outlive the switch.
export default async function Layout({ children }: { children: React.ReactNode }) {
  await connection()
  if (!(await getPublicRaayonitDisplay())) redirect('/')
  return (
    <>
      {children}
      <LegalBar />
    </>
  )
}
