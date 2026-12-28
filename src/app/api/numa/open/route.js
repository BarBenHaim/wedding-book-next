// POST /api/numa/open { name, name2?, eventType, cover, weddingDate? } → { ok, weddingId, guestPath, managePath }
// No sign-in (lib/server/numaOpen says who the book belongs to). Only while TALI_PAY_AT_END is on.
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { payAtEndOn } from '@/lib/payAtEnd'
import { openWebBook } from '@/lib/server/numaOpen'
import { ownerManageLink } from '@/lib/server/ownerLink'
import { teamNote } from '@/lib/server/teamNote'

const MESSAGES = {
    details: [400, 'חסר שם, או שהתאריך לא תקין'],
    limit: [429, 'נפתחו כאן הרבה ספרים היום. כתבו לנו בוואטסאפ ונפתח לכם.'],
}

export async function POST(req) {
    if (!payAtEndOn()) return NextResponse.json({ ok: false }, { status: 404 })
    try {
        const body = await req.json().catch(() => ({}))
        // Vercel sets these; the first address of the list is the visitor's
        const address = req.headers.get('x-real-ip') || String(req.headers.get('x-forwarded-for') || '').split(',')[0].trim()
        const made = await openWebBook(body, { address })
        if (!made.ok) {
            const [status, message] = MESSAGES[made.error]
            return NextResponse.json({ ok: false, message }, { status })
        }
        const managePath = new URL(await ownerManageLink(made.weddingId, { by: 'numa' })).pathname
        await teamNote(`נפתח ספר חדש באתר: ${made.title}`, [`נפתח ספר בחינם מהדף החדש: ${made.title}`, `מזהה הספר: ${made.weddingId}`])
        return NextResponse.json({ ok: true, weddingId: made.weddingId, guestPath: `/w/${made.slug}`, managePath })
    } catch (error) {
        console.error('[numa open] failed:', error?.code || error?.message)
        return NextResponse.json({ ok: false, message: 'משהו השתבש, נסו שוב עוד רגע' }, { status: 500 })
    }
}
