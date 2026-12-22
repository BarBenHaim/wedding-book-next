// 8.12.2026, the owner ("כן, לבנות"): a funnel nobody has to work in. The ad leads to WhatsApp,
// the bot gives the free book, and nothing it says afterwards may wait for a person or talk as if
// a shop order came first.
import { describe, it, expect } from 'vitest'
import { decideSalesTurn, buildDeterministicSalesReply } from '../src/lib/salesAgent/decisionPolicy'
import { nudgeMessage, nudgeTexts } from '../src/lib/salesAgent/leadNudgeCore'
import { buildSystemPrompt } from '../src/lib/salesAgent/prompt'
// 22.12.2026: the free book is switched off in production (catalog.startsFree). This file covers it switched on.
process.env.WT_FREE_BOOK = 'on'

const LINK = 'https://app.weddingtales.co.il/start'
const PAGES = 'אין מכסת עמודים: אוספים ברכות ותמונות בלי הגבלה, וכל ברכה מקבלת עמוד משלה.'
const PROMISES_A_PERSON = /יחזור|נחזור|אחזור|הצוות|מעבירה|בטלפון/

const reply = (lead, incomingText) => {
    const decision = decideSalesTurn({ lead, incomingText, todayISO: '2026-12-08' })
    const out = buildDeterministicSalesReply({ decision, lead, incomingText })
    return { ...out, decision, text: out.messages.join('\n') }
}
const chat = (eventType, said, extra = {}) => ({
    eventType,
    stage: 'engaged',
    turns: [{ role: 'user', text: 'היי' }, { role: 'assistant', text: said }],
    ...extra,
})
const FIRST = `היי 😊 אפשר לפתוח ספר ברכות בחינם, זה לוקח דקה:\n${LINK}`
const linked = (eventType = 'bar_mitzvah', extra = {}) => chat(eventType, FIRST, extra)
const unlinked = (eventType = 'bar_mitzvah', extra = {}) => chat(eventType, 'לאיזה אירוע זה?', extra)

describe('how many pages: answered from what the shop publishes, not handed to a person', () => {
    it.each(['כמה עמודים יש בספר?', 'כמה עמודים כלולים במחיר', 'יש מגבלת עמודים?', 'תוספת עמודים עולה?', 'כמה ברכות נכנסות בספר?', 'זה 40 עמודים או 100?'])('«%s»', text => {
        const out = reply(linked(), text)
        expect(out.text).toContain(PAGES)
        expect(out.handoff).toBe(false)
        expect(out.text).not.toMatch(PROMISES_A_PERSON)
    })

    it('with a price question gives the price too', () => {
        expect(reply(linked(), 'כמה עולה וכמה עמודים?').text).toMatch(/690[\s\S]*אין מכסת עמודים/)
    })

    it('as a first message still hands over the free book', () => {
        const out = reply({ isNew: true, turns: [] }, 'כמה עמודים יש בספר?')
        expect(out.text).toContain(PAGES)
        expect(out.text).toContain(LINK)
    })

    it('a refund question in the same breath still goes to a person', () => {
        expect(reply(linked(), 'כמה עמודים ומה מדיניות הביטול?').decision.nextBestAction).toBe('handoff_question')
    })

    it('the model is told the same fact', () => {
        const prompt = buildSystemPrompt(linked(), '2026-12-08')
        expect(prompt).toContain(PAGES)
        expect(prompt).not.toContain('על מספר עמודים')
    })
})

describe('the date reply no longer talks as if an order came first', () => {
    const asksDate = lead => ({ ...lead, turns: [...lead.turns, { role: 'assistant', text: 'מתי האירוע?' }] })

    it('after the link: what the free book already gives', () => {
        const { text } = reply(asksDate(linked()), 'ב-14 בינואר')
        expect(text).toBe('רשמתי. בספר החינמי כבר יש קישור לאורחים ושלט QR להדפסה.')
    })

    it('without the link: gives it', () => {
        const { text } = reply(asksDate(unlinked()), 'ב-14 בינואר')
        expect(text).toContain(LINK)
        expect(text).not.toContain('אחרי ההזמנה')
    })

    it('a birthday gets one link to send around', () => {
        expect(reply(asksDate(linked('birthday')), 'ב-14 בינואר').text).toContain('קישור אחד ששולחים לכל המשפחה והחברים')
    })
})

describe('hesitation: no payment first, no date pressure, nobody promised', () => {
    it.each(['זה רחוק', 'אנחנו צריכים לחשוב'])('«%s»', said => {
        const { text } = reply(linked(), said)
        expect(text).toContain('בחינם')
        expect(text).not.toMatch(/אחרי התשלום|להחליט השבוע|בסגירה עד|מתי נוח/)
        expect(text).not.toMatch(PROMISES_A_PERSON)
    })

    it('gives the link when it was never sent', () => {
        expect(reply(unlinked(), 'אנחנו צריכים לחשוב').text).toContain(LINK)
    })

    it('a second price objection keeps the one concession and drops the phone call', () => {
        const { text } = reply(linked('bar_mitzvah', { objectionCount: 1 }), 'זה יקר לנו')
        expect(text).toContain('במתנה')
        expect(text).not.toMatch(PROMISES_A_PERSON)
    })
})

describe('the one reminder brings them to the free book', () => {
    it('after the link: did you open it', () => {
        expect(nudgeMessage(linked())).toEqual({ variant: 'did_you_open', text: `היי 🙂 הספקתם לפתוח? הברכה הראשונה לוקחת דקה:\n${LINK}` })
    })

    it('without the link: the free book and when money is paid', () => {
        expect(nudgeMessage(unlinked())).toEqual({
            variant: 'free_book',
            text: `היי 🙂 אפשר לפתוח ספר ברכות בחינם ולהתחיל לאסוף ברכות כבר עכשיו, זה לוקח דקה:\n${LINK}`,
        })
    })

    it('someone who said they opened it is not asked', () => {
        const lead = linked()
        lead.turns.push({ role: 'user', text: 'פתחתי, תודה' }, { role: 'assistant', text: 'בהצלחה' })
        expect(nudgeMessage(lead).text).not.toContain('הספקתם')
    })

    it('a brit, which has no free book, keeps the plain check-in', () => {
        expect(['priced', 'open']).toContain(nudgeMessage(unlinked('brit')).variant)
    })

    it('the owner previews every wording', () => {
        expect(Object.keys(nudgeTexts())).toEqual(['did_you_open', 'free_book', 'priced', 'open'])
    })
})
