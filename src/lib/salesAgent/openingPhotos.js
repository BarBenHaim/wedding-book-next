import { createHash } from 'crypto'

// 23.12.2026, the owner: after the opening message, photos of real printed books.
// They are uploads in `sales_media` under this key, so no picture of a customer is
// ever in the repository, and switching one off there stops it. The prefix starts
// with `first_card_`, so a lead who got them counts as having had the first picture.
export const OPENING_PHOTO_PREFIX = 'first_card_photo_'
const SLOTS = 3 // Make has three picture slots.

export function openingPhotoParts(uploads = [], eventId = '') {
    return (Array.isArray(uploads) ? uploads : [])
        .filter(item => item?.key?.startsWith(OPENING_PHOTO_PREFIX) && item.url && !item.disabled)
        .sort((a, b) => a.key.localeCompare(b.key, 'en', { numeric: true }))
        .slice(0, SLOTS)
        .map((item, index) => ({
            partId: createHash('sha256').update(`opening:${eventId}:${index}:${item.key}`).digest('hex').slice(0, 32),
            order: index + 2,
            key: item.key,
            mediaKey: item.key,
            kind: 'image',
            url: item.url,
            caption: item.caption || '',
            demoEvidence: true,
        }))
}
