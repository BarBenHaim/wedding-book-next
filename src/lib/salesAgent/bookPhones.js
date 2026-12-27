// The phones of the books' owners, normalised: the same join the customers screen makes (people.js), with one
// read. The Set holds the customers: never planned for, never sent to, never asked about. Its `.open` holds the
// phones that only opened a book and did not pay (isOpenBook): they are still leads.

import { readContacts, withContact } from '@/lib/server/ownerContacts'
import { OPEN_BOOK_FIELDS, israelToday, splitBookPhones } from './leadReviewCore'

export async function readBookPhones(db, { nowMs = Date.now() } = {}) {
    const [snap, contacts] = await Promise.all([
        db.collection('weddings').select('ownerPhone', ...OPEN_BOOK_FIELDS).get(),
        readContacts({ db }),
    ])
    return splitBookPhones(snap.docs.map(doc => withContact(doc.data(), contacts.get(doc.id))), israelToday(nowMs))
}

// For a run that must not go on without the list: a missing reader, or an answer that is not a list, is the
// same as a read that failed.
export async function requireBookPhones(deps, nowMs) {
    const phones = await deps.readBookPhones(nowMs)
    if (typeof phones?.has !== 'function') throw new Error('book phones unreadable')
    return phones
}
