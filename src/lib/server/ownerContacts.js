// SERVER ONLY. A book's owner and shipping details: phone, e-mail, address. The book document is readable
// by anyone, so they live in `wedding_contacts/{weddingId}`, which the rules open to no client (the Admin SDK
// only). Books written before 27.12.2026 still carry them until scripts/move-owner-details.mjs has run: what
// is kept here wins, and the field on the book is read only where nothing is kept.
import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from '@/lib/firebaseAdmin'

export const CONTACTS = 'wedding_contacts'

/** Merged into a write of a book document, for the fields just kept apart: they do not stay on it. */
export const noPublic = (...fields) => Object.fromEntries(fields
    .flatMap(field => (field === 'ownerPhone' ? ['ownerPhone', 'phoneNormalized'] : [field]))
    .map(field => [field, FieldValue.delete()]))

/** The book as the server reads it, with its details where they always were. */
export function withContact(wedding, contact) {
    if (!wedding || !contact) return wedding
    const book = { ...wedding }
    for (const field of ['ownerPhone', 'ownerEmail']) {
        if (field in contact) book[field] = contact[field]
    }
    if (contact.shipping && book.printOrder) {
        book.printOrder = { ...book.printOrder, shippingAddress: { ...book.printOrder.shippingAddress, ...contact.shipping } }
    }
    return book
}

export async function readContact(weddingId, { db = adminDb } = {}) {
    const snap = await db.collection(CONTACTS).doc(String(weddingId)).get()
    return snap.exists ? snap.data() : null
}

/** Every kept contact by book id, for the lists that read every book. */
export async function readContacts({ db = adminDb } = {}) {
    const snap = await db.collection(CONTACTS).get()
    return new Map(snap.docs.map(doc => [doc.id, doc.data()]))
}

export async function saveContact(weddingId, fields, { db = adminDb } = {}) {
    await db.collection(CONTACTS).doc(String(weddingId)).set(fields, { merge: true })
}

/** The books of a number, each as { id, data() } with its numbers on it. `variants`: the ways it may be written. */
export async function booksOfPhone(variants, { db = adminDb } = {}) {
    if (!variants.length) return []
    const [kept, onBook] = await Promise.all([
        db.collection(CONTACTS).where('ownerPhone', 'in', variants).get(),
        db.collection('weddings').where('ownerPhone', 'in', variants).get(),
    ])
    const found = new Map(onBook.docs.map(doc => [doc.id, doc]))
    for (const doc of kept.docs) {
        if (found.has(doc.id)) continue
        const book = await db.collection('weddings').doc(doc.id).get()
        if (book.exists) found.set(doc.id, book)
    }
    const books = await Promise.all([...found.values()].map(async doc => {
        const data = withContact(doc.data(), await readContact(doc.id, { db }))
        return { id: doc.id, data: () => data }
    }))
    // a number since changed is still on an old book document
    return books.filter(book => variants.includes(book.data().ownerPhone))
}
