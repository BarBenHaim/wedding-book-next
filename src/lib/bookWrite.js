// The "straight into the book" blessing page: the guest fills the page of the
// book itself. Pure rules, so they are testable. An event gets it only by
// asking for it (designVariant, or ?dv= for a one-off look); every new event
// asks for it when it is created.

export const BOOK_VARIANT = 'book'

export function isBookVariant(eventType, designVariant) {
    return designVariant === BOOK_VARIANT && eventType !== 'poker'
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

// The entry the book's own renderer draws, shaped as it will be saved.
export function previewEntry({ name, text, photoUrl }) {
    return { id: 'live-preview', name: (name || '').trim(), text: text || '', imageUrl: photoUrl || null }
}

// The thank-you screen follows the blessing page's look from its first frame.
export function thanksLookParam(isBook) {
    return isBook ? `&dv=${BOOK_VARIANT}` : ''
}
