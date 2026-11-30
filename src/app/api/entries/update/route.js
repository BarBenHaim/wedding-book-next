// POST /api/entries/update — edit one blessing from the owner's logged-in
// manage page.
//
// Body: { weddingId, entryId, patch }
//   patch: name, text, preserveLineBreaks, forceSplit, photoPosition,
//          photoRotation, photo: { url, aspect }   (src/lib/entryEdit.js)
// Auth: Bearer Firebase ID token of the event's owner, or a super-admin
// (same guard as /api/entries/order and /api/entries/delete).
//
// Why a route: firestore.rules says `allow update: if false` on entries, so
// the updateDoc calls the manage page used to run were refused, for the couple
// and for the super-admin alike.

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { authorizeWeddingAccess } from '@/app/api/guests/_auth'
import { validateEntryUpdate } from '@/lib/entryEdit'
import { isBlankPage } from '@/lib/entryKinds'

const bad = (status, error) => NextResponse.json({ ok: false, error }, { status })

function isSafeSegment(s) {
    return typeof s === 'string' && s.length > 0 && s.length < 200 && !s.includes('/') && !s.includes('\\') && !s.includes('..')
}

export async function POST(req) {
    const body = await req.json().catch(() => null)
    if (!body) return bad(400, 'bad-json')
    const weddingId = typeof body.weddingId === 'string' ? body.weddingId.trim() : ''
    const entryId = typeof body.entryId === 'string' ? body.entryId.trim() : ''

    try {
        const auth = await authorizeWeddingAccess(req, weddingId)
        if (!auth.ok) return bad(auth.status, auth.error)
        if (!isSafeSegment(entryId)) return bad(400, 'bad-entry-id')

        const check = validateEntryUpdate(weddingId, body.patch)
        if (!check.ok) return bad(400, check.error)

        const ref = auth.weddingRef.collection('entries').doc(entryId)
        const snap = await ref.get()
        if (!snap.exists) return bad(404, 'entry-not-found')
        // Layout pages have no blessing to edit.
        if (isBlankPage(snap.data())) return bad(403, 'blank-page-locked')

        // update(), not a merging set(): a blessing deleted in the meantime
        // must not come back as an empty page in the printed book.
        await ref.update(check.fields)
        return NextResponse.json({ ok: true, fields: check.fields })
    } catch (err) {
        console.error('[entries/update] failed:', err?.message || err)
        return bad(502, 'update-failed')
    }
}
