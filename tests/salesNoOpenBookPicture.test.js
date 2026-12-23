import { describe, expect, it } from 'vitest'

import { MEDIA } from '../src/lib/salesAgent/catalog'
import { decideSalesTurn, enforceSalesReply, pickEventImage, resolveOfferToSend } from '../src/lib/salesAgent/decisionPolicy'
import { OPENING_VARIANTS } from '../src/lib/salesAgent/experiments'
import { pickMediaFor } from '../src/lib/salesAgent/mediaGuard'
import { mergeMedia } from '../src/lib/salesAgent/mediaLibrary'
import { DEFAULT_OPENING_EXPERIMENT, normalizeOpeningExperiment } from '../src/lib/salesAgent/openingExperiment'
import { DEFAULT_OPENING_MEDIA } from '../src/lib/salesAgent/openingPlan'

// 23.12.2026, the owner, with the open-book picture in front of him: not to be sent any more.
const GONE = 'book_open_spread'
const EVENTS = ['bar_mitzvah', 'bat_mitzvah', 'wedding', 'birthday', 'brit', 'other']

describe('the open-book picture is not sent any more', () => {
    it('is not one of the bot pictures, under any name', () => {
        expect(MEDIA[GONE]).toBeUndefined()
        expect(Object.values(MEDIA).some(m => m.url.includes('book-open-spread'))).toBe(false)
    })

    it('is not picked for any event, however many others they already saw', () => {
        for (const event of EVENTS) {
            const seen = []
            for (let i = 0; i < 8; i++) {
                const key = pickEventImage(event, { imagesSent: seen })
                if (!key) break
                expect(key, event).not.toBe(GONE)
                seen.push(key)
            }
        }
    })

    it('is not what "shall I send you a picture?" turns into', () => {
        expect(resolveOfferToSend('רוצה שאשלח לך תמונה?', { lead: {} }).image).toBe('cover_personalised')
    })

    it('is not the picture fallback, even if something still names it in the library', () => {
        const library = { [GONE]: { kind: 'image' } }
        for (const eventType of EVENTS) {
            expect(pickMediaFor({ incomingText: 'איך זה נראה מבפנים?', eventType, seen: [], library })).toBeNull()
        }
    })

    it('a price objection gets a page from a real book, not this one', () => {
        const lead = { isNew: false, eventType: 'bar_mitzvah', stage: 'engaged', offer: 'mitzvah_990' }
        const decision = decideSalesTurn({ incomingText: 'יקר לי', lead, todayISO: '2026-12-23' })
        const result = enforceSalesReply({ parsed: { messages: ['טיוטה'], stage: 'engaged', handoff: false }, decision, lead, incomingText: 'יקר לי' })
        expect(result.image).toBe('pages_bar_mitzvah')
    })

    it('is in no default and no experiment instruction', () => {
        expect(DEFAULT_OPENING_MEDIA).not.toContain(GONE)
        expect(JSON.stringify(DEFAULT_OPENING_EXPERIMENT)).not.toContain(GONE)
        expect(JSON.stringify(OPENING_VARIANTS)).not.toContain(GONE)
    })

    // 25.11: a picture change made the saved settings unreadable and the bot fell back to defaults.
    it('leaves saved settings readable, including an older variant that names it', () => {
        const registeredMedia = Object.keys(mergeMedia(MEDIA, []))
        expect(() => normalizeOpeningExperiment(undefined, { registeredMedia })).not.toThrow()
        const older = {
            enabled: true,
            minSamplePerVariant: 30,
            variants: [{
                id: 'A', label: 'ישן', enabled: true, weight: 100, revision: 1,
                blocks: [
                    { id: 'a-spread', type: 'media', mediaKey: GONE },
                    { id: 'a-event', type: 'ask_event', text: 'לאיזה אירוע?' },
                    { id: 'a-stop', type: 'stop' },
                ],
            }],
        }
        expect(() => normalizeOpeningExperiment(older, { registeredMedia })).not.toThrow()
    })
})
