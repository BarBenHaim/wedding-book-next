// The one link of a book, /manage/[token], for everything that sends it to a customer by itself: the bot,
// the customer drafts and the e-mails after a purchase.
//
// Whoever holds the link can edit and delete the book without a password. So it goes only to the owner's
// own number or e-mail, and any doubt means no link. Never log a token or an address made of one.

import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from '@/lib/firebaseAdmin'
import { ARRANGE_LINKS_COLLECTION, isArrangeLinkActive, isArrangeTokenShape, newArrangeToken } from '@/lib/arrangeLinks'
import { MANAGE_SCOPE, canManage, manageLinkFits, manageLinkUrl, ownerPhoneUnconfirmed } from '@/lib/manageLinks'
import { normalizePhone } from '@/lib/salesAgent/agent'
import { phoneVariants } from '@/lib/salesAgent/customerInboxCore'
import { ensureViewToken } from './viewToken'

const createdMs = link => link.createdAt?.toMillis?.() ?? 0

const site = () => process.env.NEXT_PUBLIC_BASE_URL || 'https://app.weddingtales.co.il'
const usable = docs => docs
    .map(doc => ({ ...doc.data(), token: doc.id }))
    .filter(link => isArrangeLinkActive(link) && canManage(link) && isArrangeTokenShape(link.token))
    .sort((a, b) => createdMs(b) - createdMs(a))

/**
 * The address of the book's newest active manage link (the one the admin's window shows). One is made only
 * when there is none. `by` says who asked: 'bot', 'order', 'start' and so on. A book in another language
 * than Hebrew has none (manageLinkFits). Nothing is made after `deadlineAtMs`, when
 * nobody is waiting for the answer any more. `byPhone` for whatever sends it to the number on the book: after
 * a change of owner there is none until a phone is saved. Throws when the link cannot be read or made.
 */
export async function ownerManageLink(weddingId, { by, byPhone = false, deadlineAtMs = Infinity, db = adminDb } = {}) {
    const weddingRef = db.collection('weddings').doc(weddingId)
    const links = db.collection(ARRANGE_LINKS_COLLECTION)
    // Reading and stamping the book makes two messages at once take turns, so only one of them makes a link.
    const { token, wedding } = await db.runTransaction(async tx => {
        const book = await tx.get(weddingRef)
        if (!book.exists) throw new Error('book not found')
        if (!manageLinkFits(book.data())) throw Object.assign(new Error('not a Hebrew book'), { code: 'NOT_HEBREW' })
        if (byPhone && ownerPhoneUnconfirmed(book.data())) throw Object.assign(new Error('phone of another owner'), { code: 'PHONE_UNCONFIRMED' })
        const found = await tx.get(links.where('weddingId', '==', weddingId))
        const [newest] = usable(found.docs)
        if (newest) return { token: newest.token, wedding: book.data() }
        if (Date.now() >= deadlineAtMs) throw new Error('too late to make a link')

        const made = newArrangeToken()
        tx.set(links.doc(made), {
            weddingId,
            scope: MANAGE_SCOPE,
            createdAt: FieldValue.serverTimestamp(),
            createdBy: by,
            revokedAt: null,
            lastUsedAt: null,
            saves: 0,
        })
        // The book document is readable by anyone: a time, never the token.
        tx.update(weddingRef, { manageLinkMadeAt: FieldValue.serverTimestamp() })
        return { token: made, wedding: book.data() }
    })
    // The link opens the book too. Best effort: its home screen makes the same token if this did not.
    await ensureViewToken(weddingRef, wedding, by)
        .catch(error => console.warn('[owner-link] view token not made', error?.code || 'UNKNOWN'))
    return manageLinkUrl(site(), token)
}

/**
 * Ends every active manage link of the book, for a change of owner, and marks its phone as not confirmed in
 * the same step, so nothing makes the old owner a new one in between. Returns how many. Throws when it could
 * not: then an old link still opens the book, and ownerManageLink would hand out that same one.
 */
export async function revokeManageLinks(weddingId, { by, db = adminDb } = {}) {
    return db.runTransaction(async tx => {
        // Read so that it takes turns with a link being made for the same book.
        const weddingRef = db.collection('weddings').doc(weddingId)
        await tx.get(weddingRef)
        const links = db.collection(ARRANGE_LINKS_COLLECTION)
        const found = await tx.get(links.where('weddingId', '==', weddingId))
        const active = found.docs.filter(doc => isArrangeLinkActive(doc.data()) && canManage(doc.data()))
        for (const doc of active) tx.update(links.doc(doc.id), { revokedAt: FieldValue.serverTimestamp(), revokedBy: by || null })
        tx.update(weddingRef, { ownerPhoneUnconfirmed: true })
        return active.length
    })
}

/**
 * Map of weddingId to the address there is already, for a screen or a check that goes over many books: it
 * makes nothing. Empty when they cannot be read. The caller checks who it goes to (ownersLink).
 */
export async function existingManageLinks({ db = adminDb } = {}) {
    const links = new Map()
    try {
        const found = await db.collection(ARRANGE_LINKS_COLLECTION).where('scope', '==', MANAGE_SCOPE).get()
        for (const link of usable(found.docs)) if (!links.has(link.weddingId)) links.set(link.weddingId, manageLinkUrl(site(), link.token))
    } catch (error) {
        console.warn('[owner-link] links not read', error?.code || 'UNKNOWN')
    }
    return links
}

/**
 * { weddingId } when this number is the owner of exactly one book, else { weddingId: null, why }.
 * `foreign`: every book of the number is in another language; undefined when it has none.
 */
export async function matchBookOfPhone(rawPhone, { db = adminDb } = {}) {
    const phone = normalizePhone(rawPhone)
    const variants = phoneVariants(phone)
    if (!variants.length) return { weddingId: null, why: 'none' }
    const found = await db.collection('weddings').where('ownerPhone', 'in', variants).get()
    const books = found.docs.filter(doc => doc.data().isDemo !== true && doc.data().createdVia !== 'demo')
    const foreign = books.every(doc => !manageLinkFits(doc.data()))
    if (books.length > 1) return { weddingId: null, why: 'several', foreign }
    if (!books.length || normalizePhone(books[0].data().ownerPhone) !== phone) return { weddingId: null, why: 'none' }
    return { weddingId: books[0].id, foreign }
}

/** Is this book in another language? undefined when there is no such book. */
export async function isForeignBook(weddingId, { db = adminDb } = {}) {
    const book = await db.collection('weddings').doc(weddingId).get()
    return book.exists ? !manageLinkFits(book.data()) : undefined
}

/** The id of the one book this number owns, or null. */
export async function bookOfPhone(phone, options) {
    return (await matchBookOfPhone(phone, options)).weddingId
}
