// /numa/open, opening a book for "pay at the end". Exists only while TALI_PAY_AT_END is on.
import { notFound } from 'next/navigation'
import OpenBook from '@/components/numa/OpenBook'
import { printPrice } from '@/lib/onboarding'
import { payAtEndOn } from '@/lib/payAtEnd'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'פתיחת ספר ברכות · Wedding Tales', robots: { index: false, follow: false } }

export default function NumaOpenPage() {
    if (!payAtEndOn()) notFound()
    return <OpenBook price={printPrice()} />
}
