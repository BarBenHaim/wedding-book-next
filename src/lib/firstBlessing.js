// The first blessing, written by the book's owner while opening it (/start). It is an ordinary
// guest blessing and goes the way one goes (lib/uploadEntry), so nothing downstream can tell.

import { enqueue, genId } from './offlineQueue'
import { createGuestEditToken } from './guestEditCapability'

// What a guest gets on a new book (the guest page's default).
import { BLESSING_MAX_CHARS } from '@/lib/blessingLimit'
export const BLESSING_MAX = BLESSING_MAX_CHARS
const BUDGET_MS = 6000

export function firstBlessingEntry({ weddingId, name, text }) {
    const words = String(text || '').trim().slice(0, BLESSING_MAX)
    if (!weddingId || !words) return null
    return { id: genId(), editToken: createGuestEditToken(), weddingId, name: String(name || '').trim(), text: words, image: null }
}

const upload = async entry => (await import('./uploadEntry')).uploadQueuedEntry(entry)

// 'saved', 'failed', or 'pending' when the line is too slow to say: the screen goes on either way,
// and the write carries on behind it.
export function sendBlessing(entry, { keep = enqueue, upload: send = upload, budgetMs = BUDGET_MS } = {}) {
    const sent = (async () => {
        try { await keep(entry) } catch {} // some phones refuse; the upload does not need it
        await send(entry)
        return 'saved'
    })().catch(() => 'failed')
    let timer
    const late = new Promise(resolve => { timer = setTimeout(resolve, budgetMs, 'pending') })
    return Promise.race([sent, late]).finally(() => clearTimeout(timer))
}

// What the screen says. A couple writes to themselves; everybody else writes to the one celebrating.
export function blessingAsk(eventType, name) {
    if (eventType === 'wedding') {
        return { title: 'מה אתם מאחלים לעצמכם?', placeholder: 'שתמיד נצחק ככה, ביחד…', from: 'מי כותב?' }
    }
    const to = /^[A-Za-z]/.test(name) ? `ל-${name}` : `ל${name}`
    return { title: `מה אתם מאחלים ${to}?`, placeholder: `${name}, מזל טוב! אנחנו כל כך אוהבים אותך…`, from: 'ממי? למשל: אמא ואבא' }
}
