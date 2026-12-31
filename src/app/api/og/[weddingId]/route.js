// The preview picture of one event's link, served at /api/og/<weddingId> (?for=read for a link to
// the finished book, ?for=manage for the owner's link). The page layouts name it in openGraph.images, deliberately not through the
// opengraph-image.js convention, which would cascade onto the nested /book route.
// What is drawn: lib/shareCardPlan.js. How: lib/shareCard.js (sharp, so the Node runtime).
import { adminDb } from '@/lib/firebaseAdmin'
import { cardPlan } from '@/lib/shareCardPlan'
import { renderShareCard } from '@/lib/shareCard'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Cached at the CDN for a day, with stale-while-revalidate for
// another day. WhatsApp/Facebook scrape the URL aggressively when a
// new link is first shared, so cheap CDN hits are the common case.
// max-age=3600 on the client side keeps repeat scrapes from the same
// IP cheap without pinning a stale image forever.
const CACHE_CONTROL = 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400'

// Path served by Next from /public — used as the error fallback so a
// broken Firestore read or rendering error still gives WhatsApp
// SOMETHING to show instead of a 500.
const FALLBACK_PATH = '/og/default.jpg'

function originFromReq(req) {
    if (process.env.NEXT_PUBLIC_SITE_URL) return process.env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, '')
    if (process.env.NEXT_PUBLIC_BASE_URL) return process.env.NEXT_PUBLIC_BASE_URL.replace(/\/$/, '')
    if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL.replace(/\/$/, '')}`
    try { return new URL(req.url).origin } catch { return '' }
}

// The cover's pictures: ours from this site, uploads from storage. cardPlan's caller has already
// checked the address (allowedImage). A slow one is given up on: chat apps do not wait.
async function loadPicture(url, origin) {
    const res = await fetch(url.startsWith('/') ? `${origin}${url}` : url, { signal: AbortSignal.timeout(4000) })
    if (!res.ok) throw new Error(`picture ${res.status}`)
    const bytes = Buffer.from(await res.arrayBuffer())
    if (bytes.length > 15 * 1024 * 1024) throw new Error('picture too big')
    return bytes
}

export async function GET(req, { params }) {
    const { weddingId } = await params

    try {
        let data = {}
        try {
            const snap = await adminDb.collection('weddings').doc(weddingId).get()
            if (snap.exists) data = snap.data() || {}
        } catch {
            // Firestore read failure: render the generic title rather
            // than aborting. The image is decorative; we shouldn't
            // break the WhatsApp preview because Firestore had a
            // transient blip.
            data = {}
        }

        const asked = new URL(req.url).searchParams.get('for')
        const purpose = asked === 'read' || asked === 'manage' ? asked : 'write'
        const origin = originFromReq(req)
        const jpeg = await renderShareCard(cardPlan(data, purpose), url => loadPicture(url, origin))
        return new Response(jpeg, {
            status: 200,
            headers: {
                'Content-Type': 'image/jpeg',
                'Cache-Control': CACHE_CONTROL,
            },
        })
    } catch {
        // Last-resort fallback: redirect to the static branded card so
        // scrapers still get a valid image-shaped response.
        const base = originFromReq(req)
        return Response.redirect(`${base}${FALLBACK_PATH}`, 302)
    }
}
