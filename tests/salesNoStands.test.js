// The owner, 8.12.2026: "אל תגיד שיש מעמדים מוכנים לא רוצה, שמור על זה פשוט". The bot no longer
// says an order comes with stands, and with them went the deposit it asked of a free book: open
// free, pay for the printed book when it is ready. This replaces "stands in every order" (30.11).
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FACTS, PACKAGES } from '@/lib/salesAgent/catalog'
import { TURN_LIMITS, decideSalesTurn, enforceSalesReply } from '@/lib/salesAgent/decisionPolicy'
import { planFollowUp } from '@/lib/salesAgent/followupStrategy'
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

// Everyone since 30.11 was told they come, so some will ask. A person answers that, not the model.
describe('a question about stands goes to a person', () => {
    const turn = (incomingText, lead) => {
        const decision = decideSalesTurn({ lead, incomingText, todayISO: '2026-12-08' })
        return { decision, result: enforceSalesReply({ parsed: { messages: ['כן, מגיעים מעמדים'], stage: 'engaged', handoff: false, image: 'signs_board' }, decision, lead, incomingText }) }
    }

    it.each(['יש מעמדים?', 'מתי מגיעים המעמדים?', 'ואת המעמד?', 'אפשר מעמד לשלט?'])('«%s»', asked => {
        const { decision, result } = turn(asked, running('bar_mitzvah'))
        expect(decision.nextBestAction).toBe('handoff_question')
        expect(result.handoff).toBe(true)
        expect(result.image).toBeNull()
        expect(result.messages.join(' ')).not.toContain('מעמד')
    })

    // The same word is also "the occasion".
    it.each(['זה מעמד מרגש מאוד', 'הספר יהיה גם ממעמד הנחת תפילין?'])('but not «%s»', said => {
        expect(turn(said, running('bar_mitzvah')).decision.nextBestAction).not.toBe('handoff_question')
    })

    it('and a model sentence that denies them never leaves the reply empty', () => {
        const lead = running('bar_mitzvah')
        const decision = decideSalesTurn({ lead, incomingText: 'יש משלוח?' })
        const result = enforceSalesReply({ parsed: { messages: ['אין מעמדים כלולים.'], stage: 'engaged', handoff: false, image: null }, decision, lead, incomingText: 'יש משלוח?' })
        expect(result.messages.join('').trim()).not.toBe('')
    })
})

describe('no deposit is asked of a lead who starts free', () => {
    // The free-text template; the approved name-only one carries none of these words.
    beforeEach(() => { process.env.SALES_FOLLOWUP_TEMPLATE_NAME = 'wt_followup' })
    afterEach(() => { delete process.env.SALES_FOLLOWUP_TEMPLATE_NAME })

    it.each(FREE)('%s: nowhere the model is told to open with one', type => {
        const prompt = buildSystemPrompt({ eventType: type }, '2026-12-08')
        expect(prompt).not.toMatch(/ופותחים במקדמה|קודם המקדמה|תשלום בשני שלבים: מקדמה|משלמים את המקדמה בעמוד/)
    })

    it.each(FREE)('%s: the follow-up before the event', type => {
        const sent = planFollowUp({ eventType: type, eventDate: '2027-02-20' }, { attempt: 4, todayISO: '2026-12-08' })
        expect(sent.id).toBe('pre_event')
        expect(sent.templateText).toContain('בחינם')
        expect(`${sent.templateText} ${sent.objective}`).not.toMatch(/מקדמה/)
    })

    it('a brit keeps the deposit in both', () => {
        expect(buildSystemPrompt({ eventType: 'brit' }, '2026-12-08')).toContain('קודם המקדמה')
        expect(planFollowUp({ eventType: 'brit', eventDate: '2027-02-20' }, { attempt: 4, todayISO: '2026-12-08' }).templateText).toContain('מקדמה')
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
