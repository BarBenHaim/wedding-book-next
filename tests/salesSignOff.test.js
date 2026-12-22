// 30.11.2026, the owner: when someone wraps up ("מחר בבוקר נדבר", "תודה") the
// bot should just say "בסדר גמור, ערב טוב", not praise, push or ask again.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SALES_LINKS } from '@/lib/salesAgent/catalog'
import { decideSalesTurn, enforceSalesReply } from '@/lib/salesAgent/decisionPolicy'
// 22.12.2026: the free book is switched off in production (catalog.startsFree). This file covers it switched on.
process.env.WT_FREE_BOOK = 'on'

const at = israel => vi.setSystemTime(new Date(israel))
beforeEach(() => { vi.useFakeTimers(); at('2026-11-30T22:55:00+02:00') })
afterEach(() => vi.useRealTimers())

const PACKAGE_WORDS = 'שלוש דוגמאות. איזו הכי אהבתם?\nhttps://weddingtales.co.il/'
function chat(over = {}) {
    const lead = { isNew: false, stage: 'engaged', eventType: 'bar_mitzvah', turns: [{ role: 'assistant', text: PACKAGE_WORDS }], ...over }
    return (text, draft = 'בכיף! איזה מהשלושה בחרתם ליהונתן?') => {
        const decision = decideSalesTurn({ lead: { ...lead }, incomingText: text, todayISO: '2026-11-30' })
        const result = enforceSalesReply({ parsed: { messages: [draft], stage: lead.stage, handoff: false, image: null }, decision, lead: { ...lead }, incomingText: text })
        const messages = result.noReply ? [] : result.messages
        lead.turns = [...lead.turns, { role: 'user', text }, ...messages.map(m => ({ role: 'assistant', text: m }))]
        lead.stage = result.stage
        if (result.customerDeferred !== undefined) lead.customerDeferred = result.customerDeferred
        return { decision, result, text: messages.join('\n') }
    }
}
const CLOSE = 'בסדר גמור, לילה טוב 😊'

describe('someone wrapping up', () => {
    it.each(['אוקיי מחר בבוקר נדבר', 'מחר יעבור יבחר איתו ביחד', 'נדבר מחר', 'מדברים בבוקר', 'אעדכן אתכם', 'בסדר, נהיה בקשר', 'מחר נחליט'])(
        'gets one plain line for "%s"', words => {
            const reply = chat()(words)
            expect(reply.text).toBe(CLOSE)
            expect(reply.result.stage).toBe('commit_later')
            expect(reply.result.customerDeferred).toBe(true)
        })
    it('then silence on the thanks that follows', () => {
        const say = chat()
        say('אוקיי מחר בבוקר נדבר')
        for (const words of ['תודה', 'תודה רבה 🙏', 'לילה טוב']) expect(say(words).result.noReply, words).toBe(true)
    })
    it('answers the first thanks after a "later" the bot worded itself, once', () => {
        const say = chat({ stage: 'commit_later', customerDeferred: true, turns: [{ role: 'assistant', text: 'מדברים מחר בבוקר.' }] })
        expect(say('תודה').text).toBe(CLOSE)
        expect(say('תודה').result.noReply).toBe(true)
    })
    // The model may word the goodbye itself, without a greeting.
    it.each(['בסדר גמור 😊', 'בסדר גמור 🙂', 'בסדר גמור, ערב טוב 🙂', 'בסדר גמור.'])('says nothing more after "%s"', said => {
        const say = chat({ stage: 'commit_later', customerDeferred: true, turns: [{ role: 'assistant', text: said }] })
        expect(say('תודה').result.noReply).toBe(true)
    })
    it.each([
        ['2026-12-01T09:00:00+02:00', 'יום נעים'],
        ['2026-12-01T14:00:00+02:00', 'יום טוב'],
        ['2026-12-01T18:30:00+02:00', 'ערב טוב'],
        ['2026-12-02T01:00:00+02:00', 'לילה טוב'],
        ['2026-12-04T15:00:00+02:00', 'שבת שלום'],
    ])('greets by the hour (%s)', (moment, greeting) => {
        at(moment)
        expect(chat()('נדבר מחר').text).toBe(`בסדר גמור, ${greeting} 😊`)
    })
})

describe('what is not a goodbye', () => {
    it.each(['נדבר על המחיר, כמה זה עולה?', 'מחר נדבר, אבל איך משלמים?', 'מחר אעביר לכם 190', 'אפשר לדבר מחר בטלפון?', 'שלחו קישור ונדבר מחר',
        // Wanting to talk now, or asking who this is: no time word, no goodbye.
        'בוא נדבר', 'רוצה שנדבר עכשיו', 'עם מי מדברים', 'אנחנו מדברים על ספר לבת מצווה', 'נדבר על העיצוב'])(
        '"%s" is answered for what it asks', words => {
            expect(chat()(words).decision.intent).not.toBe('sign_off')
        })
    it('a yes to the payment question is still a yes', () => {
        const say = chat({ eventType: 'brit', customerDeferred: true, turns: [{ role: 'assistant', text: 'לשלוח קישור לתשלום?' }] })
        const reply = say('בסדר')
        expect(reply.decision.nextBestAction).toBe('send_payment_link')
        expect(reply.text).toContain(SALES_LINKS.page)
    })
    it('thanks in the middle of a live chat is still answered', () => {
        expect(chat()('תודה', 'בכיף. מתי האירוע?').result.noReply).not.toBe(true)
    })
    it('a "בוקר טוב" the next morning is someone coming back, not wrapping up', () => {
        const yesterday = Date.now() - 11 * 3600 * 1000
        for (const last of [CLOSE, 'מדברים מחר בבוקר.']) {
            const say = chat({ stage: 'commit_later', customerDeferred: true, turns: [{ role: 'assistant', text: last, at: yesterday }] })
            const reply = say('בוקר טוב', 'בוקר טוב! איזה עיצוב בחרתם?')
            expect(reply.result.noReply, last).not.toBe(true)
            expect(reply.decision.intent, last).not.toBe('sign_off')
        }
    })
    it('a first "ערב טוב" opens a chat', () => {
        const decision = decideSalesTurn({ lead: { isNew: true, stage: 'new', turns: [] }, incomingText: 'ערב טוב', todayISO: '2026-11-30' })
        expect(decision.intent).not.toBe('sign_off')
        expect(decision.nextBestAction).not.toBe('silence')
    })
})

describe('wanting to order, in the plural', () => {
    it.each(['אנחנו רוצים להזמין', 'אנחנו רוצות להזמין'])('"%s" leads to the link', words => {
        const say = chat({ stage: 'offer_sent' })
        // 8.12.2026: a free book is opened first and paid inside it
        expect(say(words).text).toContain('https://app.weddingtales.co.il/start')
    })
})
