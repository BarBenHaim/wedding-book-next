// 8.12.2026, the owner's funnel 1: ad, WhatsApp, free book, payment inside the book. Someone who
// asks how to pay or to print gets that road at once: no deposit, no shop order (it would open a
// second book), and nobody to wait for. A brit has no free book and keeps the old road.
import { describe, expect, it } from 'vitest'
import { decideSalesTurn, enforceSalesReply, hasCheckoutLink } from '@/lib/salesAgent/decisionPolicy'
import { PRINT_IN_BOOK_REPLY, PRINT_REQUEST_REPLY } from '@/lib/onboarding'
// 22.12.2026: the free book is switched off in production (catalog.startsFree). This file covers it switched on.
process.env.WT_FREE_BOOK = 'on'

const LOGIN = 'https://app.weddingtales.co.il/login'
const START = 'https://app.weddingtales.co.il/start'
const PAY_STEP = 'מאשרים ומדפיסים'
const DEPOSIT = /(?<!\d)90 ₪|600 ₪|מקדמה/
const SHOP = /https:\/\/weddingtales\.co\.il\//

const FIRST = `היי 😊 אפשר לפתוח ספר ברכות בחינם ולהתחיל לאסוף ברכות כבר עכשיו, זה לוקח דקה:\n${START}\nכשתרצו אותו מודפס בכריכה קשה, כתבו לי.`

function chat({ eventType = 'bar_mitzvah', turns = [{ role: 'user', text: 'היי' }, { role: 'assistant', text: FIRST }], draft = {} } = {}) {
    const lead = { isNew: false, stage: 'engaged', eventType, turns }
    return text => {
        const decision = decideSalesTurn({ lead: { ...lead }, incomingText: text, todayISO: '2026-12-08' })
        const result = enforceSalesReply({ parsed: { messages: ['טיוטה של המודל'], stage: lead.stage, handoff: false, image: null, ...draft }, decision, lead: { ...lead }, incomingText: text })
        lead.turns = [...lead.turns, { role: 'user', text }, { role: 'assistant', text: result.messages.join('\n\n') }]
        lead.stage = result.stage
        return { ...result, action: decision.nextBestAction, text: result.messages.join('\n\n') }
    }
}
const noLink = { turns: [{ role: 'user', text: 'היי' }, { role: 'assistant', text: 'מזל טוב! 🎉' }] }

describe('asking to pay or to print a free book', () => {
    it.each([
        'אני רוצה להזמין', 'איך משלמים?', 'איך מזמינים?', 'אני רוצה להדפיס', 'איך מדפיסים?',
        'אעביר לכם 90',
    ])('«%s» gets the way to pay inside the book, and nobody has to step in', text => {
        const out = chat()(text)
        expect(out.action).toBe('free_print')
        // 10.12.2026: the link itself, never "it is above".
        expect(out.messages).toEqual([`${PRINT_IN_BOOK_REPLY}\nעוד לא פתחתם ספר? פותחים בחינם:\n${START}`])
        expect(out.handoff).toBe(false)
        expect(out.text).not.toMatch(DEPOSIT)
        expect(out.text).not.toMatch(SHOP)
        expect(out.image).toBeNull()
        expect(out.stage).toBe('ready_to_pay')
    })

    it('says where, how much and what is in it, and is not mistaken for a checkout link', () => {
        for (const part of [LOGIN, PAY_STEP, '690 ₪', 'כריכה קשה', 'משלוח']) expect(PRINT_IN_BOOK_REPLY).toContain(part)
        expect(hasCheckoutLink(PRINT_IN_BOOK_REPLY)).toBe(false)
    })

    it.each(['רוצה להזמין', 'איך משלמים?'])('«%s» from someone who never got the free link: open first, pay later, not a hot lead yet', text => {
        const out = chat(noLink)(text)
        expect(out.messages).toEqual([`בשמחה 😊 קודם פותחים את הספר, בחינם:\n${START}\nכשהוא מוכן, מדפיסים אותו מתוך הספר עצמו: 690 ₪, כריכה קשה ומשלוח עד הבית כלולים.`])
        expect(out.stage).toBe('engaged')
        expect(out.handoff).toBe(false)
    })

    it('the same for a first message that is an order', () => {
        const lead = { isNew: true, turns: [] }
        const decision = decideSalesTurn({ lead, incomingText: 'אני רוצה להזמין' })
        const out = enforceSalesReply({ parsed: { messages: ['טיוטה'] }, decision, lead, incomingText: 'אני רוצה להזמין' })
        expect(out.messages.join('\n')).toContain(START)
        expect(out.messages.join('\n')).not.toContain(LOGIN)
        expect(out.stage).not.toBe('ready_to_pay')
    })

    it('who says they opened one is told where to pay, link or no link', () => {
        const out = chat(noLink)('פתחתי ספר ורוצה להדפיס')
        expect(out.messages).toEqual([PRINT_IN_BOOK_REPLY])
        expect(out.stage).toBe('ready_to_pay')
    })

    it.each(['איך מתחילים?', 'מה עכשיו?', 'איך ממשיכים?', 'שלח לי קישור'])('«%s» is about starting: the door, not the bill', text => {
        const out = chat()(text)
        expect(out.messages).toEqual([`בשמחה 😊 פותחים כאן, כבר עכשיו:\n${START}\nכשתרצו אותו מודפס בכריכה קשה, כתבו לי.`])
        expect(out.stage).toBe('engaged')
        expect(out.handoff).toBe(false)
    })

    it('«שלח לי קישור לתשלום» is about paying', () => {
        expect(chat()('שלח לי קישור לתשלום').text).toContain(LOGIN)
    })

    it('a model that asked for a person does not pause the chat over a question already answered', () => {
        const out = chat({ draft: { handoff: true, handoffReason: 'x', stage: 'handoff' } })('איך משלמים?')
        expect(out.handoff).toBe(false)
        expect(out.stage).toBe('ready_to_pay')
        expect(out.text).toContain(LOGIN)
    })

    it.each(['אני רוצה להזמין ספר דיגיטלי', 'לא מודפס, אפשר לשלם?', 'אפשר קישור לתשלום דיגיטלי, לא מודפס?'])('«%s»: told it is free, and not counted as an order', text => {
        const out = chat()(text)
        expect(out.text).toContain('הספר עצמו נפתח בחינם')
        expect(out.text).not.toContain(PAY_STEP)
        expect(out.stage).toBe('engaged')
    })

    it('a yes after it is not answered with a deposit or a shop link', () => {
        const say = chat()
        say('איך משלמים?')
        for (const answer of ['כן', 'כן תשלחו']) {
            const out = say(answer)
            expect(out.text).not.toMatch(DEPOSIT)
            expect(out.text).not.toMatch(SHOP)
        }
    })

    it('a yes to opening the book is not turned into the 90 ₪ offer', () => {
        const out = chat({ turns: [{ role: 'assistant', text: 'רוצה שאפתח לכם את הספר?' }] })('כן')
        expect(out.action).toBe('free_print')
        expect(out.text).toContain(START)
        expect(out.text).not.toMatch(DEPOSIT)
        expect(out.stage).toBe('engaged')
    })

    it('a lead whose event is not known yet is a free one too', () => {
        expect(chat({ eventType: null })('איך משלמים?').action).toBe('free_print')
    })
})

describe('a brit has no free book', () => {
    it('still orders on the shop page', () => {
        const out = chat({ eventType: 'brit', ...noLink })('איך משלמים?')
        expect(out.action).toBe('send_payment_link')
        expect(out.text).toMatch(SHOP)
    })

    it('and a print request still reaches a person', () => {
        const out = chat({ eventType: 'brit' })('אני רוצה להדפיס')
        expect(out.messages).toEqual([PRINT_REQUEST_REPLY])
        expect(out.handoff).toBe(true)
    })

    it('a brit named in this very message counts', () => {
        expect(chat({ eventType: null, ...noLink })('רוצה להזמין לברית').action).not.toBe('free_print')
    })
})

describe('trouble paying is still asked about', () => {
    it('«הקישור לא נפתח לי» is a question, not the same road again', () => {
        const say = chat()
        say('איך משלמים?')
        expect(say('אני רוצה לשלם אבל הקישור לא נפתח').action).not.toBe('free_print')
    })
})
