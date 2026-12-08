// The owner, 8.12.2026: "אל תגיד שיש מעמדים מוכנים לא רוצה, שמור על זה פשוט". The bot no longer
// says an order comes with stands, and with them went the deposit it asked of a free book: open
// free, pay for the printed book when it is ready. This replaces "stands in every order" (30.11).
import { describe, expect, it } from 'vitest'
import { FACTS, PACKAGES } from '@/lib/salesAgent/catalog'
import { TURN_LIMITS, decideSalesTurn, enforceSalesReply } from '@/lib/salesAgent/decisionPolicy'
import { buildSystemPrompt } from '@/lib/salesAgent/prompt'
import { priceFallbackMessage } from '@/lib/salesAgent/selling'

const TYPES = ['bar_mitzvah', 'bat_mitzvah', 'wedding', 'birthday', 'brit', 'other', null]
const FREE = TYPES.filter(type => type !== 'brit')
const TERMS = 'מתחילים בחינם, בלי כרטיס אשראי, ומשלמים רק כשהספר מוכן ואישרתם אותו להדפסה.'
const SILENT = 'לא מזכירים ולא מבטיחים מעמדים'

function reply(incomingText, lead, action = null) {
    const decided = decideSalesTurn({ lead, incomingText, todayISO: '2026-12-08' })
    const decision = action ? { ...decided, nextBestAction: action } : decided
    return enforceSalesReply({ parsed: { messages: ['טיוטה של המודל'], stage: lead.stage || 'engaged', handoff: false, image: null }, decision, lead, incomingText }).messages.join('\n')
}
const fresh = eventType => ({ isNew: true, stage: 'new', eventType, turns: [] })
const running = (eventType, stage = 'engaged') => ({ isNew: false, stage, eventType, turns: [{ role: 'user', text: 'שלום' }, { role: 'assistant', text: 'היי 😊' }] })

describe.each(TYPES)('nothing says there are stands (%s)', type => {
    it.each([
        ['a greeting', () => reply('היי', fresh(type))],
        ['a first price question', () => reply('כמה עולה?', fresh(type))],
        ['how it works', () => reply('היי, איך זה עובד?', fresh(type))],
        ['the price later', () => reply('כמה זה עולה?', running(type))],
        ['the offer', () => reply('כן', running(type), 'present_offer')],
        ['the payment link', () => reply('רוצה להזמין', running(type, 'offer_sent'))],
        ['too expensive', () => reply('זה יקר לי', running(type, 'offer_sent'))],
        ['the repaired price', () => priceFallbackMessage(type)],
    ])('in %s', (_, said) => {
        expect(said()).not.toContain('מעמד')
    })

    it('and the model is told not to bring them up', () => {
        const prompt = buildSystemPrompt({ eventType: type }, '2026-12-08')
        expect(prompt).toContain(SILENT)
        expect(prompt.split(SILENT).join('')).not.toMatch(/מעמדים מוכנים|כולל[^\n]{0,20}מעמדים|עם מעמדים/)
    })
})

// Older chats in the model's history still promise them.
describe('a promise of stands is taken out of what the model says', () => {
    const said = draft => enforceSalesReply({
        parsed: { messages: [draft], stage: 'engaged', handoff: false, image: null },
        decision: decideSalesTurn({ lead: running('bar_mitzvah'), incomingText: 'יש משלוח?' }),
        lead: running('bar_mitzvah'), incomingText: 'יש משלוח?',
    }).messages.join(' ')

    it.each([
        'כל הזמנה כוללת מעמדים מוכנים עם השלט.',
        'אתם מקבלים גם מעמדים עד הבית.',
        'המעמדים מגיעים אליכם.',
    ])('«%s»', claim => {
        const out = said(`כן, המשלוח עד הבית כלול. ${claim}`)
        expect(out).toContain('המשלוח עד הבית כלול')
        expect(out).not.toContain('מעמד')
    })

    it('but saying that someone will check about them stays', () => {
        expect(said('לגבי מעמדים אני בודקת ומעבירה לצוות.')).toContain('מעמדים')
    })
})

describe('the catalog', () => {
    it('lists no stands in the package or the facts', () => {
        expect(PACKAGES[0].includes.join(' ')).not.toContain('מעמד')
        expect(FACTS.filter(fact => fact.includes('מעמד'))).toEqual([expect.stringContaining(SILENT)])
        // The sign by mail is still sent.
        expect(FACTS.join(' ')).toContain('שלט QR להדפסה')
    })
})

describe('simple terms for the free book', () => {
    it.each(FREE)('%s: the price, then free to start and pay when it is ready', type => {
        const said = reply('כמה זה עולה?', running(type))
        expect(said.startsWith(`690 ₪ כולל משלוח עד הבית.\n${TERMS}`)).toBe(true)
        expect(said).not.toMatch(/(?<!\d)90 ₪|600 ₪|מקדמה/)
        expect(said.length).toBeLessThanOrEqual(TURN_LIMITS.maxChars)
    })

    it.each(FREE)('%s: «יקר לי» is not answered with a deposit', type => {
        const said = reply('זה יקר לי', running(type, 'offer_sent'))
        expect(said).toContain('בחינם')
        expect(said).not.toMatch(/(?<!\d)90 ₪|600 ₪|מקדמה/)
    })

    it.each(FREE)('%s: the model is told there is no deposit for a free book', type => {
        const prompt = buildSystemPrompt({ eventType: type }, '2026-12-08')
        expect(prompt).toContain('מי שפתח ספר בחינם לא משלם מקדמה')
        expect(prompt).not.toContain('פותחים במקדמה ולא במחיר המלא')
    })

    it('a brit, with no free book, still pays in two steps', () => {
        expect(reply('כמה זה עולה?', running('brit'))).toMatch(/90 ₪[\s\S]*600 ₪/)
    })
})
