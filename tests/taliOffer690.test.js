// The 30.12.2026 offer in Tali's own words, replayed on what leads really wrote (names invented).
import { describe, expect, it, vi } from 'vitest'
import { detailsIn, taliTurn } from '@/lib/salesAgent/tali'
import { TALI_SYSTEM, fenceReply } from '@/lib/salesAgent/taliModel'

vi.mock('@/lib/salesAgent/leads', () => ({ recordSpend: vi.fn(), toApiMessages: vi.fn() }))
vi.mock('@/lib/salesAgent/agent', () => ({ callClaude: vi.fn() }))
vi.mock('@/lib/salesAgent/claudeHealth', () => ({ noteClaudeOutcome: vi.fn() }))

const LINK = 'https://weddingtales.co.il/album/#price'
const OLD = /990|792|22\s*[×x]\s*22|מעמד|QR|סורק|checkout-link|add-to-cart|wt20bar|ברקוד/
const bar = (tali = {}, extra = {}) => ({ eventType: 'bar_mitzvah', turns: [], tali: { seen: true, ...tali }, ...extra })
const say = (text, lead = bar()) => taliTurn({ lead, text })

describe('Tali quotes the 690 offer only', () => {
    it.each(['כמה זה עולה?', 'מה המחיר', 'מה זה כולל?'])('price to «%s»', words => {
        const turn = say(words, bar({ priced: words === 'מה זה כולל?', name: 'איתי', sampled: true }))
        expect(turn.message).toContain('190 ₪')
        expect(turn.message).toContain('500 ₪')
        expect(turn.message).toContain('690 ₪')
        expect(turn.message).toContain('30×30')
        expect(turn.message).toContain(LINK)
        expect(turn.message).not.toMatch(OLD)
        expect(turn.picture).toBe(false)
    })
    it.each([
        'איך זה עובד?', 'איזה גודל הספר?', 'זה דיגיטלי?', 'זה יקר לי', 'איך מזמינים?', 'אפשר לשלם אחרי האירוע?', 'אפשר שהספר יהיה כבר באירוע?',
    ])('no old offer in the answer to «%s»', words => {
        expect(say(words, bar({ priced: true, name: 'איתי', sampled: true })).message).not.toMatch(OLD)
    })
    it('says the album has no stands', () => {
        expect(say('זה כולל מעמדים?', bar({ priced: true })).message).toContain('לא כולל מעמדים')
    })
    it('asks the date, not a way, and offers the price after it', () => {
        const turn = say('14.3', bar({ asked: 'date', name: 'איתי', sampled: true }))
        expect(turn.message).not.toMatch(OLD)
        expect(turn.tali.asked).toBe('price_offer')
    })
    it.each(['השאלה אם יש גודל יוצר גדול מ30/30', 'יש גודל יותר גדול?', 'אפשר 40 על 40?'])('size question «%s»', words => {
        expect(say(words).message).toContain('30×30')
        expect(say(words).message).not.toMatch(OLD)
    })
    it.each(['רוצה', 'אנחנו רוצים'])('«%s» after the price is an order', words => {
        const turn = say(words, bar({ priced: true, name: 'איתי', sampled: true }))
        expect(turn.message).toContain(LINK)
        expect(turn.teamNote).toBeFalsy()
    })
    it('«רוצה» before any price gets the price', () => {
        expect(say('רוצה', bar({ name: 'איתי', sampled: true })).message).toContain('690 ₪')
    })
    it.each(['אוקי', 'אוקיי', 'סבבה'])('«%s» after the price is not an order', words => {
        expect(say(words, bar({ priced: true })).message).not.toContain(LINK)
    })
    it.each(['לא זוכרת תאריך מדויק', 'עוד לא זוכרים בדיוק', 'אין לי תאריך מדויק'])('takes no name from «%s»', words => {
        expect(detailsIn(words, 'details').name).toBeNull()
    })
    it('takes a name with a family name after the name was asked', () => {
        expect(detailsIn('עומר בן טל', 'details').name).toBe('עומר בן טל')
    })
    it('does not ask the name again once it has it', () => {
        const turn = say('ב4.2.27', bar({ asked: 'date', name: 'עומר', sampled: true }))
        expect(turn.message).not.toContain('איך קוראים')
    })
    it.each(['אשמח לשיתוף פעולה', 'אני משפיענית, מעוניינים בפרסום בסטורי תמורת מוצר?', 'זה לקולאב'])('a collaboration «%s» goes to the team, no price', words => {
        const turn = say(words)
        expect(turn.handoff).toBe(true)
        expect(turn.message).not.toMatch(/₪/)
    })
    it('a handwritten blessing goes to the team', () => {
        expect(say('אפשר שסבא יכתוב בכתב יד?').teamNote).toBeTruthy()
    })
})

describe("Tali's model facts carry no old offer", () => {
    it('system prompt', () => {
        expect(TALI_SYSTEM).toContain('30x30')
        expect(TALI_SYSTEM).not.toMatch(/22x22|מעמדי|שלט QR/)
    })
    it.each(['{"reply":"מניחים מעמדים עם QR"}', '{"reply":"הספר 22x22"}', '{"reply":"זה 190 ₪"}'])('blocks %s', answer => {
        expect(fenceReply(answer)).toBeNull()
    })
})
