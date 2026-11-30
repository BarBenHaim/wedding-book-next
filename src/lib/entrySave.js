// src/lib/entrySave.js
//
// The manage page's side of /api/entries/update: send one edit, fail loudly,
// and say in words what did not happen.

import { saveQueue } from './designSave'
import { resolveEntryPhoto } from './entryPhoto'
import { MAX_NAME_LENGTH, MAX_TEXT_LENGTH } from './manageLinks'

// One save at a time: of two requests in the air the older can land last.
const inOrder = saveQueue()

const failure = code => Object.assign(new Error(code), { code })

/** Resolves with the fields the server wrote; rejects when nothing was saved. */
export function saveEntryUpdate({ weddingId, entryId, patch, user, fetchImpl = fetch }) {
    return inOrder(async () => {
        if (!user) throw failure('not-signed-in')
        const res = await fetchImpl('/api/entries/update', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
            body: JSON.stringify({ weddingId, entryId, patch }),
            // A request that never answers would hold every save behind it.
            signal: AbortSignal.timeout?.(30000),
        })
        const data = await res.json().catch(() => null)
        if (!res.ok || !data?.ok) throw failure(data?.error || `save-failed-${res.status}`)
        return data.fields
    })
}

const MESSAGES = {
    'name-too-long': `השם ארוך מדי (עד ${MAX_NAME_LENGTH} תווים). השינוי לא נשמר.`,
    'text-too-long': `הברכה ארוכה מדי (עד ${MAX_TEXT_LENGTH} תווים). השינוי לא נשמר.`,
    'entry-not-found': 'השינוי לא נשמר: הברכה כבר לא קיימת. רעננו את העמוד.',
}
const NOT_ALLOWED = 'השינוי לא נשמר: אין הרשאה לאירוע הזה. רעננו את העמוד והתחברו מחדש.'
for (const code of ['Unauthorized', 'Forbidden', 'not-signed-in']) MESSAGES[code] = NOT_ALLOWED

export function entrySaveMessage(err) {
    return MESSAGES[err?.code] || 'השינוי לא נשמר. בדקו את החיבור ונסו שוב, ואם זה חוזר רעננו את העמוד והתחברו מחדש.'
}

/** The card as the next load would show it. */
export function applyEntryFields(entry, fields) {
    if (fields.imageUrlOverride === undefined) return { ...entry, ...fields }
    // A card already showing a replacement holds the guest's photo aside.
    const stored = entry.originalImageUrl !== undefined ? { ...entry, imageUrl: entry.originalImageUrl } : entry
    return resolveEntryPhoto({ ...stored, ...fields })
}
