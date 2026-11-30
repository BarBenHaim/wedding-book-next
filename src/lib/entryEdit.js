// src/lib/entryEdit.js
//
// What the logged-in manage page may change on one blessing.
//
// The database rules refuse client updates on entries, so these edits go
// through /api/entries/update, which writes with the Admin SDK. The rules do
// not protect that road: this list is the protection. A key that is not
// handled here is dropped, and a bad value refuses the whole edit. Nothing is
// cut to fit, because a keepsake that saved half a blessing looks saved.

import { MAX_NAME_LENGTH, MAX_TEXT_LENGTH, isOwnEventPhotoUrl } from './manageLinks'

// The ceiling the database rules put on a photo address.
const MAX_URL_LENGTH = 2000
const POSITION = /^(100|[1-9]?\d)% (100|[1-9]?\d)%$/
const ROTATIONS = [0, 90, 180, 270]

const refuse = error => ({ ok: false, error })

export function validateEntryUpdate(weddingId, patch) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return refuse('bad-patch')
    const fields = {}
    const has = key => patch[key] !== undefined

    for (const [key, max] of [['name', MAX_NAME_LENGTH], ['text', MAX_TEXT_LENGTH]]) {
        if (!has(key)) continue
        if (typeof patch[key] !== 'string') return refuse(`bad-${key}`)
        if (patch[key].length > max) return refuse(`${key}-too-long`)
        fields[key] = patch[key]
    }
    for (const [key, error] of [['preserveLineBreaks', 'bad-preserve-line-breaks'], ['forceSplit', 'bad-force-split']]) {
        if (!has(key)) continue
        if (typeof patch[key] !== 'boolean') return refuse(error)
        fields[key] = patch[key]
    }
    if (has('photoPosition')) {
        // It ends up in CSS.
        if (typeof patch.photoPosition !== 'string' || !POSITION.test(patch.photoPosition)) return refuse('bad-photo-position')
        fields.photoPosition = patch.photoPosition
    }
    if (has('photoRotation')) {
        if (!ROTATIONS.includes(patch.photoRotation)) return refuse('bad-photo-rotation')
        fields.photoRotation = patch.photoRotation
    }
    if (has('photo')) {
        // A new photo sits beside the guest's own (lib/entryPhoto.js) and
        // must be a file in this event's folder.
        const url = patch.photo?.url
        if (!isOwnEventPhotoUrl(weddingId, url) || url.length >= MAX_URL_LENGTH) return refuse('photo-url-not-allowed')
        const aspect = Number(patch.photo.aspect)
        fields.imageUrlOverride = url
        fields.imgAspectOverride = Number.isFinite(aspect) && aspect > 0.05 && aspect < 20 ? aspect : null
    }

    if (!Object.keys(fields).length) return refuse('nothing-to-change')
    return { ok: true, fields }
}
