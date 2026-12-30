// The guest's blessing page (photo/BookWrite.jsx). Pure rules, so they are testable.
//
// 30.12.2026, the owner: one simple system, not a design per event. Every event now gets this
// one page, whatever `designVariant` or `guestDesign` it saved; the old looks (moment, romantic,
// night, dawn and the studio presets) are no longer shown to guests. A poker table keeps its felt.

export const BOOK_VARIANT = 'book'

export function isBookVariant(eventType) {
    return eventType !== 'poker'
}

// What a new event adds for its guest page, however it was opened (an order, the
// free start page, the app, the admin): the guest writes straight into the page of
// the book (Bar, 8.12.2026). A poker table keeps its own felt, events that already
// exist are untouched, and a look picked later in the studio clears the variant.
export function newEventVariant(eventType) {
    return eventType === 'poker' ? {} : { designVariant: BOOK_VARIANT }
}

export function filledParts({ text, name, photoUrl }) {
    return {
        text: Boolean((text || '').trim()),
        photo: Boolean(photoUrl),
        name: Boolean((name || '').trim()),
    }
}

// What a tap on the page itself opens.
export function nextToFill(filled) {
    return ['text', 'photo', 'name'].find(part => !filled[part]) || 'text'
}

// Where "continue" leads: the part still missing. A guest who starts with the photo used to be
// walked to the name, back to the words, and through the photo again.
export function stepAfter(step, filled) {
    if (step === 'text') return filled.photo ? 'name' : 'photo'
    return filled.text ? 'name' : 'text'
}

// `label` is a key of the `photo` messages.
export function sendState({ text, submitting }) {
    if (submitting) return { disabled: true, label: 'submitting' }
    if (!(text || '').trim()) return { disabled: true, label: 'bookSendWrite' }
    return { disabled: false, label: 'bookSend' }
}

// What a tap on the send button does: back to the empty text, to the missing
// required photo, or send.
export function sendTap({ text, missingPhoto }) {
    if (!(text || '').trim()) return 'text'
    return missingPhoto ? 'photo' : 'send'
}

export function charactersLeft(text, max) {
    return Math.max(0, max - (text || '').length)
}

// The live count under the blessing: how many were written, how many are left, and whether to
// warn. 'near' from 90% of the limit, 'full' at the limit itself.
export function countState(text, max) {
    const used = Math.min((text || '').length, max)
    const left = Math.max(0, max - used)
    const level = left === 0 ? 'full' : used >= Math.ceil(max * 0.9) ? 'near' : 'ok'
    return { used, left, level }
}

// The entry the book's own renderer draws, shaped as it will be saved.
export function previewEntry({ name, text, photoUrl }) {
    return { id: 'live-preview', name: (name || '').trim(), text: text || '', imageUrl: photoUrl || null }
}

// The thank-you screen follows the blessing page's look from its first frame.
export function thanksLookParam(isBook) {
    return isBook ? `&dv=${BOOK_VARIANT}` : ''
}
