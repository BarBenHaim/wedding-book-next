// 9.12.2026: the owner asked a lead on his own phone whether the book opened; she answered
// "כן, תודה" and the bot asked her about the event again. A message that only acknowledges answers
// nothing: it gets a warm word and, once, the step that makes a new book useful.
import { describe, it, expect } from 'vitest'
import { decideSalesTurn, buildDeterministicSalesReply, enforceSalesReply, isAckOnly, ACK_LINE, ACK_VALUE_STEP } from '../src/lib/salesAgent/decisionPolicy'
// 22.12.2026: the free book is switched off in production (catalog.startsFree). This file covers it switched on.
process.env.WT_FREE_BOOK = 'on'

const LINK = 'https://app.weddingtales.co.il/start'
const NOW = Date.now()
const OPENING = `היי 😊 ככה זה נראה.\nהמשפחה והחברים כותבים ברכה ומוסיפים תמונה.\n\nפותחים בחינם, זה לוקח דקה:\n${LINK}\n690 ₪ רק אם מדפיסים, כולל משלוח.`
const chat = (assistantTexts, extra = {}) => ({
    eventType: 'birthday',
    stage: 'engaged',
    turns: [{ role: 'user', text: 'אפשר פרטים לספר יום הולדת גיל 60' }, ...assistantTexts.map(text => ({ role: 'assistant', text, at: NOW - 60_000 }))],
    ...extra,
})
const turn = (lead, incomingText) => {
    const decision = decideSalesTurn({ lead, incomingText, todayISO: '2026-12-09' })
    const out = buildDeterministicSalesReply({ decision, lead, incomingText })
    return { decision, out, text: (out.messages || []).join('\n') }
}

describe('what counts as an acknowledgment', () => {
    it.each(['כן\nתודה', 'כן תודה', 'הצלחתי, תודה', 'מעולה תודה רבה', 'כן תודה 🙏', 'אחלה', 'ממש יפה', '👍'])('«%s» is one', text => {
        expect(isAckOnly(text)).toBe(true)
    })
    it.each(['כן', 'סבבה', 'בסדר', 'לא תודה', 'תודה, כמה זה עולה?', 'כן תודה, מה המחיר', 'כן 5/1', 'בר מצווה', 'כן אשמח לראות דוגמה', 'תודה רבה על המחיר היקר', ''])('«%s» is not', text => {
        expect(isAckOnly(text)).toBe(false)
    })
})

describe('an acknowledgment after a line of ours that asked nothing', () => {
    it('replays the real chat: no event question, one useful step', () => {
        const { decision, text } = turn(chat([OPENING]), 'כן\nתודה')
        expect(decision.nextBestAction).toBe('ack_value')
        expect(text).toBe(ACK_VALUE_STEP)
        expect(text).not.toMatch(/\?|QR|מתי|איזה אירוע/)
    })

    it('says the step once; a second thanks is met with silence', () => {
        const lead = chat([OPENING, ACK_VALUE_STEP])
        expect(turn(lead, 'תודה רבה').decision.nextBestAction).toBe('silence')
    })

    it('a plain word before the link was ever sent, and silence after it', () => {
        const noLink = chat(['האורחים כותבים ברכה ומוסיפים תמונה, והכול נאסף לספר מודפס.'])
        expect(turn(noLink, 'מעולה תודה').text).toBe(ACK_LINE)
        expect(turn(chat(['האורחים כותבים ברכה.', ACK_LINE]), 'תודה').decision.nextBestAction).toBe('silence')
    })

    it('a brit has no free book to step into, so only the warm word', () => {
        expect(turn(chat([OPENING], { eventType: 'brit' }), 'כן תודה').text).toBe(ACK_LINE)
    })

    it('after our goodbye it stays silent', () => {
        expect(turn(chat(['בסדר גמור, יום נעים 😊']), 'תודה').decision.nextBestAction).toBe('silence')
    })

    it('keeps the bot with the lead even when the model asked for a person', () => {
        const lead = chat([OPENING])
        const decision = decideSalesTurn({ lead, incomingText: 'כן תודה', todayISO: '2026-12-09' })
        const out = enforceSalesReply({ parsed: { messages: ['אבדוק'], handoff: true, handoffReason: 'x', stage: 'handoff' }, decision, lead, incomingText: 'כן תודה' })
        expect(out.handoff).toBe(false)
        expect(out.messages.join('\n')).toBe(ACK_VALUE_STEP)
        expect(out.stage).toBe('engaged')
    })
})

describe('what an acknowledgment must not swallow', () => {
    it('a yes to a question of ours is still a yes', () => {
        const decision = decideSalesTurn({ lead: chat(['רוצים שאשלח קישור לתשלום?']), incomingText: 'כן', todayISO: '2026-12-09' })
        expect(decision.nextBestAction).not.toBe('ack_value')
        expect(decision.nextBestAction).not.toBe('silence')
    })

    it.each(['לא תודה', 'תודה, כמה זה עולה?', 'כן תודה, מה המחיר'])('«%s» keeps its own rule', text => {
        expect(turn(chat([OPENING]), text).decision.nextBestAction).not.toBe('ack_value')
    })

    it('a lead who said "later" keeps the plain goodbye', () => {
        const decision = decideSalesTurn({ lead: chat([OPENING], { stage: 'commit_later', customerDeferred: true }), incomingText: 'תודה', todayISO: '2026-12-09' })
        expect(decision.nextBestAction).toBe('sign_off')
    })

    it('a chat handed to a person stays quiet', () => {
        const decision = decideSalesTurn({ lead: chat([OPENING], { stage: 'handoff', human: true }), incomingText: 'כן תודה', todayISO: '2026-12-09' })
        expect(decision.nextBestAction).toBe('silence')
    })

    it('a first message is never an acknowledgment', () => {
        const decision = decideSalesTurn({ lead: { isNew: true, turns: [] }, incomingText: 'כן', todayISO: '2026-12-09' })
        expect(decision.nextBestAction).not.toBe('ack_value')
    })
})

// 13.12: after "it works in a synagogue too" the lead wrote "אה אוקיי" and the bot answered it,
// saying the same thing again.
describe('a bare "I see" after something we told', () => {
    const TOLD = 'זה עובד גם בבית כנסת. הקישור נשאר פתוח גם אחרי, כך שמי שלא הספיק כותב מהבית.'
    const said = (text, bot = TOLD, extra = {}) => decideSalesTurn({ lead: chat([bot], extra), incomingText: text, todayISO: '2026-12-13' }).nextBestAction

    it.each(['אה אוקיי', 'אה, אוקי', 'אוקיי', 'אה הבנתי', 'הבנתי', 'אהה הבנתי 🙂', 'אה'])('«%s» gets no answer', text => {
        expect(said(text)).toBe('silence')
    })

    it.each([
        'מתי האירוע?',
        'כדי להוסיף אותם, כתבו לי.',
        'אם תרצו, אשלח לכאן דוגמה של שלט.',
        'שלחו שם, ונעצב שלט לדוגמה.',
    ])('but after «%s» it can be a yes', bot => {
        expect(said('אוקיי', bot)).not.toBe('silence')
    })

    it('sends nothing at all, not even a filler line', () => {
        const lead = chat([TOLD])
        const { decision, out, text } = turn(lead, 'אה אוקיי')
        expect(text).toBe('')
        const sent = enforceSalesReply({ parsed: out, decision, lead, incomingText: 'אה אוקיי' })
        expect(sent.messages).toEqual([])
        expect(sent.handoff).toBeFalsy()
    })

    it('a question in an earlier bubble of the same answer still counts', () => {
        const lead = chat(['מתי האירוע?', 'אשמח לדעת.'])
        expect(decideSalesTurn({ lead, incomingText: 'אוקיי', todayISO: '2026-12-13' }).nextBestAction).not.toBe('silence')
    })

    it.each(['אוקיי, וכמה זה עולה?', 'אה אוקיי אז איך מתחילים', 'כן', 'לא הבנתי'])('«%s» is not one', text => {
        expect(said(text)).not.toBe('silence')
    })
})
