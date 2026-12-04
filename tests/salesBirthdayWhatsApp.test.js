// 3.12.2026: the birthday ads lead to WhatsApp. Someone who writes about a birthday
// gift gets the birthday wording: the family writes from home, no QR at an event.
// 4.12.2026: the ad's first message names the event, so the first answer is the offer itself
// (price, free first step, example) and not a question nobody answered (43 leads, 0 date replies).
import { describe, expect, it } from 'vitest'
import { TURN_LIMITS, buildDeterministicSalesReply, decideSalesTurn } from '@/lib/salesAgent/decisionPolicy'

const reply = (lead, incomingText) => {
    const decision = decideSalesTurn({ lead, incomingText, todayISO: '2026-12-03' })
    const out = buildDeterministicSalesReply({ parsed: {}, decision, lead, incomingText })
    return Array.isArray(out) ? out.join('\n') : (out?.messages || [out]).join('\n')
}

describe('a lead who writes about a birthday', () => {
    const first = reply({ isNew: true, turns: [] }, 'היי, מעניין אותי ספר ברכות ליום הולדת')
    it('is not told about scanning a QR at an event', () => {
        expect(first).not.toContain('סורקים QR')
        expect(first).not.toContain('באירוע')
        expect(first).toContain('כולם כותבים מהבית')
    })
    it('is told there are no stands, that one link goes to everyone, and gets the start page and the birthday sample', () => {
        expect(first).toContain('בלי מעמדים ובלי QR')
        expect(first).toContain('בקישור אחד')
        expect(first).toContain('https://app.weddingtales.co.il/start')
        expect(first).toContain('https://app.weddingtales.co.il/birthday')
        expect(first).not.toContain('app.weddingtales.co.il/demo')
    })
    it('gets the price and the free start in the first answer, not a question, and it fits one bubble', () => {
        expect(first).toContain('690 ₪')
        expect(first).toContain('מתחילים בחינם')
        expect(first).not.toContain('?')
        expect(first.length).toBeLessThanOrEqual(TURN_LIMITS.maxChars)
    })
    it('a bar mitzvah lead gets the price, the free cover and the example, in one bubble', () => {
        const other = reply({ isNew: true, turns: [] }, 'מעניין אותי ספר ברכות לבר מצווה')
        expect(other).toContain('690 ₪')
        expect(other).toContain('90 ₪ היום')
        expect(other).toContain('כריכה לדוגמה')
        expect(other).toContain('app.weddingtales.co.il/demo')
        expect(other).not.toContain('?')
        expect(other.length).toBeLessThanOrEqual(TURN_LIMITS.maxChars)
    })
})
