import { describe, expect, it } from 'vitest'
import { openingPhotoParts } from '@/lib/salesAgent/openingPhotos'
import { OPENING_PHOTO_PREFIX, mergeMedia } from '@/lib/salesAgent/mediaLibrary'
import { sanitizeInboundOutcome } from '@/lib/salesAgent/inboundEventsCore'

// 23.12.2026, the owner: after the opening message, photos of real printed books.
const row = (n, extra = {}) => ({ key: `${OPENING_PHOTO_PREFIX}${n}`, url: `https://files.test/${n}.jpg`, kind: 'image', ...extra })

describe('opening photos', () => {
    it('takes them in number order, three at most, as the slots after the words', () => {
        const parts = openingPhotoParts([row(3), row(1), row(4), row(2)], 'event-1')

        expect(parts.map(part => part.url)).toEqual(['https://files.test/1.jpg', 'https://files.test/2.jpg', 'https://files.test/3.jpg'])
        expect(parts.map(part => part.order)).toEqual([2, 3, 4])
        expect(parts.map(part => part.mediaKey)).toEqual(['first_card_photo_1', 'first_card_photo_2', 'first_card_photo_3'])
        expect(parts.every(part => part.kind === 'image' && part.caption === '')).toBe(true)
        expect(new Set(parts.map(part => part.partId)).size).toBe(3)
        expect(openingPhotoParts([row(1)], 'event-1')[0].partId).toBe(parts[0].partId)
    })

    it('leaves out a photo that was switched off or has no address', () => {
        const parts = openingPhotoParts([row(1, { disabled: true }), row(2, { url: '' }), row(3), { key: 'media_1', url: 'https://files.test/other.jpg' }], 'event-1')

        expect(parts.map(part => part.mediaKey)).toEqual(['first_card_photo_3'])
    })

    // A picture with no row in the send ledger loses its delivery report.
    it('are all kept by the send ledger, after the words', () => {
        const words = { partId: 'a'.repeat(32), order: 1, kind: 'text', text: 'היי', mediaKey: null, demoEvidence: false }
        const parts = [words, ...openingPhotoParts([row(1), row(2), row(3)], 'event-1')]

        const kept = sanitizeInboundOutcome({ sendText: 'היי', openingSequenceParts: parts }).openingSequenceParts

        expect(kept.map(part => [part.partId, part.kind, part.mediaKey])).toEqual(parts.map(part => [part.partId, part.kind, part.mediaKey]))
    })

    it('are never part of the library the bot picks pictures from', () => {
        const library = mergeMedia({ cover_personalised: { url: 'https://files.test/cover.jpg' } }, [row(1), { key: 'media_1', url: 'https://files.test/other.jpg' }])

        expect(Object.keys(library)).toEqual(['cover_personalised', 'media_1'])
    })
})
