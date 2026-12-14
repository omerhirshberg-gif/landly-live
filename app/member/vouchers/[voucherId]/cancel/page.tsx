import type { Metadata } from 'next'
import CancelVoucher from '@/components/member/CancelVoucher'

export const metadata: Metadata = { title: { absolute: 'Cancel order | GoLandly' }, robots: { index: false } }

export default function CancelVoucherPage() {
  return <CancelVoucher />
}
