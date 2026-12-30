// 12.12.2026, the owner: the bot never throws a price at a lead. A price is said only when the
// lead asks, and then it is answered for that customer. These are the scripted messages that
// used to carry one without being asked.
import { describe, expect, it } from 'vitest'
import { decideSalesTurn, buildDeterministicSalesReply, firstReplyCard } from '../src/lib/salesAgent/decisionPolicy'
import { nudgeMessage } from '../src/lib/salesAgent/leadNudgeCore'

const PRICE = /₪|\b690\b|\b990\b|שקל/
const EVENTS = [
    ['אשמח לפרטים על ספר ברכות', 'general'],
    ['מעניין אותי ספר ברכות לבר מצווה', 'bar_mitzvah'],
    ['ספר ברכות לבת מצווה', 'bat_mitzvah'],
    ['אנחנו מתחתנים, אשמח לפרטים על ספר ברכות לחתונה', 'wedding'],
    ['ספר ברכות ליום הולדת', 'birthday'],
    ['מעניין אותי ספר ברכות לברית', 'brit'],
]

const reply = (incomingText, lead) => {
    const decision = decideSalesTurn({ lead, incomingText })
    return { parsed: buildDeterministicSalesReply({ decision, lead, incomingText }), lead, incomingText }
}

describe('no price is said unasked', () => {
    it.each(EVENTS)('the first reply to «%s» has no price, with or without the picture', text => {
        const { parsed, lead, incomingText } = reply(text, { isNew: true, turns: [] })
        expect(parsed.messages.join('\n')).not.toMatch(PRICE)
        const card = firstReplyCard({ parsed, lead, incomingText })
        if (card) expect(card.text).not.toMatch(PRICE)
    })

    it('the offer once the event is known has no price', () => {
        for (const [, type] of EVENTS) {
            const lead = { isNew: false, eventType: type === 'general' ? 'other' : type, stage: 'engaged' }
            const decision = { ...decideSalesTurn({ incomingText: 'בר מצווה', lead }), nextBestAction: 'present_offer' }
            const out = buildDeterministicSalesReply({ decision, lead, incomingText: 'בר מצווה' })
            expect(out.messages.join('\n'), type).not.toMatch(PRICE)
        }
    })

    // 30.12.2026, the owner: the reminder is the one place the price goes out unasked, with the new offer.
    it('the one reminder carries the current price only', () => {
        const lead = { turns: [{ role: 'assistant', text: 'היי', at: 1 }], eventType: 'bar_mitzvah' }
        const nudge = nudgeMessage(lead)
        expect(nudge.text).toContain('690 ₪')
        expect(nudge.text).not.toMatch(/990|792/)
    })

    it('a lead who asks the price still gets it', () => {
        const { parsed } = reply('כמה עולה ספר ליום הולדת?', { isNew: true, turns: [] })
        expect(parsed.messages.join('\n')).toMatch(/690/)
    })
})
