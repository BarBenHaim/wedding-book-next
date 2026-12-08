// Shared layout for every /wedding/[weddingId]/* guest + owner route.
// generateMetadata gives the GUEST link (base page + /photo) an
// event-aware title/description + a generated preview card so
// messaging-app crawlers build a rich preview. The digital-book route
// (/book/[token]) has its OWN deeper layout whose generateMetadata
// overrides this for that path (keeps its couple-cover preview).
import { adminDb } from '@/lib/firebaseAdmin'
import { buildShareCopy } from '@/lib/shareCopy'
import { cardPath } from '@/lib/shareCardPlan'

function siteOrigin() {
    if (process.env.NEXT_PUBLIC_SITE_URL) return process.env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, '')
    if (process.env.NEXT_PUBLIC_BASE_URL) return process.env.NEXT_PUBLIC_BASE_URL.replace(/\/$/, '')
    if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL.replace(/\/$/, '')}`
    return ''
}

// The preview picture is drawn per event by /api/og/[weddingId]: the name and the event's own
// cover (lib/shareCard.js). Its address changes when either does, so chat apps fetch it again.
export async function generateMetadata({ params }) {
    try {
        const { weddingId } = await params
        const snap = await adminDb.collection('weddings').doc(weddingId).get()
        const data = snap.exists ? snap.data() || {} : {}
        const { title, description } = buildShareCopy(data)
        const origin = siteOrigin()
        const ogImage = `${origin}${cardPath(weddingId, data)}`
        const images = [{ url: ogImage, secureUrl: ogImage, width: 1200, height: 630, type: 'image/jpeg', alt: title }]
        return {
            metadataBase: origin ? new URL(origin) : undefined,
            title,
            description,
            openGraph: { title, description, type: 'website', locale: 'he_IL', siteName: 'Wedding Tales', images },
            twitter: { card: 'summary_large_image', title, description, images: [ogImage] },
        }
    } catch {
        return { title: 'ספר הברכות — Wedding Tales' }
    }
}

export default function WeddingLayout({ children }) {
    return <div className='min-h-[calc(100vh-4rem)] bg-white'>{children}</div>
}
