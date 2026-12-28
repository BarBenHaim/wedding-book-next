// The free book a lead gets in the chat: the lead's own number is its owner, no account, no e-mail and
// no password. One book per number, however many times the same message arrives: the number's own
// record (`tali_books`, closed to every client by the rules) is written with the book in one step.
import { CONTACTS } from './ownerContacts'
import { createHash, randomUUID } from 'crypto'
import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from '@/lib/firebaseAdmin'
import { generateSlug } from '@/lib/generateSlug'
import { buildWeddingDoc, PAY_AT_END_PRICE, validateNewEvent } from '@/lib/onboarding'
import { startCover } from '@/lib/namedCover'
import { SCREENS } from '@/lib/numa'
import { normalizePhone } from '@/lib/salesAgent/agent'
import { matchBookOfPhone } from './ownerLink'

export const LEAD_BOOKS = 'tali_books'

const bookOf = snap => ({ weddingId: snap.id, slug: snap.data().slug, priceLocked: snap.data().price_locked || null })

/**
 * { weddingId, slug, priceLocked, created } for the book of this number, opening one when it has none.
 * null when the number already has several books, or the details do not make one: a person's to handle.
 */
export async function openLeadBook(rawPhone, { name, eventType, weddingDate }, { db = adminDb, nowMs = Date.now(), match = matchBookOfPhone } = {}) {
    const phone = normalizePhone(rawPhone)
    const check = validateNewEvent({ eventType, celebrantName: name, weddingDate })
    if (!phone || !check.ok) return null
    const books = db.collection('weddings')

    const found = await match(phone, { db })
    if (found.why === 'several') return null
    if (found.weddingId) {
        // only one she opened herself: another book on the number may be paid for, or another child's
        const book = await books.doc(found.weddingId).get()
        return book.data()?.openedBy === 'tali' ? { ...bookOf(book), created: false } : null
    }

    const lock = db.collection(LEAD_BOOKS).doc(createHash('sha256').update(phone).digest('hex'))
    const ref = books.doc()
    const viewerToken = randomUUID()
    const { ownerEmail: _none, ...built } = buildWeddingDoc(check.value)
    const doc = {
        ...built,
        openedBy: 'tali',
        screens: SCREENS,
        price_locked: PAY_AT_END_PRICE,
        createdAt: FieldValue.serverTimestamp(),
        slug: generateSlug(),
        digitalTokens: [viewerToken],
        digitalTokensIssuedAt: [{ token: viewerToken, issuedAt: new Date(nowMs).toISOString(), issuedBy: 'tali' }],
    }
    const named = startCover(doc.coverDesign, { coverStyle: 'gold', tone: 'night', value: check.value })
    if (named) doc.coverDesign = named

    return db.runTransaction(async tx => {
        const taken = await tx.get(lock)
        if (taken.exists) {
            const book = await tx.get(books.doc(taken.data().weddingId))
            if (book.exists) return { ...bookOf(book), created: false }
        }
        tx.set(ref, doc)
        tx.set(db.collection(CONTACTS).doc(ref.id), { ownerPhone: phone })
        tx.set(lock, { weddingId: ref.id, createdAt: FieldValue.serverTimestamp() })
        return { weddingId: ref.id, slug: doc.slug, priceLocked: doc.price_locked, created: true }
    })
}
