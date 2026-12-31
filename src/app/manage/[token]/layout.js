// Server half of /manage/<token>: only the link preview. The page itself asks /api/manage for everything.
import { adminDb } from '@/lib/firebaseAdmin'
import { ARRANGE_LINKS_COLLECTION, isArrangeTokenShape, isArrangeLinkActive } from '@/lib/arrangeLinks'
import { canManage } from '@/lib/manageLinks'
import { manageCardMeta } from '@/lib/manageCard'

// An unknown, revoked or unreachable link all say the same, so a probe learns nothing.
const PLAIN = { title: 'ספר הברכות · Wedding Tales', robots: { index: false, follow: false } }

function siteOrigin() {
    const url = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_BASE_URL || 'https://app.weddingtales.co.il'
    return url.replace(/\/$/, '')
}

export async function generateMetadata({ params }) {
    try {
        const { token } = await params
        if (!isArrangeTokenShape(token)) return PLAIN
        const link = await adminDb.collection(ARRANGE_LINKS_COLLECTION).doc(token).get()
        const data = link.exists ? link.data() || {} : null
        if (!data || !isArrangeLinkActive(data) || !canManage(data) || !data.weddingId) return PLAIN
        const wedding = await adminDb.collection('weddings').doc(data.weddingId).get()
        return wedding.exists ? manageCardMeta(data.weddingId, wedding.data() || {}, siteOrigin()) : PLAIN
    } catch {
        return PLAIN
    }
}

export default function ManageLayout({ children }) {
    return children
}
