// /api/auth/my-book — where a signed-in owner goes: the one link of their book, /manage/<token>.
//
// 30.12.2026, the owner: one way in. The personal link of the book is the owner's screen; signing in
// by e-mail is only the way to get back to it. So after a sign-in (lib/afterSignIn) and on the old
// portal (/wedding/[id]/portal), the browser asks here and is sent to the book's manage link.
//
//   POST { weddingId? }  Authorization: Bearer <Firebase ID token>
//     → { ok, path }     path: '/manage/<token>' for one Hebrew book of this person,
//                         '/my' for several, null when there is nothing to send them to
//                         (no book, a book in another language, or the link could not be made:
//                         the caller then keeps its old screen).
//
// The token is the whole key to a book, so it is given only to the book's owner (ownerId is the
// signed-in uid) and never logged.

import { NextResponse } from 'next/server'
import { adminAuth, adminDb } from '@/lib/firebaseAdmin'
import { ownerManageLink } from '@/lib/server/ownerLink'
import { manageLinkFits } from '@/lib/manageLinks'
import { isSuperAdmin } from '@/lib/superAdmin'
import { isSafeBookId, managePathOf } from '@/lib/myBook'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const LINK_DEADLINE_MS = 4000

export async function POST(req) {
    const header = req.headers.get('authorization') || ''
    if (!header.startsWith('Bearer ')) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 })
    let user
    try {
        user = await adminAuth.verifyIdToken(header.slice(7).trim())
    } catch {
        return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 })
    }
    // the super-admin keeps the admin's own screens
    if (isSuperAdmin(user.email)) return NextResponse.json({ ok: true, path: null })

    try {
        const body = await req.json().catch(() => ({}))
        const asked = typeof body?.weddingId === 'string' ? body.weddingId.trim() : ''
        let weddingId = ''
        let wedding = null
        if (asked) {
            if (!isSafeBookId(asked)) return NextResponse.json({ ok: false, error: 'bad-id' }, { status: 400 })
            const snap = await adminDb.collection('weddings').doc(asked).get()
            const data = snap.exists ? snap.data() || {} : null
            // a very old book's id is its owner's uid
            if (!data || (data.ownerId !== user.uid && asked !== user.uid)) return NextResponse.json({ ok: true, path: null })
            weddingId = asked
            wedding = data
        } else {
            const owned = await adminDb.collection('weddings').where('ownerId', '==', user.uid).limit(2).get()
            if (owned.size > 1) return NextResponse.json({ ok: true, path: '/my' })
            if (owned.size === 1) {
                weddingId = owned.docs[0].id
                wedding = owned.docs[0].data() || {}
            }
        }
        if (!weddingId || !manageLinkFits(wedding)) return NextResponse.json({ ok: true, path: null })
        const url = await ownerManageLink(weddingId, { by: 'sign-in', deadlineAtMs: Date.now() + LINK_DEADLINE_MS })
        return NextResponse.json({ ok: true, path: managePathOf(url) })
    } catch (err) {
        console.error('[my-book] failed:', err?.code || err?.message || 'UNKNOWN')
        return NextResponse.json({ ok: true, path: null })
    }
}
