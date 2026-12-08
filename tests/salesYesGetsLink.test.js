// Found 30.11.2026: a lead who wrote "אני רוצה להזמין" or "איך משלמים" was
// asked "שולח את הקישור?", and a "כן" to that got no link at all.
// 3.12.2026 (owner): value first, but the door is always open. One book is sold, so
// someone who asks to order, how to start, or for the link gets the link at once.
import { describe, expect, it } from 'vitest'
import { SALES_LINKS } from '@/lib/salesAgent/catalog'
import { decideSalesTurn, enforceSalesReply } from '@/lib/salesAgent/decisionPolicy'
import { nudgeTexts } from '@/lib/salesAgent/leadNudgeCore'

const quoted = '990 ₪ כולל משלוח עד הבית.\nהיום משלמים 190 ₪, ואת 800 ₪ הנוספים רק כשהספר מוכן ואישרתם אותו להדפסה.\nלשלוח קישור לתשלום?'

function chat(turns = [{ role: 'user', text: 'מה העלות?' }, { role: 'assistant', text: quoted }]) {
    // 8.12.2026: a free book is paid inside it (salesFreePrint.test.js); the deposit road is a brit's.
    const lead = { isNew: false, stage: 'offer_sent', eventType: 'brit', turns }
    return text => {
        const decision = decideSalesTurn({ lead: { ...lead }, incomingText: text, todayISO: '2026-11-30' })
        const result = enforceSalesReply({ parsed: { messages: ['טיוטה של המודל'], stage: lead.stage, handoff: false, image: null }, decision, lead: { ...lead }, incomingText: text })
        lead.turns = [...lead.turns, { role: 'user', text }, { role: 'assistant', text: result.messages.join('\n\n') }]
        lead.stage = result.stage
        return { decision, text: result.messages.join('\n\n'), stage: result.stage }
    }
}
const fresh = () => chat([{ role: 'user', text: 'היי' }, { role: 'assistant', text: 'היי, לאיזה אירוע זה?' }])
const hasLink = reply => reply.text.includes(SALES_LINKS.page)

describe('a lead who wants to pay ends up with the link', () => {
    it.each(['אני רוצה להזמין', 'איך משלמים?', 'איך מזמינים?', 'איך מתחילים?', 'מה עכשיו?', 'שלח לי קישור', 'תשלח את הלינק'])('"%s" gets the link at once, with no question first', wish => {
        for (const say of [fresh(), chat()]) {
            const reply = say(wish)
            expect(reply.decision.nextBestAction).toBe('send_payment_link')
            expect(hasLink(reply)).toBe(true)
            expect(reply.text).not.toContain('לשלוח קישור לתשלום?')
            expect(reply.stage).toBe('ready_to_pay')
        }
    })
    it.each(['כן תשלח', 'כן תשלחו', 'תשלחו לי', 'כן אשמח', 'אשמח לקישור'])('after the price and "%s"', answer => {
        const reply = chat()(answer)
        expect(reply.decision.nextBestAction).toBe('send_payment_link')
        expect(hasLink(reply)).toBe(true)
    })
    it('after agreeing to open a book, being told there is one, and a yes', () => {
        const say = chat([{ role: 'assistant', text: 'רוצה שאפתח לכם את הספר? שולח קישור.' }])
        expect(hasLink(say('כן'))).toBe(false)
        expect(hasLink(say('כן'))).toBe(true)
    })
    it('after asking for digital only, being told it is included, and a yes', () => {
        const say = chat()
        const first = say('אני רוצה להזמין ספר דיגיטלי')
        expect(hasLink(first)).toBe(false)
        const yes = say('כן')
        expect(hasLink(yes)).toBe(true)
        expect(yes.text).not.toContain('6258')
    })
    it('after the follow-up, "איך משלמים"', () => {
        const say = chat([{ role: 'user', text: 'מה העלות?' }, { role: 'assistant', text: quoted }, { role: 'assistant', text: nudgeTexts().priced }])
        expect(hasLink(say('איך משלמים?'))).toBe(true)
    })
    it('but not on a yes that answers something else', () => {
        const say = chat([{ role: 'assistant', text: 'בסדר, נחזור לזה קרוב יותר לאירוע.' }])
        for (const answer of ['כן', 'כן תשלח', 'כן אשמח']) expect(hasLink(say(answer))).toBe(false)
    })
})
