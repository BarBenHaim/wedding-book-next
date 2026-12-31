// The link preview of the owner's one link (/manage/<token>): the book's name and its own cover, and
// nothing else. The page itself stays out of search engines.
import { buildShareCopy } from '@/lib/shareCopy'
import { cardPath } from '@/lib/shareCardPlan'

export function manageCardMeta(weddingId, data, origin) {
    const { names } = buildShareCopy(data)
    const title = names ? `ספר הברכות של ${names}` : 'ספר הברכות שלכם'
    const description = 'הכריכה, שליחה לאורחים, הספר והברכות, הכל בקישור אחד'
    const url = `${origin}${cardPath(weddingId, data, 'manage')}`
    const images = [{ url, secureUrl: url, width: 1200, height: 630, type: 'image/jpeg', alt: title }]
    return {
        metadataBase: origin ? new URL(origin) : undefined,
        title,
        description,
        robots: { index: false, follow: false },
        openGraph: { title, description, type: 'website', locale: 'he_IL', siteName: 'Wedding Tales', images },
        twitter: { card: 'summary_large_image', title, description, images: [url] },
    }
}
