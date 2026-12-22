// 10.12.2026: leads who pressed the ad button again, days after their last message, got "the link
// is above" and "it is all above". Above was a note about a voice message, or an old price.
// The owner: that is not good. A tap asks for the information again, so it gets the information.
import { describe, it, expect } from 'vitest'
import { decideSalesTurn, enforceSalesReply, firstReplyCard } from '../src/lib/salesAgent/decisionPolicy'
// 22.12.2026: the free book is switched off in production (catalog.startsFree). This file covers it switched on.
process.env.WT_FREE_BOOK = 'on'

const TAP = 'שלום! אפשר לקבל מידע נוסף על זה?'
const LINK = 'https://app.weddingtales.co.il/start'
const DEMO = 'https://app.weddingtales.co.il/demo'
const ABOVE = /למעלה/
const MINUTE = 60_000
const DAYS = 86_400_000
const user = (text, ago) => ({ role: 'user', text, at: Date.now() - ago })
const bot = (text, ago) => ({ role: 'assistant', text, at: Date.now() - ago })
const lead = (turns, extra = {}) => ({ isNew: false, stage: 'engaged', turns, ...extra })
const OPENING = `היי 😊 ככה זה נראה.\nפותחים בחינם, זה לוקח דקה:\n${LINK}`
const FIRST_WORDS = `היי 😊 אפשר לפתוח ספר ברכות בחינם ולהתחיל לאסוף ברכות כבר עכשיו, זה לוקח דקה:\n${LINK}\nכשתרצו אותו מודפס בכריכה קשה, כתבו לי.`

function send(current, incomingText = TAP) {
    // The pause after a handover runs out (the route says so); until then the bot stays quiet.
    const decision = decideSalesTurn({ lead: current, incomingText, todayISO: '2026-12-10', pausedForHuman: false })
    const parsed = { messages: ['טיוטה של המודל'], stage: 'engaged', handoff: false, image: null }
    const result = enforceSalesReply({ parsed, decision, lead: current, incomingText })
    const card = firstReplyCard({ parsed: result, lead: current, incomingText })
    return { decision, card, text: card ? card.text : result.messages.join('\n') }
}

describe('the ad button pressed again after the chat went quiet', () => {
    it('a lead whose only message was a voice note gets the opening with the picture', () => {
        const { card, text } = send(lead([
            user('[הודעה קולית]', 3 * DAYS),
            bot('קיבלתי את ההודעה הקולית.', 3 * DAYS),
            bot(`לא הצלחתי לשמוע את ההקלטה. פותחים ספר בחינם:\n${LINK}`, 2 * DAYS),
        ]))
        expect(card?.key).toBe('first_card_general')
        expect(text).toContain(LINK)
        expect(text).not.toContain('690')
        expect(text).not.toMatch(ABOVE)
    })

    it('a lead who was quoted an old price gets today\'s, with the picture of their event', () => {
        const { card, text } = send(lead([
            user('כמה עולה ספר ברכות ליום הולדת?', 4 * DAYS),
            bot('הספר עולה 990 ₪ כולל משלוח. מתי יום ההולדת?', 4 * DAYS),
        ], { stage: 'offer_sent', eventType: 'birthday' }))
        expect(card?.key).toBe('first_card_birthday')
        expect(text).not.toContain('690')
        expect(text).not.toContain('990')
        expect(text).not.toMatch(ABOVE)
    })

    it('a follow-up of ours a few minutes ago does not make it the same conversation', () => {
        const { card } = send(lead([
            user('היי', 3 * DAYS),
            bot('היי, כיף שפניתם', 3 * DAYS),
            bot(`רק מזכירים, אפשר לפתוח כאן:\n${LINK}`, 5 * MINUTE),
        ]))
        expect(card?.key).toBe('first_card_general')
    })

    it('a turn with no time on it counts as old', () => {
        const { card } = send(lead([{ role: 'user', text: TAP }, { role: 'assistant', text: OPENING }]))
        expect(card?.key).toBe('first_card_general')
    })

    it('the picture goes out once: a lead who has it gets the words and both links', () => {
        const { card, text } = send(lead([user(TAP, 3 * DAYS), bot(OPENING, 3 * DAYS)], { mediaRequested: ['first_card_general'] }))
        expect(card).toBeNull()
        expect(text).toContain(LINK)
        expect(text).toContain(DEMO)
        expect(text).not.toContain('690')
        expect(text).not.toMatch(ABOVE)
    })

    it('a brit gets its own opening, with no start link', () => {
        const { card, text } = send(lead([user('ספר ברכות לברית', 3 * DAYS), bot('היי, מזל טוב', 3 * DAYS)], { eventType: 'brit' }))
        expect(card).toBeNull()
        expect(text).not.toContain('כריכה לדוגמה')
        expect(text).toContain(DEMO)
        expect(text).not.toContain(LINK)
        expect(text).not.toMatch(ABOVE)
    })
})

describe('the ad button pressed twice in one sitting', () => {
    it('sends the links themselves, short, without the picture again', () => {
        const { card, text } = send(lead([user(TAP, 4 * MINUTE), bot(OPENING, 4 * MINUTE)], { mediaRequested: ['first_card_general'] }))
        expect(card).toBeNull()
        expect(text).toContain(LINK)
        expect(text).toContain(DEMO)
        expect(text).not.toContain('690')
        expect(text).not.toMatch(ABOVE)
    })

    it('with nothing sent yet (a voice note two minutes ago) it is the full opening', () => {
        const { card } = send(lead([user('[הודעה קולית]', 2 * MINUTE), bot('אפשר לכתוב לי?', 2 * MINUTE)]))
        expect(card?.key).toBe('first_card_general')
    })

    it.each(['handoff', 'ready_to_pay'])('a lead in %s is not pitched again', stage => {
        const { card, text } = send(lead([user('היי', 3 * DAYS), bot('מישהו מהצוות יחזור אליכם', 3 * DAYS)], { stage }))
        expect(card).toBeNull()
        expect(text).not.toContain('690')
        expect(text).toContain(DEMO)
    })
})

// The same message handled twice: the lead is no longer new, but nothing is written down yet.
describe('a tap from a lead with no earlier turns', () => {
    it('does not become a second picture', () => {
        const parsed = { messages: [FIRST_WORDS] }
        expect(firstReplyCard({ parsed, lead: lead([]), incomingText: TAP })).toBeNull()
    })
})

// The model also reads the chat, and after a voice note it likes to hand the chat to a person.
describe('a model draft that asks for a person', () => {
    it('does not take the information away', () => {
        const current = lead([user('[הודעה קולית]', 3 * DAYS), bot('מישהו מהצוות יחזור אליכם', 3 * DAYS)])
        const decision = decideSalesTurn({ lead: current, incomingText: TAP, todayISO: '2026-12-10', pausedForHuman: false })
        const result = enforceSalesReply({ parsed: { messages: ['מעבירה לצוות'], stage: 'handoff', handoff: true }, decision, lead: current, incomingText: TAP })
        expect(result.messages).toEqual([FIRST_WORDS])
        expect(result.handoff).toBe(false)
        expect(result.stage).toBe('engaged')
    })
})

describe('no other answer points above either', () => {
    it.each(['איך מתחילים?', 'אני רוצה להזמין'])('«%s» after the link was sent carries the link, and no picture', incomingText => {
        const { card, text } = send(lead([user('היי', 3 * DAYS), bot(OPENING, 3 * DAYS)]), incomingText)
        expect(card).toBeNull()
        expect(text).toContain(LINK)
        expect(text).not.toMatch(ABOVE)
    })
})
