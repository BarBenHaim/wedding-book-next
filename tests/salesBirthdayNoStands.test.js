// 1.12.2026, the owner: the birthday book is written from home through a link. Since
// 8.12.2026 the bot says nothing about stands to anyone (salesNoStands.test.js).
import { describe, expect, it } from 'vitest'
import { SALES_LINKS } from '@/lib/salesAgent/catalog'
import { TURN_LIMITS, decideSalesTurn, enforceSalesReply } from '@/lib/salesAgent/decisionPolicy'
import { buildSystemPrompt } from '@/lib/salesAgent/prompt'
import { priceFallbackMessage } from '@/lib/salesAgent/selling'
// 22.12.2026: the free book is switched off in production (catalog.startsFree). This file covers it switched on.
process.env.WT_FREE_BOOK = 'on'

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

    it('gives the other events the same free start, with no deposit', () => {
        const quote = reply('כמה זה עולה?', { ...BIRTHDAY, eventType: 'bar_mitzvah' })
        expect(quote).toContain('מתחילים בחינם')
        expect(quote).not.toMatch(/600/)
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
        expect(offer).not.toMatch(/₪|690/)
        expect(offer).toContain('רוצה שאפתח')
        expect(offer).not.toContain('מעמד')
    })

    it('shows the way to pay without promising them', () => {
        const sent = reply('כן', { ...BIRTHDAY, stage: 'offer_sent', turns: [{ role: 'assistant', text: PAY_ASK }] })
        expect(sent).toContain('https://app.weddingtales.co.il/start')
        expect(sent).toContain('690 ₪')
        expect(sent).not.toContain(SALES_LINKS.page)
        expect(sent).not.toContain('מעמד')
    })

    it('repairs a dodged price without them', () => {
        expect(priceFallbackMessage('birthday')).toContain('690')
        expect(priceFallbackMessage('birthday')).not.toContain('מעמד')
    })
})
