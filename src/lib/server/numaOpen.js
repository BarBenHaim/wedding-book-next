// SERVER ONLY. A book opened on /numa/open with no account, no e-mail and no password. It has no owner on it: the
// person who opened it gets its manage link in the answer, and that is the only way in.
//
// The phone they type at the end is not verified, so it is never written as `ownerPhone`: the bot and
// lib/server/ownerLink hand the manage link of a book to whoever owns that number.
import { createHash, randomUUID } from 'crypto'
import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from '@/lib/firebaseAdmin'
import { generateSlug } from '@/lib/generateSlug'
import { buildWeddingDoc, PAY_AT_END_PRICE, validateNewEvent } from '@/lib/onboarding'
import { BLESSING_MAX, NAME_MAX, SCREENS, mobileNumber, numaCover } from '@/lib/numa'
import { coverName } from '@/lib/namedCover'
import { saveContact } from './ownerContacts'

// Anyone on the internet can call this, so books per day are capped: per address, and in all.
export const OPENS_PER_ADDRESS = 5
export const OPENS_PER_DAY = 200
export const OPENS = 'numa_opens'

const short = v => (typeof v === 'string' ? v.trim().slice(0, NAME_MAX) : '')

/** { ok, weddingId, slug, title } or { ok: false, error: 'details' | 'limit' }. */
export async function openWebBook(input, { db = adminDb, address = '', nowMs = Date.now() } = {}) {
    const name = short(input?.name)
    const check = validateNewEvent({
        eventType: input?.eventType,
        celebrantName: name,
        brideName: name,
        groomName: short(input?.name2),
        weddingDate: input?.weddingDate,
    })
    if (!check.ok) return { ok: false, error: 'details' }
    const title = coverName(check.value)

    const { ownerEmail: _none, ...built } = buildWeddingDoc(check.value)
    const viewerToken = randomUUID()
    const doc = {
        ...built,
        openedBy: 'web',
        screens: SCREENS,
        price_locked: PAY_AT_END_PRICE,
        blessingMaxChars: BLESSING_MAX,
        coverDesign: numaCover(built.bookDesign, input?.cover, title),
        createdAt: FieldValue.serverTimestamp(),
        slug: generateSlug(),
        digitalTokens: [viewerToken],
        digitalTokensIssuedAt: [{ token: viewerToken, issuedAt: new Date(nowMs).toISOString(), issuedBy: 'numa' }],
    }

    const day = new Date(nowMs).toISOString().slice(0, 10)
    const who = db.collection(OPENS).doc(`${day}_${createHash('sha256').update(String(address)).digest('hex').slice(0, 24)}`)
    const all = db.collection(OPENS).doc(`${day}_all`)
    const ref = db.collection('weddings').doc()
    const opened = await db.runTransaction(async tx => {
        const [mine, total] = [await tx.get(who), await tx.get(all)]
        const count = snap => (snap.exists ? snap.data().count : 0)
        if (count(mine) >= OPENS_PER_ADDRESS || count(total) >= OPENS_PER_DAY) return false
        tx.set(who, { count: count(mine) + 1 })
        tx.set(all, { count: count(total) + 1 })
        tx.set(ref, doc)
        return true
    })
    if (!opened) return { ok: false, error: 'limit' }
    return { ok: true, weddingId: ref.id, slug: doc.slug, title }
}

/** Keeps the typed number for the team. The normalised number, or null when it was not kept. */
export async function keepPhone(weddingId, raw, { db = adminDb } = {}) {
    const phone = mobileNumber(raw)
    if (!phone) return null
    const book = await db.collection('weddings').doc(weddingId).get()
    if (!book.exists || book.data().openedBy !== 'web') return null
    await saveContact(weddingId, { unverifiedPhone: phone }, { db })
    return phone
}
