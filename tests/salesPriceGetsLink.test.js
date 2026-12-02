// 3.12.2026: nine leads asked the price since 25.11 and none answered "לשלוח קישור
// לתשלום?", so no link ever went out. The price answer now carries the way to start.
import { describe, expect, it } from 'vitest'
import { buildDeterministicSalesReply, decideSalesTurn } from '@/lib/salesAgent/decisionPolicy'
import { SALES_LINKS } from '@/lib/salesAgent/catalog'

const lead = (over = {}) => ({
    isNew: false, stage: 'engaged', eventType: 'bar_mitzvah',
    turns: [
        { role: 'user', text: 'מעניין אותי ספר ברכות לבר מצווה' },
        { role: 'assistant', text: 'היי, מזל טוב! 🎉 הכי קל לראות: https://app.weddingtales.co.il/demo\nמתי האירוע?' },
    ],
    ...over,
})
const answer = (over, incomingText = 'מה העלות של הספר?') => {
    const known = lead(over)
    const decision = decideSalesTurn({ lead: known, incomingText, todayISO: '2026-12-02' })
    return buildDeterministicSalesReply({ parsed: {}, decision, lead: known, incomingText }) || ''
}
const text = reply => (Array.isArray(reply) ? reply.join('\n') : typeof reply === 'string' ? reply : (reply?.messages || []).join('\n'))

describe('the price answer', () => {
    it('ends with the sales page when the date was already asked', () => {
        const said = text(answer())
        expect(said).toContain('990')
        expect(said).toContain(`מתחילים כאן: ${SALES_LINKS.page}`)
        expect(said).not.toContain('לשלוח קישור לתשלום?')
    })

    it('does not send the page a second time', () => {
        const turns = [
            ...lead().turns,
            { role: 'user', text: 'כמה עולה' },
            { role: 'assistant', text: `990 ₪ כולל משלוח.\nמתחילים כאן: ${SALES_LINKS.page}` },
        ]
        expect(text(answer({ turns }, 'כמה זה עולה שוב'))).not.toContain(SALES_LINKS.page)
    })

    it('does not send a link to a lead who asked to continue later', () => {
        expect(text(answer({ customerDeferred: true }, 'כמה עולה? נדבר בהמשך'))).not.toContain(SALES_LINKS.page)
    })
})
