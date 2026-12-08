// The owner, 8.12.2026: everyone who writes may open a book free. The wording of the first reply
// is the one he approved ("כן, להכין"). Printing it later is what is sold.
import { describe, it, expect } from 'vitest'
import { decideSalesTurn, buildDeterministicSalesReply } from '../src/lib/salesAgent/decisionPolicy'
import { buildSystemPrompt } from '../src/lib/salesAgent/prompt'
import { PRINT_REQUEST_REPLY } from '../src/lib/onboarding'

const LINK = 'https://app.weddingtales.co.il/start'
const DEMO = 'https://app.weddingtales.co.il/demo'
const SHOP = /https:\/\/weddingtales\.co\.il\//
const COVER = 'כריכה לדוגמה'
const FIRST = `היי 😊 אפשר לפתוח ספר ברכות בחינם ולהתחיל לאסוף ברכות כבר עכשיו, זה לוקח דקה:\n${LINK}\nכשתרצו אותו מודפס בכריכה קשה, כתבו לי.`

const reply = (lead, incomingText) => {
    const decision = decideSalesTurn({ lead, incomingText })
    const out = buildDeterministicSalesReply({ decision, lead, incomingText })
    return { ...out, text: out.messages.join('\n') }
}
const fresh = (extra = {}) => ({ isNew: true, turns: [], ...extra })
const afterLink = (eventType, said = FIRST) => ({
    eventType,
    stage: 'engaged',
    turns: [{ role: 'user', text: 'היי' }, { role: 'assistant', text: said }],
})
const times = (text, part) => text.split(part).length - 1

describe('the first reply gives every lead the free book', () => {
    it.each([
        'היי',
        'היי אשמח לשמוע פרטים נוספים על ספר הברכות',
        'מעניין אותי ספר ברכות לבר מצווה',
        'ספר ברכות לבת מצווה',
        'אנחנו מתחתנים, אשמח לפרטים על ספר ברכות לחתונה',
        'ספר ברכות ליום הולדת',
    ])('«%s» gets the approved words', text => {
        expect(reply(fresh(), text).messages).toEqual([FIRST])
    })

    it('someone who asks to see an example gets it too', () => {
        const { text } = reply(fresh(), 'אפשר לראות דוגמה?')
        expect(text.startsWith(FIRST)).toBe(true)
        expect(text).toContain(DEMO)
    })

    // The start page has no brit: sending it there would open the wrong book.
    it('a brit keeps the sample cover and gets no start link', () => {
        const { text } = reply(fresh(), 'ספר ברכות לברית')
        expect(text).toContain(COVER)
        expect(text).not.toContain(LINK)
    })
})

describe('the ad button pressed again', () => {
    it('points back to the link above and adds the example, without sending the link twice', () => {
        const { messages } = reply(afterLink('bar_mitzvah'), 'אפשר לקבל מידע נוסף?')
        expect(messages).toEqual([`הקישור לפתיחה בחינם נמצא למעלה 🙂 ואפשר לראות ספר לדוגמה כאן: ${DEMO}`])
    })
})

// The birthday ad's ready-made question has no "זה" in it, and was read as a general question:
// the link then hung on the model, and without a model the reply had none.
describe('«איך עובד ספר ברכות» is the same question as «איך זה עובד»', () => {
    it.each([
        ['איך עובד ספר ברכות ליום הולדת?', 'איך זה עובד ליום הולדת?'],
        ['איך עובד ספר ברכות?', 'איך זה עובד?'],
        ['איך עובד הספר?', 'איך זה עובד?'],
    ])('«%s» as a first message', (text, same) => {
        const out = reply(fresh(), text)
        expect(out.messages).toEqual(reply(fresh(), same).messages)
        expect(times(out.text, LINK)).toBe(1)
    })

    it('how delivery works is not how the book works', () => {
        expect(decideSalesTurn({ lead: fresh(), incomingText: 'איך עובד המשלוח?' }).intent).not.toBe('process')
    })
})

// A first message that is a question goes to the model, so the link must not hang on the model
// remembering it: naming the event brings it, in the approved words.
describe('a lead who opened with a question', () => {
    const questioned = {
        stage: 'engaged',
        turns: [{ role: 'user', text: 'היי, יש משלוח לאילת?' }, { role: 'assistant', text: 'כן, יש משלוח עד הבית.' }],
    }
    const WITH_CONGRATS = FIRST.replace('היי 😊', 'מזל טוב! 🎉')

    it.each([
        ['בר מצווה', DEMO],
        ['חתונה', DEMO],
        ['יום הולדת', 'https://app.weddingtales.co.il/birthday'],
    ])('gets the link and the example on naming the event, «%s»', (text, example) => {
        expect(reply(questioned, text).messages).toEqual([`${WITH_CONGRATS}\nאפשר לראות ספר לדוגמה כאן: ${example}`])
    })

    it('who already has the link gets the example then, as before', () => {
        const { text } = reply(afterLink(undefined), 'בר מצווה')
        expect(text).toContain(DEMO)
        expect(text).not.toContain(LINK)
    })

    it('with a brit gets the example, not the link', () => {
        const { text } = reply(questioned, 'ברית')
        expect(text).toContain(DEMO)
        expect(text).not.toContain(LINK)
    })
})

describe('price, with the free book', () => {
    it('a hall event that asks first hears 690 and that it starts free, and gets the link once', () => {
        const { text } = reply(fresh(), 'כמה עולה ספר לחתונה?')
        for (const part of ['690 ₪', 'משלוח', 'מתחילים בחינם']) expect(text).toContain(part)
        expect(text).not.toMatch(/(?<!\d)90 ₪|600 ₪/)
        expect(times(text, LINK)).toBe(1)
        expect(text).not.toContain(COVER)
    })

    it('a birthday pays nothing up front', () => {
        const { text } = reply(fresh(), 'כמה עולה ספר ליום הולדת?')
        expect(text).toContain('690 ₪')
        expect(text).not.toMatch(/(?<!\d)90 ₪|600 ₪|מעמדים מוכנים/)
        expect(times(text, LINK)).toBe(1)
    })

    it('after the link was sent, the price answer does not send it again', () => {
        const { text } = reply(afterLink('bar_mitzvah'), 'כמה עולה?')
        for (const part of ['690 ₪', 'מתחילים בחינם']) expect(text).toContain(part)
        expect(text).not.toContain(LINK)
        expect(text).not.toContain(COVER)
    })

    it('a lead in mid-chat who never got the link gets it with the price', () => {
        const lead = afterLink('bar_mitzvah', 'מזל טוב! 🎉')
        const { text } = reply(lead, 'כמה עולה?')
        expect(times(text, LINK)).toBe(1)
        expect(text).toContain('כשתרצו אותו מודפס בכריכה קשה, כתבו לי.')
    })
})

describe('asking to print the free book reaches a person', () => {
    it.each([
        'אני רוצה להדפיס',
        'רוצה להדפיס את הספר',
        'אפשר להדפיס?',
        'איך מדפיסים?',
        'פתחתי ספר ורוצה להדפיס',
        'רק רוצה להדפיס',
    ])('«%s»', text => {
        const out = reply(afterLink('bar_mitzvah'), text)
        expect(out.handoff).toBe(true)
        expect(out.handoffReason).toContain('להדפיס')
        expect(out.messages).toEqual([PRINT_REQUEST_REPLY])
    })

    it.each([
        'אפשר להדפיס את השלט לבד?',
        'לא רוצה להדפיס',
        'מתי אפשר להדפיס?',
    ])('«%s» is not an order', text => {
        expect(reply(afterLink('bar_mitzvah'), text).messages).not.toEqual([PRINT_REQUEST_REPLY])
    })

    it('someone who only has a file to print is still priced separately', () => {
        const out = reply(afterLink('bar_mitzvah'), 'יש לי קובץ מוכן ורוצה להדפיס')
        expect(out.text).toContain('קובץ מוכן')
    })

    // A shop order always opens a NEW book (api/createWedding), so someone who already opened one is
    // asked to say so before paying.
    it('«רוצה להזמין» keeps the order link and warns before a second book is opened', () => {
        const { messages, text } = reply(afterLink('bar_mitzvah'), 'רוצה להזמין')
        expect(text).toMatch(SHOP)
        expect(text).toContain('כבר פתחתם ספר בחינם? כתבו לי לפני התשלום')
        expect(messages.every(m => m.length <= 260)).toBe(true)
    })

    it('and «כן, פתחתי» after that goes to a person', () => {
        const asked = reply(afterLink('bar_mitzvah'), 'רוצה להזמין').text
        const out = reply(afterLink('bar_mitzvah', asked), 'כן, פתחתי')
        expect(out.handoff).toBe(true)
        expect(out.messages).toEqual([PRINT_REQUEST_REPLY])
    })
})

describe('what the model is told', () => {
    it.each(['wedding', 'bar_mitzvah', 'bat_mitzvah', 'birthday', null])('%s: offer the free book, not a sample cover', eventType => {
        const system = buildSystemPrompt({ eventType }, '2026-12-08')
        expect(system).toContain(LINK)
        expect(system).not.toContain(COVER)
    })

    it('brit: still the sample cover', () => {
        expect(buildSystemPrompt({ eventType: 'brit' }, '2026-12-08')).toContain(COVER)
    })
})
