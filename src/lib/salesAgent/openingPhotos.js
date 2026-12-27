import { createHash } from 'crypto'
import { OPENING_PHOTO_PREFIX, TALI_PRICE_KEY } from './mediaLibrary'

// 23.12.2026, the owner: after the opening message, photos of real printed books.
// They are uploads in `sales_media` under this key, so no picture of a customer is
// ever in the repository, and switching one off there stops it.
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

// Tali's offer picture, after the bar mitzvah opening and with the price: an upload in
// `sales_media` under TALI_PRICE_KEY. None there, and the words go without it.
export function taliPriceParts(uploads = [], eventId = '') {
    const item = (Array.isArray(uploads) ? uploads : []).find(entry => entry?.key === TALI_PRICE_KEY && entry.url && !entry.disabled)
    return item
        ? [{
            partId: createHash('sha256').update(`opening:${eventId}:price`).digest('hex').slice(0, 32),
            order: 2, key: item.key, mediaKey: item.key, kind: 'image', url: item.url, caption: item.caption || '', demoEvidence: true,
        }]
        : []
}

// The cover with the child's name on it, drawn by /api/og/name-cover (27.12.2026).
export function nameCoverParts({ name, eventType, caption = '' } = {}, eventId = '') {
    const base = (process.env.NEXT_PUBLIC_BASE_URL || 'https://app.weddingtales.co.il').replace(/\/$/, '')
    return [{
        partId: createHash('sha256').update(`opening:${eventId}:cover`).digest('hex').slice(0, 32),
        order: 2, key: 'tali_name_cover', mediaKey: 'tali_name_cover', kind: 'image',
        url: `${base}/api/og/name-cover?${new URLSearchParams({ name, event: eventType })}`,
        caption, demoEvidence: false,
    }]
}
