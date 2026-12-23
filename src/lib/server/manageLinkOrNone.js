// The one link of a book for a message that goes out either way: '' when it cannot be made in time, and
// then the message carries the links it had before.

import { ownerManageLink } from './ownerLink'

const WAIT_MS = 4_000

export async function manageLinkOrNone(weddingId, by, options) {
    let timer
    try {
        return await Promise.race([
            ownerManageLink(weddingId, { ...options, by, deadlineAtMs: Date.now() + WAIT_MS }),
            new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error('timeout'), { code: 'TIMEOUT' })), WAIT_MS) }),
        ])
    } catch (error) {
        console.warn(`[owner-link] not made for ${by}`, error?.code || 'UNKNOWN')
        return ''
    } finally {
        clearTimeout(timer)
    }
}
