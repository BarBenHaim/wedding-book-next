// POST /api/numa/phone { token, phone } → { ok, phone }. The token is the book's manage link: only whoever
// holds it can leave a number on the book. The number is kept for the team and trusted by nothing.
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { adminDb } from '@/lib/firebaseAdmin'
import { ARRANGE_LINKS_COLLECTION, isArrangeLinkActive, isArrangeTokenShape } from '@/lib/arrangeLinks'
import { canManage } from '@/lib/manageLinks'
import { keepPhone } from '@/lib/server/numaOpen'
import { teamNote } from '@/lib/server/teamNote'

export async function POST(req) {
    try {
        const { token, phone } = await req.json().catch(() => ({}))
        if (!isArrangeTokenShape(token)) return NextResponse.json({ ok: false }, { status: 404 })
        const link = (await adminDb.collection(ARRANGE_LINKS_COLLECTION).doc(token).get()).data()
        if (!link || !isArrangeLinkActive(link) || !canManage(link)) return NextResponse.json({ ok: false }, { status: 404 })
        const kept = await keepPhone(link.weddingId, phone)
        if (!kept) return NextResponse.json({ ok: false }, { status: 400 })
        await teamNote('מספר וואטסאפ לספר מהאתר (לא מאומת)', [`מזהה הספר: ${link.weddingId}`, `מספר שהוקלד: ${kept}`])
        return NextResponse.json({ ok: true, phone: kept })
    } catch (error) {
        console.error('[numa phone] failed:', error?.code || error?.message)
        return NextResponse.json({ ok: false }, { status: 500 })
    }
}
