// The conversation the owner approved on 30.11.2026, after trying the bot and
// disliking it: it asked for the event in every reply, sent the demo twice and
// ended on "one moment, I will check and come back". One message per reply,
// each question once, the demo once, and no promise to come back.
import { describe, expect, it } from 'vitest'
import { DEMO, SALES_LINKS } from '@/lib/salesAgent/catalog'
import { decideSalesTurn, enforceSalesReply } from '@/lib/salesAgent/decisionPolicy'
import { buildOpeningPlan } from '@/lib/salesAgent/openingPlan'
// 22.12.2026: the free book is switched off in production (catalog.startsFree). This file covers it switched on.
process.env.WT_FREE_BOOK = 'on'

// 8.12.2026, the owner: every first reply is the free book to open now (a brit is the exception).
const START = 'https://app.weddingtales.co.il/start'
const PRINT_LINE = 'כשתרצו אותו מודפס בכריכה קשה, כתבו לי.'
const FIRST = `היי 😊 אפשר לפתוח ספר ברכות בחינם ולהתחיל לאסוף ברכות כבר עכשיו, זה לוקח דקה:\n${START}\n${PRINT_LINE}`
const TERMS = 'מתחילים בחינם, בלי כרטיס אשראי, ומשלמים רק כשהספר מוכן ואישרתם אותו להדפסה.'
// 3.12 evening, the owner: after the date the bot gives one planning tip, it does not ask for payment.
const TIP = 'בספר החינמי כבר יש קישור לאורחים ושלט QR להדפסה.'

const library = Object.fromEntries(['book_bar_mitzvah', 'cover_personalised', 'book_open_spread', 'upload_screen']
    .map(key => [key, { kind: 'image', url: `https://media.test/${key}.jpg`, caption: key }]))

function chat() {
    const lead = { isNew: true, stage: 'new', turns: [] }
    return {
        lead,
        say(incomingText, model = 'תשובה חופשית של המודל', parsed = {}) {
            const decision = decideSalesTurn({ lead: { ...lead }, incomingText, todayISO: '2026-11-30' })
            const result = enforceSalesReply({ parsed: { messages: [model], stage: 'engaged', handoff: false, image: null, ...parsed }, decision, lead: { ...lead }, incomingText })
            const plan = buildOpeningPlan({ lead: { ...lead, eventType: result.eventType || lead.eventType }, decision, settings: { openingMediaSequence: ['book_bar_mitzvah'] }, library, stats: {}, eventId: 'e' })
            lead.turns = [...lead.turns, { role: 'user', text: incomingText }, { role: 'assistant', text: result.messages.join('\n\n') }]
            Object.assign(lead, { isNew: false, stage: result.stage, eventType: result.eventType || lead.eventType })
            return { decision, result, plan, text: result.messages.join('\n\n') }
        },
    }
}

describe('the approved conversation', () => {
    const c = chat()
    const first = c.say('היי אשמח לפרטים')
    const price = c.say('מה המחיר', 'ספר מודפס עולה 990. לאיזה אירוע זה?')
    const event = c.say('בר מצווה', 'איזה כיף. מתי האירוע?')
    // The model took "half a year" as a deferral, as it did in the real chat.
    const date = c.say('חצי שנה', 'מעולה, נחזור בהמשך.', { stage: 'commit_later', customerDeferred: true })
    const yes = c.say('כן')

    it('opens with one message: the free book to open now', () => {
        expect(first.result.messages).toEqual([FIRST])
        // Every general picture we have is of a bar mitzvah, so none goes before the event is named.
        expect(first.plan.eligible).toBe(false)
        expect(first.result.image).toBeNull()
    })
    it('sends the one picture when the event is named', () => {
        expect(event.result.image).toBe('book_bar_mitzvah')
        expect([price.result.image, date.result.image]).toEqual([null, null])
    })
    it('gives the price in shekels, without the link again, and asks for the event', () => {
        expect(price.result.messages).toEqual([`690 ₪ כולל משלוח עד הבית.\n${TERMS}\nלאיזה אירוע זה?`])
        expect(price.result.image).toBeNull()
    })
    it('congratulates on the event, shows the example for the first time and asks the date', () => {
        expect(event.result.messages).toEqual([`מזל טוב! 🎉\nאפשר לראות ספר לדוגמה כאן: ${DEMO.link}\nמתי האירוע?`])
        expect(event.result.eventType).toBe('bar_mitzvah')
    })
    it('answers the date with what the free book has, no offer, and keeps the lead open', () => {
        expect(date.result.messages).toEqual([`רשמתי. ${TIP}`])
        expect(date.result.messages.join(' ')).not.toMatch(/לתשלום|₪/)
        // The price was quoted earlier in this chat, so the stage stays "offer_sent".
        expect(date.result.stage).toBe('offer_sent')
        expect(date.result.customerDeferred).toBe(false)
    })
    it('does not send the payment page on a plain yes, nothing asked for it', () => {
        expect(yes.decision.nextBestAction).toBe('answer_then_qualify')
        expect(yes.text).not.toContain(SALES_LINKS.page)
    })
    it('sends the demo once and no opening bundle after the first reply', () => {
        const all = [first, price, event, date, yes]
        expect(all.map(step => step.text).join(' ').split(DEMO.link).length - 1).toBe(1)
        expect(all.slice(1).map(step => step.plan.eligible)).toEqual([false, false, false, false])
    })
})

describe('other first messages', () => {
    it('greets the ad button, which names the event, with the free book and no question', () => {
        const { result, plan } = chat().say('מעניין אותי ספר ברכות לבר מצווה')
        expect(result.messages).toEqual([FIRST])
        expect(plan.mediaParts.map(part => part.key)).toEqual(['book_bar_mitzvah'])
    })
    it('answers a first price question with the price and the way to open free', () => {
        const { result } = chat().say('כמה עולה?')
        expect(result.messages).toEqual([`היי 😊 הספר המודפס עולה 690 ₪ כולל משלוח עד הבית.\n${TERMS}\nפותחים כאן, כבר עכשיו:\n${START}\n${PRINT_LINE}`])
        expect(result.stage).toBe('offer_sent')
    })
    it.each(['יש משלוח לאילת?', 'אני צלמת ורוצה לשתף פעולה', 'קיבלתם את התמונות ששלחתי'])('does not answer "%s" with the opening message', incomingText => {
        expect(chat().say(incomingText).decision.nextBestAction).not.toBe('first_touch')
    })
    it.each(['היי, יש משלוח לאילת?', 'שלום, אני צלמת ורוצה לשתף פעולה', 'אשמח לפרטים, מתי זה מגיע?'])('does not answer a greeting with a question, "%s", with the opening message', incomingText => {
        expect(chat().say(incomingText).decision.nextBestAction).not.toBe('first_touch')
    })
    it('gives the size when a first price question asks for it', () => {
        const { text } = chat().say('אשמח לקבל פרטים על מחיר? גודל ודוגמא')
        expect(text).toContain('22x22')
        expect(text).toContain('690 ₪')
        expect(text.split(DEMO.link).length - 1).toBe(1)
    })
    it.each(['היי', 'שלום, אפשר מידע?', 'מעוניינת', 'אשמח לפרטים'])('opens on "%s"', incomingText => {
        expect(chat().say(incomingText).decision.nextBestAction).toBe('first_touch')
    })
})

describe('later replies', () => {
    const running = () => { const c = chat(); c.say('היי אשמח לפרטים'); return c }

    it('cuts a question the bot already asked out of a free answer', () => {
        const c = running()
        expect(c.say('מה המחיר').text).toContain('לאיזה אירוע זה?')
        expect(c.say('יש משלוח?', 'כן, המשלוח עד הבית כלול. לאיזה אירוע זה?').text).toBe('כן, המשלוח עד הבית כלול.')
    })
    it.each([
        ['an empty answer', ''],
        ['an answer thrown out for call language', 'אחזור אליך בטלפון עם תשובה.'],
        ['a long answer that loses its question', `${'זה ספר יפה עם ברכות ותמונות מכל האורחים '.repeat(8)}מתאים?`],
    ])('never promises to check and come back after %s', (_name, model) => {
        const c = running()
        c.say('בר מצווה')
        const { text } = c.say('נשמע מעניין מאוד לנו', model)
        expect(text).not.toMatch(/אני בודק|מיד חוזר|אחזור/)
        expect(text.length).toBeGreaterThan(0)
    })
    it.each(['כמה זמן לוקח המשלוח?', 'אחשוב על זה', 'לא רלוונטי תודה'])('does not read "%s" as the date', incomingText => {
        const c = running()
        c.say('בר מצווה')
        expect(c.say(incomingText).decision.nextBestAction).not.toBe('offer_open')
    })
    it('writes every amount in shekels', () => {
        for (const incomingText of ['זה יקר לי', 'אני רוצה להזמין']) {
            const c = running()
            c.say('בר מצווה')
            expect(c.say(incomingText).text).not.toMatch(/\d\s*שח/)
        }
    })
    it('does not make the offer twice', () => {
        const c = running()
        c.say('בר מצווה')
        c.say('בעוד חודשיים')
        const again = c.say('כמה עולה?')
        expect(again.text).not.toContain('לשלוח קישור לתשלום?')
        expect(again.text).not.toMatch(/לאיזה אירוע|מתי האירוע/)
    })
})
