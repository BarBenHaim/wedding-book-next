// The deposit was paid (api/createWedding): the waiting book becomes a real one, under the same id
// the guest links, pictures and pages were made for.
import { BOOK_DEPOSIT, PENDING_BOOKS, depositFields } from '@/lib/bookDeposit'
import { CONTACTS } from '@/lib/server/ownerContacts'
import { FieldValue } from 'firebase-admin/firestore'

/**
 * → { opened: true, weddingId, wedding, ownerEmail } the book was opened now
 * → { opened: false, reason: 'already' } this order already opened it (a repeated delivery)
 * → { opened: false, reason: 'short' | 'paid_twice' | 'unknown' } a person has to look
 */
export async function openPaidBook({ db, pendingId, orderId, total, phone = '' }) {
    const pendingRef = db.collection(PENDING_BOOKS).doc(pendingId)
    const bookRef = db.collection('weddings').doc(pendingId)
    const paid = depositFields(orderId, total)

    return db.runTransaction(async tx => {
        const book = await tx.get(bookRef)
        const pending = await tx.get(pendingRef)
        if (book.exists) {
            return { opened: false, reason: book.data()?.orderId === orderId ? 'already' : 'paid_twice', weddingId: pendingId }
        }
        if (!pending.exists) return { opened: false, reason: 'unknown' }
        if (!paid) return { opened: false, reason: 'short', weddingId: pendingId, needed: BOOK_DEPOSIT }

        const { book: data, ownerEmail } = pending.data()
        const wedding = { ...data, ...paid, deposit: { ...paid.deposit, paidAt: FieldValue.serverTimestamp() }, createdAt: FieldValue.serverTimestamp() }
        tx.set(bookRef, wedding)
        // the owner's e-mail is kept apart from the book, which anyone can read
        tx.set(db.collection(CONTACTS).doc(pendingId), { ownerEmail: ownerEmail || '', ...(phone.trim() ? { ownerPhone: phone.trim() } : {}) }, { merge: true })
        tx.delete(pendingRef)
        return { opened: true, weddingId: pendingId, wedding, ownerEmail }
    })
}
