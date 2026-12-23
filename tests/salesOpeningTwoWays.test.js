// 23.12.2026, the owner picked a new bar/bat mitzvah opening («3 נחמד»): it signs as Bar, asks when they
// want the book in their hands and names both ways, the table stands included, and closes on the child's
// name for a sample cover and stand. Guests upload from the phone at the stands: nothing is written on them.
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/firebaseAdmin', () => ({ adminDb: {}, adminStorage: {} }))

import { decideSalesTurn, buildDeterministicSalesReply, enforceSalesReply, firstReplyCard } from '../src/lib/salesAgent/decisionPolicy'
import { MITZVAH_OFFER, withSampleQuestion, nameReceived, WHAT_YOU_GET, chosenWay } from '../src/lib/salesAgent/mitzvah'
import { nameForSample } from '../src/lib/salesAgent/designSamplesCore'
import { DEMO } from '../src/lib/salesAgent/catalog'

const BAR = 'מעניין אותי ספר ברכות לבר מצווה'
const BAT = 'מעניין אותי ספר ברכות לבת מצווה'
const fresh = { isNew: true, turns: [], offer: MITZVAH_OFFER }
const reply = (incomingText, lead) => {
    const decision = decideSalesTurn({ lead, incomingText, todayISO: '2026-12-23' })
    return buildDeterministicSalesReply({ decision, lead, incomingText })
}
const opening = (incomingText = BAR, lead = fresh) => reply(incomingText, lead).messages.join('\n\n')

const BAR_OPENING = [
    'היי, מזל טוב! 🤍',
    'כאן בר. בבר מצווה נאמרות הרבה מילים יפות, ובאלבום הברכות שלנו הן נשארות.',
    '',
    'מתי תרצו את הספר בידיים?',
    '• כבר באירוע: אוספים ברכות ותמונות מראש, וכולם מדפדפים בו בחגיגה.',
    '• אחרי האירוע: מעמדי "ברכו את" על השולחנות, וגם האורחים מוסיפים ברכה בזמן החגיגה.',
    '',
    'לדפדף בספר לדוגמה:',
    DEMO.link,
    '',
    'מתי האירוע?',
].join('\n')

// A lead who read the new opening and was offered the sample.
const asked = extra => ({
    offer: MITZVAH_OFFER, eventType: 'bar_mitzvah', stage: 'engaged', designSample: { status: 'offered' },
    turns: [{ role: 'user', text: BAR }, { role: 'assistant', text: withSampleQuestion(BAR_OPENING, 'bar') }],
    ...extra,
})

describe('the opening', () => {
    it('is the words the owner picked', () => {
        expect(opening()).toBe(BAR_OPENING)
    })

    it('ends on the name, for a cover and a stand, when the sample is offered', () => {
        const text = withSampleQuestion(opening(), 'bar')
        expect(text.endsWith(`${DEMO.link}\n\nאיך קוראים לבן? שלחו שם, ונכין לכם כריכה ומעמד "ברכו את" לדוגמה, בלי עלות.`)).toBe(true)
        expect(text).not.toContain('מתי האירוע?')
    })

    it('speaks of a bat mitzvah to her parents, and of neither when the lead did not say which', () => {
        expect(opening(BAT)).toContain('בבת מצווה נאמרות')
        expect(withSampleQuestion(opening(BAT), 'bat')).toContain('איך קוראים לבת?')
        const both = opening('מעניין אותי ספר ברכות לבר/בת מצווה')
        expect(both).toContain('בשמחה כזו נאמרות')
        expect(both).not.toMatch(/בבר מצווה|בבת מצווה/)
    })

    it('still goes out as the picture with the words under it', () => {
        const text = withSampleQuestion(opening(), 'bar')
        const card = firstReplyCard({ parsed: { messages: [text] }, lead: fresh, incomingText: BAR })
        expect(card?.text).toBe(text)
        expect(text.length).toBeLessThanOrEqual(1024)
    })

    it('a price asked at once is answered inside it', () => {
        expect(opening('כמה עולה ספר לבר מצווה?')).toContain('990 ₪')
    })
})

describe('an answer to "when do you want the book"', () => {
    it.each([
        ['כבר באירוע', 'before'], ['לפני האירוע', 'before'], ['לפני', 'before'],
        ['אחרי האירוע', 'after'], ['אחרי', 'after'], ['עם המעמדים', 'after'], ['גם באירוע', 'after'],
        ['שניהם', 'both'], ['גם וגם 🙂', 'both'],
    ])('«%s» reads as %s', (text, way) => {
        expect(chosenWay(text)).toBe(way)
    })

    // Numbers and «the second» answer the sign samples (אפשרות 1–4), and «באירוע» is in both ways.
    it.each(['אחרי שנחזור מחו״ל נדבר', 'זה לפני פסח', 'כמה זה עולה?', 'איתמר', 'כן', 'אפשרות 2', '1', 'השנייה', 'באירוע', 'בחגיגה'])('«%s» is not a choice', text => {
        expect(chosenWay(text)).toBe(null)
    })

    it.each([
        ['כבר באירוע', /הספר מגיע אליכם לפני החגיגה/],
        ['אחרי האירוע', /מעמדי "ברכו את"/],
        ['שניהם', /אפשר גם וגם/],
    ])('«%s» is acknowledged and asked for the name, not handed the sample link again', (text, words) => {
        const lead = asked()
        const decision = decideSalesTurn({ lead, incomingText: text, todayISO: '2026-12-23' })
        const out = enforceSalesReply({ parsed: { messages: ['טיוטה של המודל'], stage: 'engaged' }, decision, lead, incomingText: text })
        expect(out.messages).toHaveLength(1)
        expect(out.messages[0]).toMatch(words)
        expect(out.messages[0]).toContain('איך קוראים')
        expect(out.messages[0]).not.toContain(DEMO.link)
        expect(out.handoff).toBe(false)
        expect(nameForSample({ lead, incomingText: text, celebrantName: text })).toBe(null)
    })

    it('asks for the date instead once the name is in', () => {
        const lead = asked({ designSample: { status: 'received' } })
        const out = enforceSalesReply({ parsed: { messages: ['x'] }, decision: decideSalesTurn({ lead, incomingText: 'אחרי', todayISO: '2026-12-23' }), lead, incomingText: 'אחרי' })
        expect(out.messages[0]).toContain('מתי האירוע?')
        expect(out.messages[0]).not.toContain('איך קוראים')
    })

    const enforce = (lead, incomingText, messages = ['x']) => enforceSalesReply({
        parsed: { messages, stage: 'engaged' }, decision: decideSalesTurn({ lead, incomingText, todayISO: '2026-12-23' }), lead, incomingText,
    })

    it('only the message that asked is being answered: after anything else, the same words are left alone', () => {
        const later = asked()
        later.turns = [...later.turns, { role: 'user', text: 'איתמר' }, { role: 'assistant', text: 'איזה סגנון אהבתם?' }]
        expect(enforce(later, 'אחרי').messages.join(' ')).not.toMatch(/מעמדי "ברכו את" על השולחנות/)
    })

    it('does not confirm a book before an event that is too close', () => {
        const soon = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10)
        const out = enforce(asked({ eventDate: soon }), 'כבר באירוע')
        expect(out.messages[0]).not.toContain('מגיע אליכם לפני החגיגה')
        expect(out.messages[0]).toContain('14 ימי עסקים')
    })

    it('leaves a lead who turned out to be a birthday alone', () => {
        expect(enforce(asked({ eventType: 'birthday' }), 'אחרי האירוע').messages.join(' ')).not.toMatch(/מעמדי/)
    })

    it('a model reply that speaks of the stands is sent as it is, to nobody for checking', () => {
        const draft = 'אפשר להוסיף ברכות גם במעמדים שבאירוע, סורקים מהנייד.'
        const out = enforce(asked(), 'ואם סבתא בלי טלפון חכם', [draft])
        expect(out.messages.join(' ')).toContain('במעמדים')
        expect(out.handoff).toBeFalsy()
    })

    it('the same words from a lead who was never asked are left to the usual reply', () => {
        const lead = { offer: MITZVAH_OFFER, eventType: 'bar_mitzvah', stage: 'engaged', turns: [{ role: 'user', text: BAR }, { role: 'assistant', text: 'מתי האירוע?' }] }
        const out = enforceSalesReply({ parsed: { messages: ['x'] }, decision: decideSalesTurn({ lead, incomingText: 'אחרי', todayISO: '2026-12-23' }), lead, incomingText: 'אחרי' })
        expect(out.messages.join(' ')).not.toMatch(/מעמדי/)
    })
})

describe('the answers that follow it', () => {
    it('the reply to the name promises the cover and stand, asks which way if unanswered, then the date', () => {
        expect(nameReceived('איתמר', true)).toBe([
            'איזה כיף 🙂 נכין לכם כריכה ומעמד "ברכו את איתמר" לדוגמה ונשלח לכאן.',
            'מה מתאים לכם יותר: הספר כבר באירוע, או אחריו, עם המעמדים?',
            'מתי האירוע?',
        ].join('\n\n'))
    })

    it('does not ask the way again when it was chosen', () => {
        expect(nameReceived('איתמר', true, false, true)).not.toContain('מה מתאים לכם יותר')
    })

    it('keeps the words of a child who is not of mitzvah age: no stands', () => {
        expect(nameReceived('איתמר', false, true)).not.toMatch(/מעמד "ברכו את"? ?לדוגמה|אחריו, עם המעמדים/)
    })

    it('never says anyone writes on the stands', () => {
        expect(WHAT_YOU_GET).toContain('4. באירוע עצמו: מעמדי "ברכו את" על השולחנות, סורקים ומעלים ברכה מהנייד.')
        expect(WHAT_YOU_GET).not.toContain('כותבים עליהם')
    })
})
