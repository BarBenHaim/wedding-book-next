// 1.12.2026, the owner: the birthday book comes without stands (people write from
// home through a link). Every other event keeps them (salesStands.test.js).
import { describe, expect, it } from 'vitest'
import { SALES_LINKS } from '@/lib/salesAgent/catalog'
import { TURN_LIMITS, decideSalesTurn, enforceSalesReply } from '@/lib/salesAgent/decisionPolicy'
import { buildSystemPrompt } from '@/lib/salesAgent/prompt'
import { priceFallbackMessage } from '@/lib/salesAgent/selling'

const PAY_ASK = 'לשלוח קישור לתשלום?'
const BIRTHDAY = { isNew: false, stage: 'engaged', eventType: 'birthday', turns: [] }
function reply(incomingText, lead = BIRTHDAY, draft = 'טיוטה של המודל', action = null) {
    const decided = decideSalesTurn({ lead, incomingText, todayISO: '2026-12-01' })
    const decision = action ? { ...decided, nextBestAction: action } : decided
    return enforceSalesReply({ parsed: { messages: [draft], stage: lead.stage || 'engaged', handoff: false, image: null }, decision, lead, incomingText }).messages.join('\n')
}

describe('a birthday book comes without stands', () => {
    it('says the price without them', () => {
        const quote = reply('כמה זה עולה?')
        expect(quote).toContain('690 ₪ כולל משלוח עד הבית.')
        expect(quote).toContain('מתחילים בחינם')
        expect(quote).not.toMatch(/מקדמה|90 ₪ היום|600/)
        expect(quote).not.toContain('מעמד')
    })

    // 4.12.2026: a birthday opens free, on the start page; the cover sample is for the other events.
    it('opens the book free for a birthday and sends the start page, not a sample cover', () => {
        const quote = reply('כמה זה עולה?')
        expect(quote).toContain('https://app.weddingtales.co.il/start')
        expect(quote).toContain('משלמים רק כשהספר מוכן')
        expect(quote).toContain('כשתרצו אותו מודפס בכריכה קשה, כתבו לי.')
        expect(quote).not.toContain('כריכה לדוגמה')
        expect(quote.length).toBeLessThanOrEqual(TURN_LIMITS.maxChars)
    })

    it('says the start page once in a chat', () => {
        const turns = [{ role: 'user', text: 'כמה זה עולה?' }, { role: 'assistant', text: 'x\nhttps://app.weddingtales.co.il/start' }]
        expect(reply('כמה זה עולה שוב?', { ...BIRTHDAY, turns })).not.toContain('app.weddingtales.co.il/start')
    })

    it('still takes a deposit from the other events, which open free the same way', () => {
        const quote = reply('כמה זה עולה?', { ...BIRTHDAY, eventType: 'bar_mitzvah' })
        expect(quote).toContain('90 ₪')
        expect(quote).toContain('600 ₪')
        expect(quote).toContain('app.weddingtales.co.il/start')
        expect(quote).not.toContain('כריכה לדוגמה')
    })

    it('says the first price without them, when the first message names the birthday', () => {
        const first = reply('כמה עולה ספר ליום הולדת?', { isNew: true, stage: 'new', turns: [] })
        expect(first).toContain('הספר המודפס עולה 690 ₪ כולל משלוח עד הבית')
        expect(first).not.toContain('מעמד')
        expect(first.length).toBeLessThanOrEqual(TURN_LIMITS.maxChars)
    })

    it('makes the offer without them', () => {
        const offer = reply('יום הולדת', { ...BIRTHDAY, celebrantName: 'רות' }, 'טיוטה', 'present_offer')
        expect(offer).toContain('690 ₪')
        expect(offer).toContain('רוצה שאפתח')
        expect(offer).not.toContain('מעמד')
    })

    it('sends the payment link without promising them', () => {
        const sent = reply('כן', { ...BIRTHDAY, stage: 'offer_sent', turns: [{ role: 'assistant', text: PAY_ASK }] })
        expect(sent).toContain(SALES_LINKS.page)
        expect(sent).toContain('אחרי התשלום מגיע מייל')
        expect(sent).not.toContain('מעמד')
    })

    it('repairs a dodged price without them', () => {
        expect(priceFallbackMessage('birthday')).toContain('690')
        expect(priceFallbackMessage('birthday')).not.toContain('מעמד')
        expect(priceFallbackMessage('bar_mitzvah')).toContain('מעמדים מוכנים')
        expect(priceFallbackMessage()).toContain('מעמדים מוכנים')
    })

    it.each([
        ['the lead is already known as a birthday', { eventType: 'birthday' }, ''],
        ['the message names a birthday', {}, 'אני רוצה ספר ליום הולדת 70'],
    ])('tells the model so when %s', (_, lead, incomingText) => {
        const prompt = buildSystemPrompt(lead, '2026-12-01', { incomingText })
        expect(prompt).toContain('בספר ליום הולדת אין מעמדים')
        expect(prompt).not.toContain('מעמדים מוכנים')
    })

    it('goes by the recorded event, not by a birthday mentioned in passing', () => {
        const barMitzvah = { ...BIRTHDAY, eventType: 'bar_mitzvah' }
        const said = 'כמה זה עולה? זה ביום ההולדת שלו'
        expect(reply(said, barMitzvah)).toContain('מעמדים מוכנים')
        expect(buildSystemPrompt(barMitzvah, '2026-12-01', { incomingText: said })).toContain('מעמדים מוכנים')
        expect(buildSystemPrompt({ eventType: 'other' }, '2026-12-01', { incomingText: 'ספר ליום הולדת' })).toContain('בספר ליום הולדת אין מעמדים')
    })

    it('keeps them for everyone else', () => {
        expect(reply('כמה זה עולה?', { ...BIRTHDAY, eventType: 'bar_mitzvah' })).toContain('מעמדים מוכנים')
        expect(buildSystemPrompt({ eventType: 'wedding' }, '2026-12-01')).toContain('מעמדים מוכנים')
    })
})
