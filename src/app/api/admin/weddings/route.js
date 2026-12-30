export const dynamic = 'force-dynamic'

export const runtime = 'nodejs'
export const fetchCache = 'force-no-store'

import { CONTACTS, noPublic, readContact, readContacts, saveContact, withContact } from '@/lib/server/ownerContacts'
import { NextResponse } from 'next/server'
import { adminDb, adminAuth } from '@/lib/firebaseAdmin'
import { normalizeEventType, normalizeThemeColor } from '@/lib/eventTypes'
import { normalizeLocale } from '@/i18n/locales'
import { isSuperAdmin } from '@/lib/superAdmin'
import { ownerPhoneUnconfirmed } from '@/lib/manageLinks'
import { FieldValue } from 'firebase-admin/firestore'
import { closeLeadOnPurchase } from '@/lib/salesAgent/leads'
import { reconcileWeddingSale } from '@/lib/salesAgent/weddingSalesReconciliation'

// Marks that hold a time: true stamps the server's, false clears it.
const MILESTONE_KEYS = new Set(['printApprovedAt', 'printOrderedAt', 'shippedAt', 'deliveredAt', 'closedAt', 'handledAt', 'demoMarkedAt'])

// One form of a phone, whatever way it was typed.
const phoneKey = raw => {
    let n = String(raw ?? '').replace(/[^\d+]/g, '')
    if (n.startsWith('+')) n = n.slice(1)
    if (n.startsWith('00')) n = n.slice(2)
    if (n.startsWith('0')) n = '972' + n.slice(1)
    return n
}

// ─── Auth helper ─────────────────────────────────────────────────────────────
async function verifySuperAdmin(req) {
    const authHeader = req.headers.get('authorization')
    if (!authHeader?.startsWith('Bearer ')) return null

    const token = authHeader.split('Bearer ')[1]
    try {
        const decoded = await adminAuth.verifyIdToken(token)
        if (!isSuperAdmin(decoded.email)) return null
        return decoded
    } catch {
        return null
    }
}

// ─── GET: Fetch all weddings ─────────────────────────────────────────────────
export async function GET(req) {
    const admin = await verifySuperAdmin(req)
    if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    try {
        const [snapshot, contacts] = await Promise.all([adminDb.collection('weddings').get(), readContacts()])

        const weddings = await Promise.all(
            snapshot.docs.map(async doc => {
                const data = withContact(doc.data(), contacts.get(doc.id))

                let greetingsCount = 0
                try {
                    const entriesSnap = await adminDb
                        .collection('weddings')
                        .doc(doc.id)
                        .collection('entries')
                        .count()
                        .get()
                    greetingsCount = entriesSnap.data().count
                } catch {
                    greetingsCount = 0
                }

                let weddingDate = null
                if (data.weddingDate) {
                    if (typeof data.weddingDate.toDate === 'function') {
                        weddingDate = data.weddingDate.toDate().toISOString()
                    } else {
                        weddingDate = data.weddingDate
                    }
                }

                let createdAt = null
                if (data.createdAt) {
                    if (typeof data.createdAt.toDate === 'function') {
                        createdAt = data.createdAt.toDate().toISOString()
                    }
                }

                // Amount paid — captured on new orders; for older ones fall back
                // to the raw WooCommerce webhook payload we stored in ordersRaw.
                let amountPaid = data.amountPaid ?? null
                let currency = data.currency ?? null
                if (amountPaid == null && data.orderId) {
                    try {
                        const raw = await adminDb.collection('ordersRaw').doc(String(data.orderId)).get()
                        if (raw.exists) {
                            const b = raw.data()?.body || {}
                            amountPaid = b.total ?? null
                            currency = b.currency ?? null
                        }
                    } catch {
                        /* ignore — amount stays null */
                    }
                }

                const nonEmpty = o => Boolean(o && typeof o === 'object' && Object.keys(o).length)
                // Firestore Timestamps do not survive JSON; ISO strings do.
                const tsToIso = v =>
                    !v ? null : typeof v.toDate === 'function' ? v.toDate().toISOString() : typeof v === 'string' ? v : null
                return {
                    id: doc.id,
                    // Work-board derived flags — computed HERE so the board
                    // (and any client) never needs the heavy design objects.
                    hasDesign: Boolean(nonEmpty(data.bookDesign) || nonEmpty(data.book?.designSettings) || data.bookDesignPresetId),
                    hasCover: Boolean(data.coverDesign?.coverImage || data.coverDesign?.coverTexture || data.coverDesign?.texture),
                    brideNameHe: data.brideNameHe ?? null,
                    groomNameHe: data.groomNameHe ?? null,
                    celebrantNameHe: data.celebrantNameHe ?? null,
                    brideName: data.brideName ?? null,
                    groomName: data.groomName ?? null,
                    weddingDate,
                    ownerEmail: data.ownerEmail ?? data.email ?? null,
                    ownerName: data.ownerName ?? null,
                    blessingMaxChars: data.blessingMaxChars ?? null,
                    ownerId: data.ownerId ?? null,
                    orderId: data.orderId ?? null,
                    slug: data.slug ?? null,
                    greetingsCount,
                    createdAt,
                    printOrder: data.printOrder ?? null,
                    productionStatus: data.productionStatus ?? 'new',
                    ownerPhone: data.ownerPhone ?? null,
                    ownerPhoneUnconfirmed: ownerPhoneUnconfirmed(data),
                    amountPaid,
                    currency,
                    // Event-type + theme fields (may be absent on legacy docs → normalized on read)
                    eventType: normalizeEventType(data.eventType),
                    themeColor: normalizeThemeColor(data.themeColor), // null = use event-type default
                    celebrantName: data.celebrantName ?? null,
                    // Twins bar mitzvah — the second boy's name.
                    celebrantName2: data.celebrantName2 ?? null,
                    age: data.age ?? null,
                    customTitle: data.customTitle ?? null,
                    customSubtitle: data.customSubtitle ?? null,
                    customDescription: data.customDescription ?? null,
                    // Guest-page design. PATCH has always accepted both of
                    // these; GET returned neither, so every editor loaded
                    // blank and reported "nothing is selected" for an event
                    // that had a design saved. Worse, the studio then sent
                    // designVariant: '' back and cleared it.
                    // designVariant is a short string — always sent.
                    designVariant: data.designVariant ?? '',
                    // guestDesign only when it holds something: it is capped
                    // at 6KB on write, and most events have none, so an empty
                    // one should not ride along on every row of the list.
                    guestDesign: nonEmpty(data.guestDesign) ? data.guestDesign : null,
                    // Same rule as guestDesign: only when it holds
                    // something, so an event with no album adds nothing
                    // to every row of the list.
                    albumDesign: nonEmpty(data.albumDesign) ? data.albumDesign : null,
                    // App presence and provenance. The push tokens
                    // themselves never leave the server: they are
                    // per-device addresses, useless to the table, and
                    // shipping a hundred of them on every row would be
                    // careless. The count is the whole signal.
                    createdVia: data.createdVia ?? null,
                    appDevices: Array.isArray(data.pushTokens)
                        ? data.pushTokens.filter(t => typeof t === 'string' && t.startsWith('ExponentPushToken')).length
                        : 0,
                    // Journey (src/lib/journeyStage.js): money stage and the milestones that
                    // place a customer on the road from deposit to a delivered book.
                    paymentStage: data.paymentStage ?? null,
                    balanceDue: data.balanceDue ?? null,
                    balancePaidAt: tsToIso(data.balancePaidAt),
                    balanceClickAt: tsToIso(data.balanceClickAt),
                    linkSharedAt: tsToIso(data.linkSharedAt),
                    printApprovedAt: tsToIso(data.printApprovedAt),
                    printOrderedAt: tsToIso(data.printOrderedAt),
                    shippedAt: tsToIso(data.shippedAt),
                    deliveredAt: tsToIso(data.deliveredAt),
                    closedAt: tsToIso(data.closedAt),
                    handledAt: tsToIso(data.handledAt),
                    demoMarkedAt: tsToIso(data.demoMarkedAt),
                    isDemo: data.isDemo === true,
                    closedReason: data.closedReason ?? null,
                    lastAppOpenAt: tsToIso(data.lastAppOpenAt),
                    lastAppBookOpenAt: tsToIso(data.lastAppBookOpenAt),
                    locale: data.locale ?? null,
                    noPhotoCrop: data.noPhotoCrop === true,
                    // Guests must attach a photo to send a blessing (per event).
                    photoRequired: data.photoRequired === true,
                    adminNotes: data.adminNotes ?? null,
                    // Per-event guest-page copy overrides. Same story as
                    // designVariant: the editor writes them and could never
                    // read them back, so every visit showed empty fields
                    // over an event that had custom wording saved.
                    customNameLabel: data.customNameLabel ?? null,
                    customNamePlaceholder: data.customNamePlaceholder ?? null,
                    customBlessingLabel: data.customBlessingLabel ?? null,
                    customBlessingPlaceholder: data.customBlessingPlaceholder ?? null,
                    customMomentSubtitle: data.customMomentSubtitle ?? null,
                    customMomentPill: data.customMomentPill ?? null,
                    customMomentPhotoTitle: data.customMomentPhotoTitle ?? null,
                    customMomentPhotoCta: data.customMomentPhotoCta ?? null,
                    customMomentPhotoCtaSub: data.customMomentPhotoCtaSub ?? null,
                    customMomentTakeNow: data.customMomentTakeNow ?? null,
                    customMomentChooseGallery: data.customMomentChooseGallery ?? null,
                    customMomentSubmit: data.customMomentSubmit ?? null,
                    customMomentSecurityNote: data.customMomentSecurityNote ?? null,
                }
            })
        )

        return NextResponse.json(weddings)
    } catch (err) {
        console.error('[admin/weddings] Error fetching weddings:', err)
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
    }
}

// ─── PATCH: Update editable fields on a wedding ──────────────────────────────
//
// Body: { weddingId, patch: { eventType?, celebrantName?, age?, customTitle?,
//                             customSubtitle?, customDescription?, brideName?, groomName? } }
//
// Whitelist enforced server-side — any other keys in `patch` are dropped.
// Strings are trimmed; empty strings become null (cleared). `age` is coerced
// to a number; bad values become null. `eventType` is normalized.
export async function PATCH(req) {
    const admin = await verifySuperAdmin(req)
    if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    try {
        const body = await req.json()
        const { weddingId, patch } = body || {}
        if (!weddingId) return NextResponse.json({ error: 'Missing weddingId' }, { status: 400 })
        if (!patch || typeof patch !== 'object') {
            return NextResponse.json({ error: 'Missing patch' }, { status: 400 })
        }

        const ALLOWED = [
            'eventType', 'designVariant', 'locale', 'themeColor',
            'celebrantName', 'celebrantNameHe', 'celebrantName2', 'age',
            'customTitle', 'customSubtitle', 'customDescription',
            'customNameLabel', 'customNamePlaceholder',
            'customBlessingLabel', 'customBlessingPlaceholder',
            // Per-wedding overrides for the moment-layout guest page copy.
            // Each replaces the corresponding i18n default; '' clears to default.
            'customMomentSubtitle', 'customMomentPill',
            'customMomentPhotoTitle', 'customMomentPhotoCta', 'customMomentPhotoCtaSub',
            'customMomentTakeNow', 'customMomentChooseGallery',
            'customMomentSubmit', 'customMomentSecurityNote',
            // Super-admin private notes per wedding — never shown to guests.
            'adminNotes',
            // Amount paid is auto-captured from the order, but editable here.
            'amountPaid', 'currency',
            // Per-event max blessing length (210 default, capped 50–1200).
            'blessingMaxChars',
            // Event date — editable after creation (drives status badges,
            // sorting and the email automations' before/after triggers).
            'weddingDate',
            // Production stage. The board that managed it was removed;
            // the field is still written by the wedding editor.
            'productionStatus',
            // Guest /photo page design preset (managed from /admin/guest-design).
            'guestDesign',
            // Photo album: preset, page shape and the ordered photo list
            // (its editor screen was removed 26.11, no event ever used it). The layout is
            // never stored — albumLayout.js is deterministic, so the
            // pages are recomputed identically from this list every
            // time, and a stored layout could only go stale.
            'albumDesign',
            // Book interior design. Written via set(merge:true) so a PARTIAL
            // object deep-merges into the existing bookDesign — lets us
            // surgically reset stray fields (e.g. a stuck fontWeight:700)
            // without replacing the whole design.
            'bookDesign',
            // The viewer's design saves for the super-admin: the cover, and the
            // link between the interior and a studio preset. The database rules
            // let only the couple write these from the browser.
            'coverDesign', 'bookDesignPresetId',
            // "Don't crop photos" (album mode). Kept OUTSIDE bookDesign on
            // purpose: every preset pick rewrites bookDesign wholesale, so a
            // photoFit stored in there would be silently reset. Overlaid onto
            // the resolved design by withNoCropOverride().
            'noPhotoCrop',
            // Guest /photo page: a blessing cannot be sent without a photo.
            // For books built around the pictures (an album, a framed-photo
            // template) where a text-only page would be a hole in the book.
            'photoRequired',
            'brideName', 'brideNameHe', 'groomName', 'groomNameHe',
            // Customer contact — the super-admin can set/fix the owner's
            // mobile (also the /portal phone-login credential) and email.
            'ownerName', 'ownerPhone', 'ownerEmail',
            // Journey milestones only a person can know: the book was approved for print, the
            // print was ordered, the book was shipped to the customer, it arrived, the order was
            // refunded or cancelled, Bar finished with the event (handledAt, any stage).
            // true stamps the server time, false clears it (a misclick must be undoable).
            'printApprovedAt', 'printOrderedAt', 'shippedAt', 'deliveredAt', 'closedAt', 'closedReason', 'handledAt',
            // An admin-only "demo event" mark (never isDemo, which changes the book's own pages).
            'demoMarkedAt',
        ]
        const clean = {}

        for (const key of ALLOWED) {
            if (!Object.prototype.hasOwnProperty.call(patch, key)) continue
            let v = patch[key]

            if (key === 'eventType') {
                clean[key] = normalizeEventType(v)
                continue
            }

            if (MILESTONE_KEYS.has(key)) {
                clean[key] = v === true ? FieldValue.serverTimestamp() : FieldValue.delete()
                continue
            }

            if (key === 'closedReason') {
                const t = typeof v === 'string' ? v.trim() : ''
                clean[key] = ['refunded', 'cancelled', 'other'].includes(t) ? t : FieldValue.delete()
                continue
            }

            if (key === 'ownerEmail') {
                const t = typeof v === 'string' ? v.trim().toLowerCase() : ''
                // as the phone: the phone app sends its empty box along
                if (!t && patch.ownerEmailClear !== true) continue
                clean[key] = t || null
                continue
            }

            if (key === 'ownerName') {
                const t = typeof v === 'string' ? v.trim().slice(0, 160) : ''
                clean[key] = t || null
                continue
            }

            if (key === 'ownerPhone') {
                const t = typeof v === 'string' ? v.trim() : ''
                // An empty box clears the number only when that is asked for: the phone app reads the
                // book itself, which holds no number, and sends its empty box along with every save.
                if (!t && patch.ownerPhoneClear !== true) continue
                clean[key] = t || null
                // Indexed twin for the /portal phone-login lookup — lets the
                // route use a real Firestore query instead of a full scan.
                clean.phoneNormalized = phoneKey(t) || null
                continue
            }

            if (key === 'locale') {
                // Coerce to a known locale; unknown/empty falls back to 'he'.
                clean[key] = normalizeLocale(v)
                continue
            }

            if (key === 'themeColor') {
                // normalizeThemeColor returns null for unknown → persist null
                // to mean "inherit event-type default"
                clean[key] = normalizeThemeColor(v)
                continue
            }

            if (key === 'age') {
                if (v === null || v === '' || v === undefined) {
                    clean[key] = null
                } else {
                    const n = Number(v)
                    clean[key] = Number.isFinite(n) ? n : null
                }
                continue
            }

            if (key === 'amountPaid') {
                if (v === null || v === '' || v === undefined) {
                    clean[key] = null
                } else {
                    const n = Number(v)
                    clean[key] = Number.isFinite(n) && n >= 0 ? n : null
                }
                continue
            }

            if (key === 'blessingMaxChars') {
                const n = Number(v)
                clean[key] = Number.isFinite(n) ? Math.max(50, Math.min(1500, Math.round(n))) : 1500
                continue
            }

            if (key === 'weddingDate') {
                // Stored as 'YYYY-MM-DD' (same shape the create form writes).
                // Empty/invalid clears the date; GET normalizes legacy
                // Timestamp values, so a plain string here is safe everywhere.
                const t = typeof v === 'string' ? v.trim() : ''
                clean[key] = /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : null
                continue
            }

            if (key === 'productionStatus') {
                const ALLOWED_STATUS = ['new', 'setup', 'pre_event', 'collecting', 'to_print', 'shipped', 'delivered']
                clean[key] = ALLOWED_STATUS.includes(v) ? v : 'new'
                continue
            }

            if (key === 'guestDesign') {
                // A plain object of theme overrides; null clears it. Capped so a
                // bad payload can't bloat the doc.
                clean[key] =
                    v && typeof v === 'object' && !Array.isArray(v) && JSON.stringify(v).length < 6000 ? v : null
                continue
            }

            if (key === 'albumDesign') {
                // The photo list can be long: a 200-photo album at ~180
                // bytes a row is around 36KB, comfortably inside
                // Firestore's 1MB document limit but worth a ceiling so
                // a runaway client cannot bloat the doc. null clears.
                clean[key] =
                    v && typeof v === 'object' && !Array.isArray(v) && JSON.stringify(v).length < 200000 ? v : null
                continue
            }

            if (key === 'photoRequired') {
                // Strictly boolean, default off: guests can always send a
                // blessing unless the super-admin explicitly asked for a photo.
                clean[key] = v === true
                continue
            }

            if (key === 'noPhotoCrop') {
                // Strictly boolean — anything else means "off", so a stray
                // payload can never leave a book in album mode by accident.
                clean[key] = v === true
                continue
            }

            if (key === 'bookDesign') {
                // Object of interior-design overrides. Deep-merged via
                // set(merge:true), so sending a PARTIAL object updates only
                // those sub-fields (e.g. { fontWeight: null }) and leaves the
                // rest of bookDesign intact. Ignored if not a sane object.
                if (v && typeof v === 'object' && !Array.isArray(v) && JSON.stringify(v).length < 12000) {
                    clean[key] = v
                }
                continue
            }

            if (key === 'coverDesign') {
                // As the viewer sends it. A data: picture is an upload that
                // failed, and does not belong in the document.
                if (v && typeof v === 'object' && !Array.isArray(v) && JSON.stringify(v).length < 12000
                    && !String(v.coverImage || '').startsWith('data:')) {
                    clean[key] = v
                }
                continue
            }

            if (key === 'bookDesignPresetId') {
                if (v === null) clean[key] = null
                else if (typeof v === 'string' && v.length > 0 && v.length < 120) clean[key] = v
                continue
            }

            // string fields: trim; '' → null
            if (typeof v === 'string') v = v.trim()
            clean[key] = v === '' || v == null ? null : v
        }

        // The preset link describes the book design: it never moves for one
        // that was dropped above.
        if (Object.prototype.hasOwnProperty.call(patch, 'bookDesign') && !clean.bookDesign) delete clean.bookDesignPresetId

        if (Object.keys(clean).length === 0) {
            return NextResponse.json({ error: 'No valid fields in patch' }, { status: 400 })
        }

        const ref = adminDb.collection('weddings').doc(weddingId)
        const snap = await ref.get()
        if (!snap.exists) {
            return NextResponse.json({ error: 'Wedding not found' }, { status: 404 })
        }

        const updatedFields = Object.keys(clean)
        // After a change of owner, another number is the new owner's. The same one is only when the admin says
        // so: the event editor may send it along with any other field.
        const confirmed = Boolean(clean.phoneNormalized) && ownerPhoneUnconfirmed(snap.data())
            && (patch.ownerPhoneConfirmed === true || clean.phoneNormalized !== phoneKey(withContact(snap.data(), await readContact(weddingId)).ownerPhone))
        if (confirmed) clean.ownerPhoneUnconfirmed = false
        // the number and the e-mail are kept apart from the book, which anyone can read
        const has = field => Object.prototype.hasOwnProperty.call(clean, field)
        const kept = {
            ...(has('ownerPhone') ? { ownerPhone: clean.ownerPhone || '', phoneNormalized: clean.phoneNormalized } : {}),
            ...(has('ownerEmail') ? { ownerEmail: clean.ownerEmail || '' } : {}),
        }
        let write = clean
        if (Object.keys(kept).length) {
            await saveContact(weddingId, kept)
            write = { ...clean, ...noPublic(...['ownerPhone', 'ownerEmail'].filter(has)) }
        }
        await ref.set({ ...write, updatedAt: FieldValue.serverTimestamp() }, { merge: true })

        // A design change says nothing about a payment, and the viewer sends one
        // for every slider move: leave the sales lead alone.
        const designOnly = updatedFields.every(field => ['bookDesign', 'bookDesignPresetId', 'coverDesign'].includes(field))
        let reconciliation = 'not_applicable'
        if (!designOnly) try {
            const complete = await ref.get()
            const result = await reconcileWeddingSale(weddingId, withContact(complete.data() || {}, await readContact(weddingId)), { closeLeadOnPurchase })
            if (result.action === 'closed') reconciliation = 'closed'
        } catch {
            reconciliation = 'deferred'
            console.warn('[admin/weddings] SALES_RECONCILIATION_DEFERRED')
        }

        console.log('[admin/weddings] WEDDING_UPDATED', updatedFields.join(','))
        return NextResponse.json({ success: true, updated: updatedFields, reconciliation, ...(confirmed ? { ownerPhoneUnconfirmed: false } : {}) })
    } catch (err) {
        console.error('[admin/weddings] PATCH error:', err)
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
    }
}

// ─── DELETE: Delete a wedding (and all its entries) ──────────────────────────
export async function DELETE(req) {
    const admin = await verifySuperAdmin(req)
    if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    try {
        const { weddingId } = await req.json()
        if (!weddingId) return NextResponse.json({ error: 'Missing weddingId' }, { status: 400 })

        // Delete all entries in sub-collection
        const entriesSnap = await adminDb
            .collection('weddings')
            .doc(weddingId)
            .collection('entries')
            .get()

        const batch = adminDb.batch()
        entriesSnap.docs.forEach(doc => batch.delete(doc.ref))

        // Delete the wedding document itself
        batch.delete(adminDb.collection('weddings').doc(weddingId))
        batch.delete(adminDb.collection(CONTACTS).doc(weddingId))

        // Clean up related locks/raw data
        const lockRef = adminDb.collection('ordersLocks').doc(weddingId)
        const lockSnap = await lockRef.get()
        if (lockSnap.exists) batch.delete(lockRef)

        const rawRef = adminDb.collection('ordersRaw').doc(weddingId)
        const rawSnap = await rawRef.get()
        if (rawSnap.exists) batch.delete(rawRef)

        await batch.commit()

        console.log(`🗑️ Wedding ${weddingId} deleted by super admin (${entriesSnap.size} entries removed)`)
        return NextResponse.json({ success: true, entriesDeleted: entriesSnap.size })
    } catch (err) {
        console.error('[admin/weddings] Error deleting wedding:', err)
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
    }
}
