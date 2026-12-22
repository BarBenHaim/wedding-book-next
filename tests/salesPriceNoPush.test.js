// 3.12.2026 (evening), the owner: the bot gives value and does not push for payment.
// The price answer states the price and ends with one soft line about opening the book;
// the payment page and the question "לשלוח קישור לתשלום?" are not in it. Whoever asks to
// order, how to start, or for the link gets the way to pay at once (the door).
import { describe, expect, it } from 'vitest'
import { buildDeterministicSalesReply, decideSalesTurn } from '@/lib/salesAgent/decisionPolicy'
import { DEMO, SALES_LINKS } from '@/lib/salesAgent/catalog'
// 22.12.2026: the free book is switched off in production (catalog.startsFree). This file covers it switched on.
process.env.WT_FREE_BOOK = 'on'

// 8.12.2026: the soft line is the way to open the book free. A brit keeps the sample cover.
const START = 'https://app.weddingtales.co.il/start'
const DOOR = `פותחים כאן, כבר עכשיו:\n${START}\nכשתרצו אותו מודפס בכריכה קשה, כתבו לי.`
const lead = (over = {}) => ({
    isNew: false, stage: 'engaged', eventType: 'bar_mitzvah',
    turns: [
        { role: 'user', text: 'מעניין אותי ספר ברכות לבר מצווה' },
        { role: 'assistant', text: `היי, מזל טוב! 🎉 הכי קל לראות: ${DEMO.link}\nמתי האירוע?` },
    ],
    ...over,
})
const answer = (over, incomingText = 'מה העלות של הספר?') => {
    const known = lead(over)
    const decision = decideSalesTurn({ lead: known, incomingText, todayISO: '2026-12-02' })
    return buildDeterministicSalesReply({ parsed: {}, decision, lead: known, incomingText }) || ''
}
const text = reply => (Array.isArray(reply) ? reply.join('\n') : typeof reply === 'string' ? reply : (reply?.messages || []).join('\n'))
const NO_PUSH = new RegExp(`מתחילים כאן|לשלוח קישור לתשלום|${SALES_LINKS.page.replace(/[.\/]/g, '\$&')}`)

describe('the price answer', () => {
    it('states the price, ends with one soft line, and does not push', () => {
        const said = text(answer())
        expect(said).toContain('690')
        expect(said.trim().endsWith(DOOR)).toBe(true)
        expect(said).not.toMatch(NO_PUSH)
    })

    it('puts the question about the event after the soft line when one is still open', () => {
        const said = text(answer({ eventType: undefined, turns: [{ role: 'user', text: 'מעניין אותי' }, { role: 'assistant', text: 'היי 😊' }] }))
        expect(said).toContain(DOOR)
        expect(said.trim().endsWith('לאיזה אירוע זה?')).toBe(true)
    })

    it('says the soft line once in a chat', () => {
        const turns = [...lead().turns, { role: 'user', text: 'כמה עולה' }, { role: 'assistant', text: `690 ₪ כולל משלוח.\n${DOOR}` }]
        expect(text(answer({ turns }, 'כמה זה עולה שוב'))).not.toContain(START)
    })

    it('stays plain for a lead who asked to continue later', () => {
        const said = text(answer({ customerDeferred: true }, 'כמה עולה? נדבר בהמשך'))
        expect(said).not.toMatch(NO_PUSH)
        expect(said).not.toContain(START)
    })
})

// 4.12.2026 (the owner): a price nobody can refuse, and a first step that costs nothing.
describe('the offer: 690 all-in, a free book first, paid when it is ready', () => {
    it('states 690 in total, paid only on print approval', () => {
        const said = text(answer())
        expect(said).toMatch(/690[\s\S]*ומשלמים רק כשהספר מוכן/)
        expect(said).not.toMatch(/990|190|800|600/)
    })

    it('offers the free book before any request to order or pay', () => {
        const said = text(answer())
        expect(said).toContain('מתחילים בחינם')
        expect(said).toContain(START)
        expect(said).not.toMatch(/להזמין עכשיו|לשלוח קישור|מקדמה היום/)
    })

    it('asks nothing in the offer itself, so the one question left is the event or the date', () => {
        const said = text(answer())
        expect((said.match(/\?/g) || []).length).toBeLessThanOrEqual(1)
    })

    it('fits the one-bubble limit for every event type', () => {
        for (const eventType of ['bar_mitzvah', 'bat_mitzvah', 'wedding', 'brit', 'birthday', 'other']) {
            const said = text(answer({ eventType, turns: [{ role: 'user', text: 'שלום' }, { role: 'assistant', text: 'היי 😊' }] }))
            expect(said.length, eventType).toBeLessThanOrEqual(260)
        }
    })
})

describe('after the date', () => {
    const afterDate = (type, incomingText = 'בעוד חודשיים') => {
        const known = lead({ eventType: type, turns: [{ role: 'user', text: 'שלום' }, { role: 'assistant', text: type === 'birthday' ? 'מתי יום ההולדת?' : 'מתי האירוע?' }] })
        const decision = decideSalesTurn({ lead: known, incomingText, todayISO: '2026-12-02' })
        return { decision, said: text(buildDeterministicSalesReply({ parsed: {}, decision, lead: known, incomingText })) }
    }
    it('notes it and says what the free book already has, with no offer', () => {
        const { decision, said } = afterDate('bar_mitzvah')
        expect(decision.nextBestAction).toBe('offer_open')
        expect(said).toContain('רשמתי. בספר החינמי כבר יש קישור לאורחים ושלט QR להדפסה.')
        expect(said).not.toMatch(/אחרי ההזמנה|₪/)
    })
    it('does not mention a QR sign to a birthday: nobody scans at a party', () => {
        const { said } = afterDate('birthday')
        expect(said).not.toContain('QR')
        expect(said).toContain('קישור אחד')
    })
})

describe('the door to ordering is always open', () => {
    const reply = incomingText => {
        const known = lead({ stage: 'offer_sent' })
        const decision = decideSalesTurn({ lead: known, incomingText, todayISO: '2026-12-02' })
        return { decision, said: text(buildDeterministicSalesReply({ parsed: {}, decision, lead: known, incomingText })) }
    }
    // 8.12.2026: a free book is opened first and paid inside it. This chat never got the link.
    it.each(['איך מזמינים?', 'איך מתחילים?', 'מה עכשיו?', 'שלח לי קישור', 'אפשר לשלם עכשיו?', 'רוצה להזמין'])('"%s" gets the way in at once', words => {
        const { decision, said } = reply(words)
        expect(decision.nextBestAction).toBe('free_print')
        expect(said).toContain(START)
        expect(said).not.toContain(SALES_LINKS.page)
        expect(said).not.toContain('לשלוח קישור לתשלום?')
    })
    it('still answers a condition before the link: "רוצה להזמין אבל מתי זה מגיע?"', () => {
        expect(reply('רוצה להזמין אבל מתי הספר מגיע?').decision.nextBestAction).toBe('answer')
    })
    it('does not turn "אפשר לשאול משהו על איך זה עובד?" into an order', () => {
        expect(reply('איך זה עובד?').decision.nextBestAction).not.toMatch(/send_payment_link|free_print/)
    })
})

describe('who is asked for a name and a photo', () => {
    const said = eventType => text(answer({ eventType, turns: [{ role: 'user', text: 'שלום' }, { role: 'assistant', text: 'היי 😊' }] }))
    it('nobody, a brit included: the free sample cover was dropped on 22.12.2026', () => {
        expect(said('brit')).not.toContain('שם ותמונה של התינוק')
        expect(said('brit')).not.toContain(START)
    })
    it('every other event gets the start page instead', () => {
        for (const type of ['wedding', 'bar_mitzvah', 'bat_mitzvah', 'birthday', 'other']) {
            expect(said(type), type).toContain(START)
            expect(said(type), type).not.toContain('שם ותמונה')
        }
    })
})
