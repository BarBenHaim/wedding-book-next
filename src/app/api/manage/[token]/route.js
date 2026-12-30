// /api/manage/[token] — the no-login API behind the owner's one link.
//
//   GET ?home=1 → what the home screen shows (lib/ownerHome), and bookPath
//   GET   → { ok, wedding: { id, title, eventType }, entries: [...], removed: [...] }
//         removed: what was taken out through a manage link, newest first
//   GET ?photos=1 → the same, plus removedPages: photo-only pages in the
//         trash, for the photos-only page (/manage/[token]/photos)
//   POST  { action, ... } → { ok, ... }
//         edit          { entryId, name?, text? }
//         photo         { entryId, imageUrl, imgAspect? }  (URL from this event's storage folder)
//         restorePhoto  { entryId }
//         removePhoto   { entryId }    → the photo leaves the book. A blessing with
//                                         words keeps its page (mode 'photo'); a page
//                                         that is only a photo goes to the trash (mode 'page')
//         returnPhoto   { entryId }    → the photo (or the photo-only page) comes back
//         delete        { entryId }    → moved to entries_trash, then removed
//         undoDelete    { entryId }    → moved back from entries_trash
//         order         { order: [entryId, ...] }
//         cover         { look, tone, name, art, front } → the cover is built here; the one that
//                                         was there is kept in coverDesignPrevious
//         coverUndo     {}             → the kept cover goes back
//
// The token is the whole authorisation: an active `arrange_links/{token}`
// document with scope 'manage' (see src/lib/manageLinks.js). A revoked,
// unknown or arrange-only token is a 404 — the same answer for all three,
// so a probe learns nothing. Every write goes through the Admin SDK,
// because firestore.rules refuses client updates and deletes on entries.

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { isSampleToken, sampleGet, samplePost } from '@/lib/manageSample'
import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from '@/lib/firebaseAdmin'
import { resolveEntryPhoto } from '@/lib/entryPhoto'
import {
    ARRANGE_LINKS_COLLECTION,
    isArrangeTokenShape,
    isArrangeLinkActive,
    sortForArrange,
    validateOrderRequest,
} from '@/lib/arrangeLinks'
import {
    canManage,
    isManageAction,
    actionAllowedOn,
    validateEdit,
    isOwnEventPhotoUrl,
    publicManageEntry,
    publicRemovedPage,
    removedEntries,
    planPhotoRemoval,
    planPhotoReturn,
    TRASH_SUBCOLLECTION,
} from '@/lib/manageLinks'
import { writeEntryOrder } from '@/lib/server/entryOrder'
import { ensureViewToken } from '@/lib/server/viewToken'
import { coverFromLink, homeView } from '@/lib/ownerHome'

const NOT_FOUND = () => NextResponse.json({ ok: false, error: 'Link not found' }, { status: 404 })
const bad = (status, error) => NextResponse.json({ ok: false, error }, { status })

async function loadLink(token) {
    if (!isArrangeTokenShape(token)) return null
    const ref = adminDb.collection(ARRANGE_LINKS_COLLECTION).doc(token)
    const snap = await ref.get()
    if (!snap.exists) return null
    const data = snap.data() || {}
    if (!isArrangeLinkActive(data) || !canManage(data)) return null
    return { ref, data }
}

function titleOf(w) {
    if (w.eventType === 'twins_bar_mitzvah') {
        const pair = [(w.celebrantName || '').trim(), (w.celebrantName2 || '').trim()].filter(Boolean)
        if (pair.length) return pair.join(' ו')
    }
    const celebrant = (w.celebrantNameHe || w.celebrantName || '').trim()
    if (celebrant) return celebrant
    const bride = (w.brideNameHe || w.brideName || '').trim()
    const groom = (w.groomNameHe || w.groomName || '').trim()
    if (bride && groom) return `${bride} ו${groom}`
    return bride || groom || ''
}

function toMs(ts) {
    if (ts?.toDate) return ts.toDate().getTime()
    return Number.isFinite(ts) ? ts : null
}

async function loadEntries(weddingId) {
    const qs = await adminDb.collection('weddings').doc(weddingId).collection('entries').get()
    const entries = qs.docs.map(d => {
        const data = d.data() || {}
        return resolveEntryPhoto({ id: d.id, ...data, timestamp: toMs(data.timestamp) })
    })
    return sortForArrange(entries)
}

// Photo-only pages that were taken out, newest first. The photos page
// lists them beside the photos that were only detached from a blessing,
// so "what is not in the book" is one list whichever way it left.
async function loadRemovedPages(weddingId) {
    const qs = await adminDb.collection('weddings').doc(weddingId).collection(TRASH_SUBCOLLECTION).get()
    return qs.docs
        .map(d => {
            const data = d.data() || {}
            const page = publicRemovedPage({ id: d.id, ...data })
            return page ? { ...page, at: toMs(data.deletedAt) || 0 } : null
        })
        .filter(Boolean)
        .sort((a, b) => b.at - a.at)
        .map(({ at, ...page }) => page)
}

async function loadRemoved(weddingId) {
    const qs = await adminDb.collection('weddings').doc(weddingId).collection(TRASH_SUBCOLLECTION).get()
    return removedEntries(qs.docs.map(d => ({ ...d.data(), id: d.id })))
}

// Entry → trash, in one batch, so a page is never gone without a copy.
async function moveToTrash(weddingRef, entryRef, entryId, entry, link) {
    const batch = adminDb.batch()
    batch.set(weddingRef.collection(TRASH_SUBCOLLECTION).doc(entryId), {
        ...entry,
        deletedAt: FieldValue.serverTimestamp(),
        deletedVia: 'manage-link',
        deletedToken: String(link.ref.id).slice(0, 8),
    })
    batch.delete(entryRef)
    await batch.commit()
}

// Trash → entry. Returns the restored entry, or null when it is not there.
async function restoreFromTrash(weddingRef, entryRef, entryId) {
    const trashRef = weddingRef.collection(TRASH_SUBCOLLECTION).doc(entryId)
    const tSnap = await trashRef.get()
    if (!tSnap.exists) return null
    const { deletedAt, deletedVia, deletedToken, ...original } = tSnap.data() || {}
    const batch = adminDb.batch()
    batch.set(entryRef, original)
    batch.delete(trashRef)
    await batch.commit()
    return resolveEntryPhoto({ id: entryId, ...original, timestamp: toMs(original.timestamp) })
}

// The cover, in one transaction: what was there is kept before anything is written over it, and
// only the first time, so "put back" returns the cover the book had before the link touched it.
function changeCover(weddingRef, weddingId, action, body) {
    return adminDb.runTransaction(async tx => {
        const snap = await tx.get(weddingRef)
        if (!snap.exists) return { status: 404, error: 'Link not found' }
        const w = snap.data() || {}
        const kept = w.coverDesignPrevious

        if (action === 'cover') {
            const check = coverFromLink(weddingId, w, body)
            if (!check.ok) return { status: 400, error: check.error }
            // update() replaces the whole map, so nothing of the old cover stays behind
            tx.update(weddingRef, {
                coverDesign: check.design,
                ...(kept === undefined ? { coverDesignPrevious: w.coverDesign ?? null } : {}),
            })
            return { cover: check.design, canUndoCover: true }
        }

        if (kept === undefined) return { status: 404, error: 'nothing-to-undo' }
        tx.update(weddingRef, {
            coverDesign: kept === null ? FieldValue.delete() : kept,
            coverDesignPrevious: FieldValue.delete(),
        })
        return { cover: kept || w.bookDesign || {}, canUndoCover: false }
    })
}

function isSafeId(s) {
    return typeof s === 'string' && s.length > 0 && s.length < 200 && !/[/\\]/.test(s) && !s.includes('..')
}

function touch(link, field) {
    // Bookkeeping for the admin panel. Best-effort: a failure here must
    // not turn a saved change into an error on the owner's screen.
    link.ref.set({ lastUsedAt: FieldValue.serverTimestamp(), [field]: FieldValue.increment(1) }, { merge: true }).catch(() => {})
}

export async function GET(req, { params }) {
    try {
        const { token } = await params
        // the made-up book, on a preview only (lib/manageSample)
        if (isSampleToken(token)) return NextResponse.json(sampleGet(new URL(req.url).searchParams))
        const link = await loadLink(token)
        if (!link) return NOT_FOUND()
        const weddingId = link.data.weddingId
        const wSnap = await adminDb.collection('weddings').doc(weddingId).get()
        if (!wSnap.exists) return NOT_FOUND()
        const w = wSnap.data() || {}
        const entries = await loadEntries(weddingId)
        const query = new URL(req.url).searchParams
        if (query.get('home') === '1') {
            const bookToken = await ensureViewToken(adminDb.collection('weddings').doc(weddingId), w, 'manage-link')
            const blessings = entries.filter(e => e.kind !== 'blank').length
            return NextResponse.json({ ok: true, ...homeView(weddingId, w, blessings), bookPath: `/b/${bookToken}` })
        }
        const wantPhotos = query.get('photos') === '1'
        const removedPages = wantPhotos ? await loadRemovedPages(weddingId) : undefined
        return NextResponse.json({
            ok: true,
            wedding: {
                id: weddingId,
                title: titleOf(w),
                eventType: w.eventType || null,
                // the Numa books have their own look on the blessings page
                screens: w.screens === 'numa' ? 'numa' : undefined,
                // Twins: both names, so each card can say who it is for.
                celebrantName: w.eventType === 'twins_bar_mitzvah' ? w.celebrantName || '' : undefined,
                celebrantName2: w.eventType === 'twins_bar_mitzvah' ? w.celebrantName2 || '' : undefined,
            },
            entries: entries.map(publicManageEntry),
            removed: await loadRemoved(weddingId),
            removedPages,
        })
    } catch (err) {
        console.error('[manage GET] failed:', err?.message || err)
        return bad(500, 'Internal error')
    }
}

export async function POST(req, { params }) {
    try {
        const { token } = await params
        if (isSampleToken(token)) return NextResponse.json(samplePost(await req.json().catch(() => ({}))))
        const link = await loadLink(token)
        if (!link) return NOT_FOUND()
        const weddingId = link.data.weddingId

        const body = await req.json().catch(() => ({}))
        const action = body?.action
        if (!isManageAction(action)) return bad(400, 'unknown-action')

        const weddingRef = adminDb.collection('weddings').doc(weddingId)

        if (action === 'cover' || action === 'coverUndo') {
            const result = await changeCover(weddingRef, weddingId, action, body)
            if (result.error) return bad(result.status, result.error)
            touch(link, 'edits')
            return NextResponse.json({ ok: true, ...result })
        }

        if (action === 'order') {
            const check = validateOrderRequest(body)
            if (!check.ok) return bad(400, check.error)
            const result = await writeEntryOrder(weddingId, check.order)
            touch(link, 'saves')
            return NextResponse.json({ ok: true, ...result })
        }

        const entryId = typeof body.entryId === 'string' ? body.entryId.trim() : ''
        if (!isSafeId(entryId)) return bad(400, 'bad-entry-id')
        const entryRef = weddingRef.collection('entries').doc(entryId)

        if (action === 'undoDelete') {
            const restored = await restoreFromTrash(weddingRef, entryRef, entryId)
            if (!restored) return bad(404, 'not-in-trash')
            touch(link, 'edits')
            return NextResponse.json({ ok: true, entry: publicManageEntry(restored) })
        }

        const snap = await entryRef.get()

        // The photo comes back. It is waiting in one of two places: on
        // the entry itself (a blessing that kept its words), or in the
        // trash with the whole page (a page that was only a photo).
        if (action === 'returnPhoto') {
            if (!snap.exists) {
                const restored = await restoreFromTrash(weddingRef, entryRef, entryId)
                if (!restored) return bad(404, 'nothing-removed')
                touch(link, 'edits')
                return NextResponse.json({ ok: true, mode: 'page', entry: publicManageEntry(restored) })
            }
            const current = snap.data() || {}
            const plan = planPhotoReturn(current)
            if (!plan.ok) return bad(plan.error === 'entry-has-photo' ? 409 : 404, plan.error)
            await entryRef.set(
                { ...plan.fields, removedPhoto: FieldValue.delete(), editedAt: FieldValue.serverTimestamp(), editedVia: 'manage-link' },
                { merge: true },
            )
            touch(link, 'edits')
            const { removedPhoto, ...rest } = current
            const restored = resolveEntryPhoto({ id: entryId, ...rest, ...plan.fields, timestamp: toMs(current.timestamp) })
            return NextResponse.json({ ok: true, mode: 'photo', entry: publicManageEntry(restored) })
        }

        if (!snap.exists) return bad(404, 'entry-not-found')
        const entry = snap.data() || {}
        if (!actionAllowedOn(action, entry)) return bad(403, 'blank-page-locked')

        if (action === 'removePhoto') {
            const plan = planPhotoRemoval(entry)
            if (!plan.ok) return bad(404, plan.error)
            if (plan.mode === 'page') {
                await moveToTrash(weddingRef, entryRef, entryId, entry, link)
                touch(link, 'edits')
                return NextResponse.json({ ok: true, mode: 'page', page: publicRemovedPage({ id: entryId, ...entry }) })
            }
            await entryRef.set(
                {
                    ...plan.fields,
                    removedPhoto: { ...plan.fields.removedPhoto, removedAt: FieldValue.serverTimestamp(), removedVia: 'manage-link' },
                    editedAt: FieldValue.serverTimestamp(),
                    editedVia: 'manage-link',
                },
                { merge: true },
            )
            touch(link, 'edits')
            const after = resolveEntryPhoto({ id: entryId, ...entry, ...plan.fields, timestamp: toMs(entry.timestamp) })
            return NextResponse.json({ ok: true, mode: 'photo', entry: publicManageEntry(after) })
        }

        if (action === 'edit') {
            const check = validateEdit(body)
            if (!check.ok) return bad(400, check.error)
            await entryRef.set({ ...check.fields, editedAt: FieldValue.serverTimestamp(), editedVia: 'manage-link' }, { merge: true })
            touch(link, 'edits')
            return NextResponse.json({ ok: true, ...check.fields })
        }

        if (action === 'photo') {
            const url = typeof body.imageUrl === 'string' ? body.imageUrl.trim() : ''
            if (!isOwnEventPhotoUrl(weddingId, url)) return bad(400, 'photo-url-not-allowed')
            const raw = Number(body.imgAspect)
            const imgAspectOverride = Number.isFinite(raw) && raw > 0.05 && raw < 20 ? raw : null
            await entryRef.set({ imageUrlOverride: url, imgAspectOverride, editedAt: FieldValue.serverTimestamp(), editedVia: 'manage-link' }, { merge: true })
            touch(link, 'edits')
            return NextResponse.json({ ok: true, imageUrl: url })
        }

        if (action === 'restorePhoto') {
            await entryRef.set({ imageUrlOverride: null, imgAspectOverride: null, editedAt: FieldValue.serverTimestamp(), editedVia: 'manage-link' }, { merge: true })
            touch(link, 'edits')
            return NextResponse.json({ ok: true, imageUrl: typeof entry.imageUrl === 'string' ? entry.imageUrl : null })
        }

        if (action === 'delete') {
            // Into the trash first, in the same batch as the delete, so a
            // blessing is never gone without a copy.
            await moveToTrash(weddingRef, entryRef, entryId, entry, link)
            touch(link, 'edits')
            return NextResponse.json({ ok: true, deleted: entryId })
        }

        return bad(400, 'unknown-action')
    } catch (err) {
        console.error('[manage POST] failed:', err?.message || err)
        return bad(500, 'Internal error')
    }
}
