import type { Metadata } from 'next'

// /settings/notifications is a client component, so its tab title lives here.
export const metadata: Metadata = { title: 'Notifications' }

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}
