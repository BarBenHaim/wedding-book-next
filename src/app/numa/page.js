// /numa, the new landing page. It promises "pay at the end", so it exists only while TALI_PAY_AT_END is on.
import { notFound } from 'next/navigation'
import Landing from '@/components/numa/Landing'
import { PRINT_LIST_PRICE, printPrice } from '@/lib/onboarding'
import { payAtEndOn } from '@/lib/payAtEnd'

// the price changes on a date, and the flag is read when the page is asked for
export const dynamic = 'force-dynamic'

export const metadata = {
    title: 'ספר ברכות מודפס, משלמים בסוף · Wedding Tales',
    description: 'כל מי שאוהב אותו, בספר אחד. פותחים בחינם, משלמים רק כשהספר מלא ואהבתם.',
    // not announced anywhere until the owner says so
    robots: { index: false, follow: false },
}

export default function NumaPage() {
    if (!payAtEndOn()) notFound()
    return <Landing price={printPrice()} listPrice={PRINT_LIST_PRICE} />
}
