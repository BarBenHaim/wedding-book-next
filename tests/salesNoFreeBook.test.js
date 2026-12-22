// 22.12.2026, the owner: "אני לא רוצה שתשלח יותר לאנשים לפתוח ספר ברכות בחינם", and for the events that
// are not a bar or bat mitzvah: "כמו במצווה". The free book (catalog.startsFree) stays in the code, switched
// off; this file runs with it off, as in production.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DEMO, FREE_START, factsFor, startsFree } from '@/lib/salesAgent/catalog'
import { decideSalesTurn, enforceSalesReply } from '@/lib/salesAgent/decisionPolicy'
import { nudgeMessage, nudgeTexts } from '@/lib/salesAgent/leadNudgeCore'
import { buildSystemPrompt } from '@/lib/salesAgent/prompt'

const START = 'app.weddingtales.co.il/start'
const EVENTS = ['birthday', 'wedding', 'brit', 'other', null]
let saved
beforeAll(() => { saved = process.env.WT_FREE_BOOK; delete process.env.WT_FREE_BOOK })
afterAll(() => { if (saved === undefined) delete process.env.WT_FREE_BOOK; else process.env.WT_FREE_BOOK = saved })

function reply(eventType, incomingText, { turns = [], isNew = turns.length === 0, stage = 'new' } = {}) {
    const lead = { isNew, stage, eventType, turns }
    const decision = decideSalesTurn({ lead: { ...lead }, incomingText, todayISO: '2026-12-22' })
    const result = enforceSalesReply({ parsed: { messages: ['תשובה חופשית של המודל'], stage, handoff: false, image: null }, decision, lead: { ...lead }, incomingText })
    return { decision, result, text: result.messages.join('\n') }
}

describe('the free book is off', () => {
    it('nobody starts free, whatever the event', () => {
        for (const event of ['bar_mitzvah', 'bat_mitzvah', ...EVENTS]) expect(startsFree(event)).toBe(false)
    })

    it('the owner can switch it back on with one variable', () => {
        process.env.WT_FREE_BOOK = 'on'
        try {
            expect(startsFree('birthday')).toBe(true)
            expect(startsFree('brit')).toBe(false)
        } finally { delete process.env.WT_FREE_BOOK }
    })

    it.each(EVENTS)('the facts for %s carry no start link, no free book and no sample cover', event => {
        const facts = factsFor(event).join('\n')
        expect(facts).not.toContain(START)
        expect(facts).not.toMatch(/בחינם|כריכה אישית לדוגמה/)
    })

    it.each(['birthday', 'wedding', 'other'])('the prompt for %s offers the example book, not a free one', event => {
        const prompt = buildSystemPrompt({ eventType: event, turns: [] }, '2026-12-22')
        expect(prompt).not.toContain(FREE_START.link)
        expect(prompt).toContain(event === 'birthday' ? DEMO.birthdayLink : DEMO.link)
        expect(prompt).not.toMatch(/פותחים ספר ברכות בחינם|שולחים את קישור הפתיחה/)
    })
})

describe('what a lead is told', () => {
    it.each([
        ['birthday', 'מעניין אותי ספר ברכות ליום הולדת'],
        ['wedding', 'מעניין אותי ספר ברכות לחתונה'],
        ['brit', 'ספר ברכות לברית'],
        ['other', 'היי אשמח לפרטים'],
        ['birthday', 'כמה עולה?'],
        ['wedding', 'כמה עולה ספר ברכות?'],
        ['birthday', 'יש מעמדים?'],
        ['wedding', 'כמה עמודים יש?'],
    ])('%s: «%s» is answered without the start link or a free book', (event, text) => {
        const out = reply(event === 'other' ? null : event, text).text
        expect(out).not.toContain(START)
        expect(out).not.toMatch(/בחינם/)
        expect(out).not.toMatch(/שם ותמונה/)
    })

    it('the first reply to a birthday is the example book, and nothing is asked', () => {
        const out = reply('birthday', 'מעניין אותי ספר ברכות ליום הולדת').text
        expect(out).toContain(DEMO.birthdayLink)
        expect(out).not.toContain('?')
    })

    it('a price answer keeps the shop terms and ends on the soft door', () => {
        const turns = [{ role: 'user', text: 'היי' }, { role: 'assistant', text: 'מזל טוב! 🎉' }]
        const out = reply('wedding', 'כמה עולה?', { turns, stage: 'engaged' }).text
        expect(out).toMatch(/690 ₪/)
        expect(out).toContain('כשתרצו להזמין, כתבו לי.')
        expect(out).not.toContain(START)
    })

    it('"I want to order" still reaches the checkout, not a free book', () => {
        const turns = [{ role: 'user', text: 'היי' }, { role: 'assistant', text: 'מזל טוב! 🎉' }]
        const first = reply('wedding', 'אנחנו רוצים להזמין', { turns, stage: 'offer_sent' })
        expect(first.decision.nextBestAction).not.toBe('free_print')
        expect(first.text).not.toContain(START)
    })
})

describe('a lead who already has a free book', () => {
    const link = `היי 😊 אפשר לפתוח ספר ברכות בחינם ולהתחיל לאסוף ברכות כבר עכשיו, זה לוקח דקה:\nhttps://${START}\nכשתרצו אותו מודפס בכריכה קשה, כתבו לי.`
    const turns = [{ role: 'user', text: 'היי' }, { role: 'assistant', text: link }]

    it.each(['אני רוצה להדפיס', 'איך משלמים?'])('«%s» still prints from inside the book, never a second book at the shop', text => {
        const out = reply('birthday', text, { turns, stage: 'engaged' })
        expect(out.decision.nextBestAction).toBe('free_print')
        expect(out.text).toContain('מאשרים ומדפיסים')
    })
})

describe('the reminders', () => {
    it.each(['birthday', 'wedding', 'other', 'brit'])('a %s lead is never reminded to open a free book', eventType => {
        const lead = { eventType, turns: [{ role: 'user', text: 'היי' }, { role: 'assistant', text: 'מזל טוב' }] }
        const { variant, text } = nudgeMessage(lead)
        expect(['open', 'priced']).toContain(variant)
        expect(text).not.toContain(START)
        expect(text).not.toMatch(/בחינם/)
    })

    it('the wording of the two free reminders stays in the file, unused', () => {
        const texts = nudgeTexts({ eventType: 'birthday' })
        expect(texts.free_book).toContain(START)
    })
})
