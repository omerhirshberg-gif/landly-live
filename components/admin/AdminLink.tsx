'use client'

// next/link for the admin portal: an `/admin/...` href opens under the secret prefix the browser uses (lib/admin/adminNavigation.tsx).
// Admin files import Link from here instead of next/link (tests/unit/adminSecretPath.test.ts).
import NextLink from 'next/link'
import type { ComponentProps } from 'react'
import { toPublicAdminPath } from '@/lib/admin/adminPaths'
import { useAdminBase } from '@/lib/admin/adminNavigation'

type Props = ComponentProps<typeof NextLink>

export default function AdminLink({ href, ...props }: Props) {
  const base = useAdminBase()
  const mapped = typeof href === 'string'
    ? toPublicAdminPath(href, base)
    : { ...href, ...(typeof href.pathname === 'string' ? { pathname: toPublicAdminPath(href.pathname, base) } : {}) }
  return <NextLink href={mapped} {...props} />
}
