// 9.12.2026: "how many photos in a blessing, how long can it be" went to a person and the chat
// stopped. The answer is what the guest page does: one photo, 210 characters, write another one.
import { describe, it, expect } from 'vitest'
import { decideSalesTurn, buildDeterministicSalesReply, enforceSalesReply } from '../src/lib/salesAgent/decisionPolicy'
import { BLESSING_FACT, FACTS } from '../src/lib/salesAgent/catalog'
// 22.12.2026: the free book is switched off in production (catalog.startsFree). This file covers it switched on.
process.env.WT_FREE_BOOK = 'on'

const LINK = 'https://app.weddingtales.co.il/start'
const PROMISES_A_PERSON = /יחזור|נחזור|אחזור|הצוות|מעבירה|בטלפון/

const reply = (lead, incomingText) => {
    const decision = decideSalesTurn({ lead, incomingText, todayISO: '2026-12-09' })
    const out = buildDeterministicSalesReply({ decision, lead, incomingText })
    return { ...out, decision, text: out.messages.join('\n') }
}
const linked = (eventType = 'wedding') => ({
    eventType,
    stage: 'engaged',
    turns: [{ role: 'user', text: 'היי' }, { role: 'assistant', text: `היי 😊 פותחים בחינם:\n${LINK}` }],
})

describe('photos and length of one blessing', () => {
    it('says what the guest page allows', () => {
        expect(BLESSING_FACT).toContain('תמונה אחת')
        // the owner, 9.12: never present it as a tight limit; the length can be raised per book
        expect(BLESSING_FACT).toContain('1500 תווים')
        expect(BLESSING_FACT).not.toContain('210')
        expect(BLESSING_FACT).toContain('ברכה נוספת')
        // no question in it: a later "כן" must not be read as an answer to this line
        expect(BLESSING_FACT).not.toContain('?')
        expect(FACTS).toContain(BLESSING_FACT)
    })

    it.each([
        'אפשר לצרף שתי תמונות לאותה ברכה?',
        'כמה תמונות אפשר לשים בכל ברכה',
        'ניתן להוסיף כמה תמונות?',
        'אורח יכול לשים יותר מתמונה?',
        'יש הגבלת מילים?',
        'יש מגבלה של תווים בברכה?',
        'כמה מילים אפשר לכתוב?',
        'מה אורך הברכה המקסימלי?',
    ])('answers «%s» itself', text => {
        const out = reply(linked(), text)
        expect(out.decision.nextBestAction).toBe('answer_blessing')
        expect(out.text).toContain(BLESSING_FACT)
        expect(out.handoff).toBe(false)
        expect(out.text).not.toMatch(PROMISES_A_PERSON)
        expect(out.text).not.toContain(LINK)
    })

    it('as a first message still hands over the free book', () => {
        const out = reply({ isNew: true, turns: [] }, 'לחתונה: יש הגבלת מילים בברכה?')
        expect(out.text).toContain(BLESSING_FACT)
        expect(out.text).toContain(LINK)
    })

    it('with a price question gives the price too', () => {
        expect(reply(linked(), 'כמה עולה ואפשר לצרף שתי תמונות?').text).toMatch(/690[\s\S]*תמונה אחת/)
    })

    it.each(['יש הגבלת מילים?', 'כמה עמודים יש בספר?'])('keeps «%s» with the bot even when the model asked for a person', incomingText => {
        const lead = linked()
        const decision = decideSalesTurn({ lead, incomingText, todayISO: '2026-12-09' })
        const out = enforceSalesReply({
            parsed: { messages: ['אבדוק עם הצוות'], handoff: true, handoffReason: 'אין מידע', stage: 'handoff' },
            decision,
            lead,
            incomingText,
        })
        expect(out.handoff).toBe(false)
        expect(out.stage).toBe('engaged')
        expect(out.messages.join('\n')).toMatch(/תמונה אחת|אין מכסת עמודים/)
    })

    it.each([
        'כמה עמודים יש בספר?',
        'אפשר לשלוח לי כמה תמונות לדוגמה?',
        'תכתבו לי כמה מילים על הספר',
        'אפשר להוסיף תמונה?',
    ])('leaves «%s» to its own rule', text => {
        expect(reply(linked(), text).decision.nextBestAction).not.toBe('answer_blessing')
    })

    it('leaves a refund question that rides along to a person', () => {
        expect(reply(linked(), 'יש הגבלת מילים, ומה מדיניות הביטול?').decision.nextBestAction).toBe('handoff_question')
    })
})
