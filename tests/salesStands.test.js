// 30.11.2026, the owner: every order includes ready stands with the sign,
// delivered home. The bot says so, and does not invent how many or when.
import { describe, expect, it } from 'vitest'
import { FACTS, PACKAGES, SALES_LINKS } from '@/lib/salesAgent/catalog'
import { TURN_LIMITS, decideSalesTurn, enforceSalesReply } from '@/lib/salesAgent/decisionPolicy'
import { buildSystemPrompt } from '@/lib/salesAgent/prompt'
import { priceFallbackMessage } from '@/lib/salesAgent/selling'

const PAY_ASK = 'לשלוח קישור לתשלום?'
function reply(incomingText, lead = { isNew: false, stage: 'engaged', eventType: 'bar_mitzvah', turns: [] }, draft = 'טיוטה של המודל', action = null) {
    const decided = decideSalesTurn({ lead, incomingText, todayISO: '2026-11-30' })
    const decision = action ? { ...decided, nextBestAction: action } : decided
    return enforceSalesReply({ parsed: { messages: [draft], stage: lead.stage || 'engaged', handoff: false, image: null }, decision, lead, incomingText }).messages.join('\n')
}

describe('the stands that come with every order', () => {
    it('are part of the package', () => {
        expect(PACKAGES[0].includes).toContain('מעמדים מוכנים עם השלט, מגיעים עד הבית')
    })
    it('are a fact the model gets, with what it does not know', () => {
        const prompt = buildSystemPrompt({ eventType: 'bar_mitzvah' }, '2026-11-30')
        expect(prompt).toContain('כל הזמנה כוללת גם מעמדים מוכנים עם שלט ה-QR, שמגיעים עד הבית.')
        expect(prompt).toContain('כמה מעמדים מקבלים ומתי הם מגיעים עדיין לא ידוע לך')
        // The sign by mail is still sent; the stands come on top of it.
        expect(FACTS.join(' ')).toContain('שלט QR להדפסה')
    })
    it('are said with the price', () => {
        const quote = reply('כמה זה עולה?')
        expect(quote).toContain('690 ₪ כולל מעמדים מוכנים לאירוע ומשלוח עד הבית.')
        expect(quote).toContain('מתי האירוע?')
    })
    it('are said when the first message asks the price', () => {
        const first = reply('כמה עולה?', { isNew: true, stage: 'new', turns: [] })
        expect(first).toContain('הספר המודפס עולה 690 ₪ כולל מעמדים מוכנים לאירוע ומשלוח עד הבית')
        expect(first.length).toBeLessThanOrEqual(TURN_LIMITS.maxChars)
    })
    it('are said in the offer, which still fits one bubble with its close', () => {
        const lead = { isNew: false, stage: 'engaged', eventType: 'bat_mitzvah', celebrantName: 'אברהם יהונתן בן-דוד אליהו', turns: [] }
        const offer = reply('בר מצווה', lead, 'טיוטה', 'present_offer')
        expect(offer).toContain('מעמדים')
        expect(offer).toContain('רוצה שאפתח')
        expect(offer.length).toBeLessThanOrEqual(TURN_LIMITS.maxChars)
    })
    it('are said with the payment link', () => {
        const lead = { isNew: false, stage: 'offer_sent', eventType: 'bar_mitzvah', turns: [{ role: 'assistant', text: PAY_ASK }] }
        const sent = reply('כן', lead)
        expect(sent).toContain(SALES_LINKS.page)
        expect(sent).toContain('מעמדים מוכנים מגיעים אליכם עד הבית.')
    })
    it('are in the line used when a price answer has to be repaired', () => {
        expect(priceFallbackMessage()).toContain('מעמדים מוכנים')
    })
    it('are not taken out of what the model says', () => {
        const said = 'כן, כל הזמנה כוללת מעמדים מוכנים עם השלט, והם מגיעים עד הבית.'
        expect(reply('אתם שולחים גם מעמדים?', undefined, said)).toContain('מעמדים מוכנים')
    })
})
