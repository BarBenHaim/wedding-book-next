// 8.12.2026, the owner, on a screenshot of the first reply: no picture, weak words. Approved the
// same night ("כן, תכין"): the first reply that hands over the free book is one message, a
// picture of the book with the words under it.
import { existsSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { decideSalesTurn, buildDeterministicSalesReply, firstReplyCard } from '../src/lib/salesAgent/decisionPolicy'
// 22.12.2026: the free book is switched off in production (catalog.startsFree). This file covers it switched on.
process.env.WT_FREE_BOOK = 'on'

const LINK = 'https://app.weddingtales.co.il/start'
const CARDS = 'https://app.weddingtales.co.il/first-reply'
const words = who => `היי 😊 ככה זה נראה.\n${who} כותבים ברכה ומוסיפים תמונה מהטלפון, והכול נאסף לספר מודפס.\n\nפותחים בחינם, זה לוקח דקה:\n${LINK}`

const first = (incomingText, extra = {}) => {
    const lead = { isNew: true, turns: [], ...extra }
    const decision = decideSalesTurn({ lead, incomingText })
    const parsed = buildDeterministicSalesReply({ decision, lead, incomingText })
    return { card: firstReplyCard({ parsed, lead, incomingText }), parsed, lead }
}
const times = (text, part) => text.split(part).length - 1

describe('the first reply carries a picture of the book', () => {
    it.each([
        ['אשמח לפרטים על ספר ברכות', 'general', 'האורחים'],
        ['מעניין אותי ספר ברכות לבר מצווה', 'bar_mitzvah', 'האורחים'],
        ['ספר ברכות לבת מצווה', 'bat_mitzvah', 'האורחים'],
        ['אנחנו מתחתנים, אשמח לפרטים על ספר ברכות לחתונה', 'wedding', 'האורחים'],
        ['ספר ברכות ליום הולדת', 'birthday', 'המשפחה והחברים'],
    ])('«%s» gets the %s picture and the approved words', (text, name, who) => {
        const { card } = first(text)
        expect(card).toEqual({ key: `first_card_${name}`, url: `${CARDS}/${name}.jpg`, text: words(who) })
    })

    it.each(['general', 'bar_mitzvah', 'bat_mitzvah', 'wedding', 'birthday'])('the %s picture ships with the app and is small enough for WhatsApp', name => {
        const file = path.join(__dirname, '..', 'public', 'first-reply', `${name}.jpg`)
        expect(existsSync(file)).toBe(true)
        expect(statSync(file).size).toBeLessThan(5 * 1024 * 1024)
    })

    it('a price asked first is answered under the picture, in the price words', () => {
        const { card, parsed } = first('כמה עולה ספר לחתונה?')
        expect(card.url).toBe(`${CARDS}/wedding.jpg`)
        expect(card.text).toBe(parsed.messages.join('\n\n'))
    })

    it('«how does it work» is answered once, with the example under the words', () => {
        const { card } = first('איך עובד ספר ברכות ליום הולדת?')
        expect(card.text).toBe(`${words('המשפחה והחברים')}\nאפשר לראות דוגמה: https://app.weddingtales.co.il/birthday`)
    })

    it('a brit has no free book and no picture', () => {
        expect(first('ספר ברכות לברית').card).toBeNull()
    })

    it('only the first reply: not a lead who already wrote', () => {
        const parsed = { messages: [`פותחים כאן, כבר עכשיו:\n${LINK}`] }
        expect(firstReplyCard({ parsed, lead: { isNew: false, turns: [] }, incomingText: 'איך מתחילים?' })).toBeNull()
    })

    it('a first reply without the free link stays as it is', () => {
        const parsed = { messages: ['מעביר את זה לבדיקה.'] }
        expect(firstReplyCard({ parsed, lead: { isNew: true, turns: [] }, incomingText: 'היי' })).toBeNull()
    })

    it('words too long for a WhatsApp caption go out without the picture', () => {
        const parsed = { messages: [`${'מילה '.repeat(220)}\n${LINK}`] }
        expect(firstReplyCard({ parsed, lead: { isNew: true, turns: [] }, incomingText: 'היי' })).toBeNull()
    })
})

describe('the chat goes on from the picture as it did from the text', () => {
    const after = () => {
        const { card } = first('ספר ברכות לבר מצווה')
        return {
            eventType: 'bar_mitzvah',
            stage: 'engaged',
            turns: [{ role: 'user', text: 'ספר ברכות לבר מצווה' }, { role: 'assistant', text: card.text }],
        }
    }
    const reply = incomingText => {
        const lead = after()
        const decision = decideSalesTurn({ lead, incomingText })
        return buildDeterministicSalesReply({ decision, lead, incomingText }).messages.join('\n')
    }

    it('the price answer does not send the link again', () => {
        const text = reply('כמה עולה?')
        expect(text).toContain('690 ₪')
        expect(times(text, LINK)).toBe(0)
    })

    it('a «כן» is not turned into a deposit or a shop order', () => {
        expect(reply('כן')).not.toMatch(/(?<!\d)90 ₪|600 ₪|https:\/\/weddingtales\.co\.il\//)
    })
})
