// The public demo a WhatsApp lead is sent to (30.11.2026): one page with a
// sample book to flip and the new blessing page to try.
import { describe, expect, it } from 'vitest'
import { visibleBookEntries, SAMPLE_ENTRY_PREFIX } from '@/lib/demoBook'
import { DEMO, MEDIA } from '@/lib/salesAgent/catalog'
import { buildDeterministicSalesReply, decideSalesTurn, enforceSalesReply, TURN_LIMITS } from '@/lib/salesAgent/decisionPolicy'
import { buildOpeningPlan } from '@/lib/salesAgent/openingPlan'
import nextConfig from '../next.config.mjs'
// 22.12.2026: the free book is switched off in production (catalog.startsFree). This file covers it switched on.
process.env.WT_FREE_BOOK = 'on'

const entries = [{ id: `${SAMPLE_ENTRY_PREFIX}1` }, { id: `${SAMPLE_ENTRY_PREFIX}2` }, { id: 'lead-a' }, { id: 'lead-b' }]

describe('the sample book', () => {
    it('shows a visitor the sample blessings and only their own tries', () => {
        expect(visibleBookEntries({ isDemo: true }, entries, ['lead-b']).map(e => e.id))
            .toEqual([`${SAMPLE_ENTRY_PREFIX}1`, `${SAMPLE_ENTRY_PREFIX}2`, 'lead-b'])
        expect(visibleBookEntries({ isDemo: true }, entries).map(e => e.id))
            .toEqual([`${SAMPLE_ENTRY_PREFIX}1`, `${SAMPLE_ENTRY_PREFIX}2`])
    })
    it('never hides a blessing from a real book', () => {
        expect(visibleBookEntries({}, entries)).toBe(entries)
        expect(visibleBookEntries({ isDemo: 'true' }, entries)).toBe(entries)
        expect(visibleBookEntries(null, entries)).toBe(entries)
    })
})

describe('the links the bot sends', () => {
    it('points leads at the demo page, which leads to the new blessing page', () => {
        expect(DEMO.link).toBe('https://app.weddingtales.co.il/demo')
        expect(DEMO.blessingPage).toMatch(/\/wedding\/4ETlgyKb9k20lohkrNo1\/photo\?dv=book$/)
        expect(DEMO.sampleBook).toMatch(/\/wedding\/4ETlgyKb9k20lohkrNo1\/book\/[0-9a-f-]{36}$/)
        expect(JSON.stringify(DEMO)).not.toContain('0oeixSvNuY9uKEmZ0GVg')
    })
    it('shows the new blessing page in the picture of the guest screen', () => {
        expect(MEDIA.upload_screen.url).toMatch(/\/imgs\/portfolio\/shared\/upload-screen-book\.jpg$/)
    })
})

describe('the first answer to the ad button', () => {
    const answer = lead => {
        const incomingText = 'מעניין אותי ספר ברכות לבר מצווה'
        const decision = decideSalesTurn({ incomingText, lead })
        expect(decision.nextBestAction).toBe(lead.isNew ? 'first_touch' : 'show_workflow')
        return buildDeterministicSalesReply({ decision, lead, incomingText }).messages
    }
    // 8.12.2026: the first answer is the free book to open now; the example follows in the chat.
    it('greets a new lead with the free book to open now, and says it can be printed in hard cover', () => {
        const [message, ...rest] = answer({ isNew: true })
        expect(rest).toEqual([])
        expect(message).toMatch(/^היי/)
        expect(message).toContain('בחינם')
        expect(message).toContain('https://app.weddingtales.co.il/start')
        expect(message).toContain('כריכה קשה')
        expect(message).not.toContain('?')
        expect(message.length).toBeLessThanOrEqual(TURN_LIMITS.maxChars)
    })
    it('does not greet again in a running chat', () => {
        const [message] = answer({ isNew: false, stage: 'engaged', turns: [] })
        expect(message).not.toMatch(/^היי/)
        expect(message).toContain(DEMO.link)
    })
})

describe('the demo address', () => {
    it('is served by the app, not sent on to the sales site like the old marketing pages', async () => {
        const sources = (await nextConfig.redirects()).map(r => r.source)
        expect(sources).not.toContain('/demo')
        expect(sources).toContain('/lp')
    })
})

// The campaign's own questions of 30.11. Whether the model remembers the link
// must not decide whether a lead who asks to see the book gets it.
describe('a lead who asks to see the book', () => {
    const reply = (incomingText, lead, model = 'אין לי סרטון לשלוח כאן.') => {
        const decision = decideSalesTurn({ incomingText, lead })
        return enforceSalesReply({ parsed: { messages: [model] }, decision, lead, incomingText }).messages.join(' ')
    }
    const running = { isNew: false, stage: 'offer_sent', eventType: 'bar_mitzvah', turns: [] }
    const links = text => text.split(DEMO.link).length - 1

    it.each([
        'יש סרטון של הספר מבפנים?',
        'אפשר לראות דוגמה של הספר?',
        'אשמח לקבל פרטים על מחיר? גודל ודוגמא',
    ])('gets the demo link once: %s', incomingText => {
        expect(links(reply(incomingText, running))).toBe(1)
    })
    it('does not get it twice when the model already sent it', () => {
        expect(links(reply('יש סרטון?', running, `אפשר לדפדף כאן: ${DEMO.link}`))).toBe(1)
    })
    it('has it once in a first reply, which the opening does not repeat', () => {
        const lead = { isNew: true }
        const incomingText = 'אשמח לקבל פרטים על מחיר? גודל ודוגמא'
        expect(links(reply(incomingText, lead))).toBe(1)
        expect(buildOpeningPlan({ lead, decision: decideSalesTurn({ incomingText, lead }) }).closingText).toBe('')
    })
    it.each([
        'כמה זה עולה?',
        'מה קורה שאין תמונה עם הילד? כותבים רק ברכה?',
        'אפשר דוגמה של שלט עם הבן שלי?',
        'ראיתי את הדוגמה, החלטנו לוותר תודה',
    ])('adds nothing otherwise: %s', incomingText => {
        expect(links(reply(incomingText, running, 'כן, אפשר.'))).toBe(0)
    })
})
