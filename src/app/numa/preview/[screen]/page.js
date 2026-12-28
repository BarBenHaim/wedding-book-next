// /numa/preview/open | guest | book | blessings: the Numa screens with sample data, for looking at them on this computer
// without a database. Not there in a production build.
import { notFound } from 'next/navigation'
import Preview from '@/components/numa/Preview'
import { PAY_AT_END_PRICE } from '@/lib/onboarding'

const SCREENS = ['open', 'guest', 'book', 'blessings', 'render']

export default async function NumaPreviewPage({ params }) {
    const { screen } = await params
    if (process.env.NODE_ENV === 'production' || !SCREENS.includes(screen)) notFound()
    return <Preview screen={screen} price={PAY_AT_END_PRICE} />
}
