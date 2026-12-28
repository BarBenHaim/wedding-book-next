// The picture טלי sends once she has the name: the navy cover with the name in gold, as the book will
// wear it (lib/coverLooks «gold» in «night»). Only public art and a short name go in.
import sharp from 'sharp'
import { lookCover, plainArt, goldOn } from '@/lib/coverLooks'
import { cleanName } from '@/lib/onboarding'
import { drawCover } from '@/lib/shareCard'
import { coverPlan } from '@/lib/shareCardPlan'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const origin = req => (process.env.NEXT_PUBLIC_BASE_URL || new URL(req.url).origin).replace(/\/$/, '')

export async function GET(req) {
    const name = cleanName(new URL(req.url).searchParams.get('name') || '', 20)
    if (!name) return new Response('name missing', { status: 400 })
    try {
        const coverDesign = { ...lookCover({ look: 'gold', tone: 'night', name, art: plainArt('gold', 'night') }), coverTextColor: goldOn('night') }
        const fetchOnce = async url => {
            const res = await fetch(url.startsWith('/') ? `${origin(req)}${url}` : url, { signal: AbortSignal.timeout(4000) })
            if (!res.ok) throw new Error(`picture ${res.status}`)
            return Buffer.from(await res.arrayBuffer())
        }
        // Tried twice: the words in the chat already point at this picture.
        const load = url => fetchOnce(url).catch(() => fetchOnce(url))
        const face = await drawCover(coverPlan({ coverDesign }), load)
        const jpeg = await sharp(face).flatten({ background: '#1b2f6b' }).jpeg({ quality: 88 }).toBuffer()
        return new Response(jpeg, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=86400, s-maxage=86400' } })
    } catch {
        return new Response('not drawn', { status: 500 })
    }
}
