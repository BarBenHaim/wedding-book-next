// 3.12.2026: the birthday ads lead to WhatsApp. Someone who writes about a birthday
// gift gets the birthday wording: the family writes from home, no QR at an event.
// 4.12.2026: the ad's first message names the event, so the first answer is the offer itself
// (price, free first step, example) and not a question nobody answered (43 leads, 0 date replies).
import { describe, expect, it } from 'vitest'
import { TURN_LIMITS, buildDeterministicSalesReply, decideSalesTurn } from '@/lib/salesAgent/decisionPolicy'
// 22.12.2026: the free book is switched off in production (catalog.startsFree). This file covers it switched on.
process.env.WT_FREE_BOOK = 'on'

const reply = (lead, incomingText) => {
    const decision = decideSalesTurn({ lead, incomingText, todayISO: '2026-12-03' })
    const out = buildDeterministicSalesReply({ parsed: {}, decision, lead, incomingText })
    return Array.isArray(out) ? out.join('\n') : (out?.messages || [out]).join('\n')
}

// 8.12.2026: the first answer is the same free book for everyone. The birthday words and the
// birthday sample come when the lead asks how it works.
const FIRST = 'היי 😊 אפשר לפתוח ספר ברכות בחינם ולהתחיל לאסוף ברכות כבר עכשיו, זה לוקח דקה:\nhttps://app.weddingtales.co.il/start\nכשתרצו אותו מודפס בכריכה קשה, כתבו לי.'

describe('a lead who writes about a birthday', () => {
    const fresh = () => ({ isNew: true, turns: [] })
    it('gets the free book to open now, with nothing about a QR at an event', () => {
        const first = reply(fresh(), 'היי, מעניין אותי ספר ברכות ליום הולדת')
        expect(first).toBe(FIRST)
        expect(first).not.toContain('QR')
        expect(first).not.toContain('באירוע')
    })
    it('who asks how it works hears about the one link and gets the birthday sample', () => {
        const how = reply(fresh(), 'היי, איך זה עובד בספר ליום הולדת?')
        expect(how).not.toContain('סורקים QR')
        expect(how).toContain('קישור פשוט אחד')
        expect(how).toContain('https://app.weddingtales.co.il/start')
        expect(how).toContain('https://app.weddingtales.co.il/birthday')
        expect(how).not.toContain('app.weddingtales.co.il/demo')
    })
    it('who asks the price gets it with the free start, not a question, and it fits one bubble', () => {
        const priced = reply(fresh(), 'כמה עולה ספר ליום הולדת?')
        expect(priced).toContain('690 ₪')
        expect(priced).toContain('מתחילים בחינם')
        expect(priced.split('\n').filter(line => !line.includes('http')).join(' ')).not.toContain('?')
        expect(priced.length).toBeLessThanOrEqual(TURN_LIMITS.maxChars)
    })
    it('a bar mitzvah lead gets the same free book', () => {
        expect(reply(fresh(), 'מעניין אותי ספר ברכות לבר מצווה')).toBe(FIRST)
    })
})
