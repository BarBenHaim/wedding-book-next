// /start — self-serve onboarding: open a free digital blessing book.
// Server shell (SEO metadata) around the client wizard.
import StartWizard from './StartWizard'
import StartMeasure from './StartMeasure'
import { payAtEndOn } from '@/lib/payAtEnd'
import { depositOn } from '@/lib/bookDeposit'

const freeMetadata = {
    title: 'פתיחת ספר ברכות בחינם — Wedding Tales',
    description:
        'צרו ספר ברכות דיגיטלי לאירוע שלכם בחינם: קישור לאורחים בוואטסאפ, איסוף ברכות ותמונות, וספר דיגיטלי מעוצב — מוכן תוך דקה.',
    openGraph: {
        type: 'website',
        locale: 'he_IL',
        siteName: 'Wedding Tales',
        images: [{ url: '/og/start.jpg', width: 1200, height: 630, type: 'image/jpeg' }],
        title: 'פתחו ספר ברכות דיגיטלי בחינם — Wedding Tales',
        description: 'האורחים כותבים, אתם מתרגשים. ספר ברכות דיגיטלי לאירוע — חינם, מוכן תוך דקה.',
    },
}

// With BOOK_DEPOSIT the page does not promise a free book.
export function generateMetadata() {
    if (!depositOn()) return freeMetadata
    const title = 'פתיחת ספר ברכות — Wedding Tales'
    const description = 'קישור לאורחים בוואטסאפ, ברכות ותמונות, ואלבום מודפס 30×30. 190 ₪ לפתיחה, 690 ₪ בסך הכול.'
    return { ...freeMetadata, title, description, openGraph: { ...freeMetadata.openGraph, title, description } }
}

export default function StartPage() {
    return (
        <>
            {/* the sky is asked for before any script runs */}
            <link rel='preload' as='image' href='/start-assets/glass/tall.webp' media='(max-aspect-ratio: 4/5)' />
            <link rel='preload' as='image' href='/start-assets/glass/wide.webp' media='(min-aspect-ratio: 4/5)' />
            {/* the four books of the first screen */}
            {['bleed', 'depth', 'arch', 'gold'].map(look => (
                <link key={look} rel='preload' as='image' href={`/covers/samples/${look}.jpg`} />
            ))}
            <StartMeasure />
            <StartWizard payAtEnd={payAtEndOn()} deposit={depositOn()} />
        </>
    )
}
