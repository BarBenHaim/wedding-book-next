// Saving what the book viewer changes about a design.
//
// The database rules let only the couple write their own event from the browser.
// The super-admin works on customers' books, so those saves go through the
// admin API. Until 30.11.2026 they were written from the browser, refused, and the
// screen said nothing.
import { isSuperAdmin } from '@/lib/superAdmin'

export async function writeDesign({ weddingId, payload, user, writeDirect, fetchImpl = fetch }) {
    // Firestore keeps its own writes in order, also while offline.
    if (!isSuperAdmin(user?.email)) return writeDirect(payload)
    return serverInOrder(() => sendToServer({ weddingId, payload, user, fetchImpl }))
}

async function sendToServer({ weddingId, payload, user, fetchImpl }) {
    const res = await fetchImpl('/api/admin/weddings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
        body: JSON.stringify({ weddingId, patch: payload }),
        // A request that never answers would hold every save behind it.
        signal: AbortSignal.timeout?.(30000),
    })
    if (!res.ok) throw new Error(`design save failed (${res.status})`)
    // The route drops a field it will not take and still answers 200.
    const { updated = [] } = await res.json()
    const lost = Object.keys(payload).filter(key => !updated.includes(key))
    if (lost.length) throw new Error(`design save dropped ${lost.join(', ')}`)
}

// A new name on every upload: the storage rules allow creating a file under an
// event and refuse writing over one.
export function coverUploadPath(weddingId, mime, now = Date.now()) {
    const ending = String(mime || '').split('/')[1]?.split('+')[0] || 'jpeg'
    return `weddings/${weddingId}/cover-${now}-${Math.random().toString(36).slice(2, 8)}.${ending}`
}

// One save at a time: of two requests in the air the older can land last.
export function saveQueue() {
    let last = Promise.resolve()
    return job => (last = last.catch(() => {}).then(job))
}

const serverInOrder = saveQueue()
