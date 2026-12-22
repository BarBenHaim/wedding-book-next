// 9.12.2026: a new lead whose first message was a single emoji got the model's own opener
// ("היי, כאן Wedding Tales. האורחים סורקים QR באירוע ... לאיזה אירוע ומתי בערך?") and no picture.
// The owner: the first reply is the picture of the book with the free-book words under it.
// A first message with no words in it (an emoji, a sticker caption of symbols) is a greeting.
import { describe, it, expect } from 'vitest'
import { decideSalesTurn, enforceSalesReply, firstReplyCard } from '../src/lib/salesAgent/decisionPolicy'
// 22.12.2026: the free book is switched off in production (catalog.startsFree). This file covers it switched on.
process.env.WT_FREE_BOOK = 'on'

const MODEL_OPENER = 'היי, כאן Wedding Tales. האורחים סורקים QR באירוע, כותבים ברכה ומצרפים תמונה, ואתם מקבלים ספר בכריכה קשה עם כל הברכות. לאיזה אירוע ומתי בערך?'
const newLead = () => ({ isNew: true, stage: 'new', turns: [] })

function firstReply(incomingText) {
    const lead = newLead()
    const decision = decideSalesTurn({ lead, incomingText, todayISO: '2026-12-09' })
    const parsed = { messages: [MODEL_OPENER], stage: 'engaged', handoff: false, image: null }
    const result = enforceSalesReply({ parsed, decision, lead, incomingText })
    return { decision, result, card: firstReplyCard({ parsed: result, lead, incomingText }) }
}

describe('a first message with no words in it', () => {
    it.each(['🍒', '👋', '🙂', '😊😊', '?', '...', '❤️'])('«%s» opens with the picture and the free-book words', incomingText => {
        const { decision, result, card } = firstReply(incomingText)
        expect(decision.nextBestAction).toBe('first_touch')
        expect(result.messages.join('\n')).not.toMatch(/QR|ומתי בערך/)
        expect(card?.key).toBe('first_card_general')
        expect(card.text).toContain('https://app.weddingtales.co.il/start')
    })

    it.each(['קיבלתם את התמונות ששלחתי', 'אני צלמת ורוצה לשתף פעולה', 'יש משלוח לאילת?'])('a message with words, «%s», is still not the opening', incomingText => {
        expect(firstReply(incomingText).decision.nextBestAction).not.toBe('first_touch')
    })
})
