// The phones of every book's owner, normalised: the same join the customers screen makes (people.js). One
// read of one field. A lead on one of them is a customer, never planned for, never sent to, never asked about.

import { normalizePhone } from './agent'

export async function readBookPhones(db) {
    const snap = await db.collection('weddings').select('ownerPhone').get()
    return new Set(snap.docs.map(doc => normalizePhone(doc.data().ownerPhone)).filter(Boolean))
}

// For a run that must not go on without the list: a missing reader, or an answer that is not a list, is the
// same as a read that failed.
export async function requireBookPhones(deps) {
    const phones = await deps.readBookPhones()
    if (typeof phones?.has !== 'function') throw new Error('book phones unreadable')
    return phones
}
