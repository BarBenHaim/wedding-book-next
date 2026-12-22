// 9.12.2026, the owner: the book is a quality chromo album, hard cover, square 22x22; it can be
// made 30x30 for +100 ₪. Said only to whoever asks about size, measures or paper quality.
import { describe, it, expect } from 'vitest'
import { decideSalesTurn, buildDeterministicSalesReply, enforceSalesReply } from '../src/lib/salesAgent/decisionPolicy'
import { SIZE_FACT, FACTS } from '../src/lib/salesAgent/catalog'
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

describe('the size and quality of the book', () => {
    it('states what the owner said, with the 30x30 upgrade', () => {
        expect(SIZE_FACT).toContain('כרומו')
        expect(SIZE_FACT).toContain('כריכה קשה')
        expect(SIZE_FACT).toContain('22x22')
        expect(SIZE_FACT).toContain('30x30')
        expect(SIZE_FACT).toContain('100 ₪')
        expect(SIZE_FACT).not.toContain('?')
        // the model may quote it, but is told to say it only when asked
        expect(FACTS.some(f => f.includes(SIZE_FACT) && f.includes('רק למי ששואל'))).toBe(true)
    })

    it.each([
        'מה הגודל של הספר?',
        'מה המידות של הספר',
        'באיזה גודל הספר?',
        'כמה גדול הספר?',
        'אפשר ספר יותר גדול?',
        'אפשר להגדיל את הספר?',
        'יש גם 30x30?',
        'יש 30 על 30?',
        'מה סוג הנייר?',
        'איזה איכות נייר זה?',
        'זה כרומו?',
    ])('answers «%s» itself', text => {
        const out = reply(linked(), text)
        expect(out.decision.nextBestAction).toBe('answer_size')
        expect(out.text).toContain(SIZE_FACT)
        expect(out.handoff).toBe(false)
        expect(out.text).not.toMatch(PROMISES_A_PERSON)
        expect(out.text).not.toContain(LINK)
    })

    it('as a first message still hands over the free book', () => {
        const out = reply({ isNew: true, turns: [] }, 'לחתונה: מה הגודל של הספר?')
        expect(out.text).toContain(SIZE_FACT)
        expect(out.text).toContain(LINK)
    })

    it('with a price question gives the price too', () => {
        expect(reply(linked(), 'כמה עולה ומה הגודל של הספר?').text).toMatch(/690[\s\S]*22x22/)
    })

    it('keeps the question with the bot even when the model asked for a person', () => {
        const lead = linked()
        const incomingText = 'מה המידות של הספר?'
        const decision = decideSalesTurn({ lead, incomingText, todayISO: '2026-12-09' })
        const out = enforceSalesReply({
            parsed: { messages: ['אבדוק עם הצוות'], handoff: true, handoffReason: 'אין מידע', stage: 'handoff' },
            decision,
            lead,
            incomingText,
        })
        expect(out.handoff).toBe(false)
        expect(out.stage).toBe('engaged')
        expect(out.messages.join('\n')).toContain('30x30')
    })

    it.each([
        'מה הגודל של התמונה?',
        'מה גודל האירוע שלנו? 300 אורחים',
        'כמה עולה הספר?',
        'מה כלול בספר?',
        'אפשר לראות דוגמה?',
    ])('does not mention 30x30 for «%s»', text => {
        const out = reply(linked(), text)
        expect(out.decision.nextBestAction).not.toBe('answer_size')
        expect(out.text).not.toContain('30x30')
    })

    it('never volunteers the upgrade in the opening or the price answer', () => {
        expect(reply({ isNew: true, turns: [] }, 'היי, אשמח לפרטים על הספר לחתונה').text).not.toContain('30x30')
        expect(reply(linked(), 'כמה זה עולה?').text).not.toContain('30x30')
    })
})
