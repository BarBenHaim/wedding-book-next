// 3.12.2026: the birthday ads lead to WhatsApp. Someone who writes about a birthday
// gift gets the birthday wording: the family writes from home, no QR at an event.
import { describe, expect, it } from 'vitest'
import { buildDeterministicSalesReply, decideSalesTurn } from '@/lib/salesAgent/decisionPolicy'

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
        expect(first).toContain('כל המשפחה והחברים כותבים ברכה')
    })
    it('is told there are no stands, that one simple link goes to everyone, and gets the birthday sample', () => {
        expect(first).toContain('בלי מעמדים ובלי QR')
        expect(first).toContain('קישור פשוט אחד')
        expect(first).toContain('https://app.weddingtales.co.il/birthday')
        expect(first).not.toContain('app.weddingtales.co.il/demo')
    })
    it('is asked when the birthday is, and that question counts as asked', () => {
        expect(first).toContain('מתי יום ההולדת?')
        const again = reply({
            isNew: false, eventType: 'birthday', stage: 'engaged',
            turns: [{ role: 'user', text: 'מעניין אותי ספר ברכות ליום הולדת' }, { role: 'assistant', text: first }],
        }, 'כמה זה עולה?')
        expect(again).not.toContain('מתי יום ההולדת?')
        expect(again).toContain('990')
    })
    it('a bar mitzvah lead still gets the event wording', () => {
        const other = reply({ isNew: true, turns: [] }, 'מעניין אותי ספר ברכות לבר מצווה')
        expect(other).toContain('סורקים QR באירוע')
        expect(other).toContain('מתי האירוע?')
    })
})
