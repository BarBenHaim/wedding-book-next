// The owner, 8.12.2026: "אל תגיד שיש מעמדים מוכנים לא רוצה, שמור על זה פשוט". The bot no longer
// says an order comes with stands, and with them went the deposit it asked of a free book: open
// free, pay for the printed book when it is ready. This replaces "stands in every order" (30.11).
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FACTS, PACKAGES } from '@/lib/salesAgent/catalog'
import { TURN_LIMITS, decideSalesTurn, enforceSalesReply } from '@/lib/salesAgent/decisionPolicy'
import { planFollowUp } from '@/lib/salesAgent/followupStrategy'
import { buildSystemPrompt } from '@/lib/salesAgent/prompt'
import { priceFallbackMessage } from '@/lib/salesAgent/selling'
// 22.12.2026: the free book is switched off in production (catalog.startsFree). This file covers it switched on.
process.env.WT_FREE_BOOK = 'on'

const TYPES = ['bar_mitzvah', 'bat_mitzvah', 'wedding', 'birthday', 'brit', 'other', null]
const FREE = TYPES.filter(type => type !== 'brit')
const TERMS = 'מתחילים בחינם, בלי כרטיס אשראי, ומשלמים רק כשהספר מוכן ואישרתם אותו להדפסה.'
const SILENT = 'לא מציעים אותם מיוזמה'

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

    it('and the model is told they are a paid add-on it does not bring up', () => {
        const prompt = buildSystemPrompt({ eventType: type }, '2026-12-08')
        expect(prompt).toContain(SILENT)
        expect(prompt).toContain('תוספת בתשלום של ₪300')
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

// The owner, later on 8.12.2026: "המעמדים זה 12 מעמדים שולחניים בתוספת 300 שח". A paid add-on:
// never offered unasked and never said to be included. A person takes the order for them.
const ADD_ON = '12 מעמדים שולחניים'
const turn = (incomingText, lead, draft = 'כן, מגיעים מעמדים') => {
    const decision = decideSalesTurn({ lead, incomingText, todayISO: '2026-12-08' })
    return { decision, result: enforceSalesReply({ parsed: { messages: [draft], stage: 'engaged', handoff: false, image: 'signs_board' }, decision, lead, incomingText }) }
}

describe('a question about stands is answered with the add-on', () => {
    it.each([
        'יש מעמדים?', 'אילו מעמדים?', 'עדיין לא הבנתי באילו מעמדים מדובר', 'כמה עולים המעמדים?',
        'אפשר מעמד לשלט?', 'אפשר להוסיף מעמדים?', 'המעמדים כלולים?',
    ])('«%s»', asked => {
        const { decision, result } = turn(asked, running('bar_mitzvah'))
        expect(decision.nextBestAction).toBe('answer_stands')
        const said = result.messages.join('\n')
        expect(said).toContain(ADD_ON)
        expect(said).toContain('תוספת 300 ₪')
        expect(said).toContain('690 ₪')
        expect(said).not.toMatch(/990|מוכנים|כלולים/)
        expect(result.handoff).toBe(false)
        expect(result.image).toBeNull()
        expect(said.length).toBeLessThanOrEqual(TURN_LIMITS.maxChars)
    })

    it('even when the model asked for a person', () => {
        const lead = running('wedding')
        const decision = decideSalesTurn({ lead, incomingText: 'יש מעמדים?' })
        const result = enforceSalesReply({ parsed: { messages: ['אני בודקת'], stage: 'handoff', handoff: true, image: null }, decision, lead, incomingText: 'יש מעמדים?' })
        expect(result.handoff).toBe(false)
        expect(result.messages.join(' ')).toContain(ADD_ON)
    })

    it('a lead whose first message asks about them also gets the free link', () => {
        const said = turn('יש מעמדים?', fresh(null)).result.messages.join('\n')
        expect(said).toContain(ADD_ON)
        expect(said).toContain('https://app.weddingtales.co.il/start')
    })
})

describe('what the add-on answer cannot settle goes to a person', () => {
    const told = lead => ({ ...lead, turns: [...lead.turns, { role: 'assistant', text: '690 ₪ כולל מעמדים מוכנים לאירוע ומשלוח עד הבית.' }] })
    const offered = lead => ({ ...lead, turns: [...lead.turns, { role: 'assistant', text: turn('יש מעמדים?', running('bar_mitzvah')).result.messages[0] }] })

    it.each(['מתי מגיעים המעמדים?', 'איך נראים המעמדים?', 'ואת המעמד?'])('«%s»', asked => {
        const { decision, result } = turn(asked, running('bar_mitzvah'))
        expect(decision.nextBestAction).toBe('handoff_question')
        expect(result.handoff).toBe(true)
        expect(result.image).toBeNull()
    })

    // They were promised the stands inside the price: the owner decides, not the bot.
    it('a lead who was told they are included', () => {
        expect(turn('יש מעמדים?', told(running('bar_mitzvah'))).decision.nextBestAction).toBe('handoff_question')
    })

    // Someone who wants them is told so plainly, not that a "question" is being checked.
    it.each([
        ['כן', offered], ['כן, בבקשה', offered], ['תוסיפו אותם', offered],
        ['אנחנו רוצים גם מעמדים', lead => lead], ['תוסיפו לי מעמדים', lead => lead],
    ])('«%s» is passed on to add them', (said, chat) => {
        const { decision, result } = turn(said, chat(running('bar_mitzvah')))
        expect(decision.nextBestAction).toBe('handoff_stands')
        expect(result.handoff).toBe(true)
        expect(result.handoffReason).toContain('300')
        expect(result.messages).toEqual(['מעולה, אני מעבירה לצוות כדי לצרף את 12 המעמדים השולחניים.'])
        expect(result.image).toBeNull()
    })

    // An "ok" is not an order: it would pause the chat and ask the owner to charge 300.
    it.each(['סבבה', 'סבבה תודה', 'בטח', 'תודה', 'כן הבנתי', 'כן תודה', 'אשמח לדוגמה', 'רוצה לראות דוגמה'])('«%s» after the add-on is not an order', said => {
        expect(turn(said, offered(running('bar_mitzvah'))).decision.nextBestAction).not.toBe('handoff_stands')
    })

    // The first reply also carries the free link, so a bare "yes" there is about the book.
    it('a «כן» after a first reply with the free link is not an order', () => {
        const first = turn('יש מעמדים?', fresh(null)).result
        const lead = { isNew: false, stage: 'engaged', turns: [{ role: 'user', text: 'יש מעמדים?' }, { role: 'assistant', text: first.messages[0] }] }
        expect(turn('כן', lead).decision.nextBestAction).not.toBe('handoff_stands')
    })

    // A birthday is written from home through a link, so the bot does not sell it table stands.
    it('a birthday lead who asks', () => {
        expect(turn('יש מעמדים?', running('birthday')).decision.nextBestAction).toBe('handoff_question')
    })

    // The same word is also "the occasion", and "we do not need them" asks nothing.
    it.each(['זה מעמד מרגש מאוד', 'הספר יהיה גם ממעמד הנחת תפילין?', 'לא צריך מעמדים'])('but not «%s»', said => {
        expect(turn(said, running('bar_mitzvah')).decision.nextBestAction).not.toMatch(/handoff_question|handoff_stands|answer_stands/)
    })
})

describe('the total with the add-on', () => {
    const after = () => {
        const first = turn('יש מעמדים?', running('bar_mitzvah')).result
        return { ...running('bar_mitzvah'), turns: [...running('bar_mitzvah').turns, { role: 'assistant', text: first.messages[0] }] }
    }
    it.each(['כמה יוצא סה״כ?', 'כמה זה עולה ביחד?', 'אז 990 ביחד?'])('«%s»', asked => {
        const { result } = turn(asked, after(), '690 ₪')
        expect(result.messages.join('\n')).toBe('ביחד 990 ₪: 690 ₪ לספר ו-300 ₪ ל-12 מעמדים שולחניים.\nכדי להוסיף אותם, כתבו לי.')
        expect(result.handoff).toBe(false)
    })

    it('«כמה עולה הכל ביחד עם המעמדים?» with nothing said before', () => {
        expect(turn('כמה עולה הכל ביחד עם המעמדים?', running('wedding')).result.messages[0]).toContain('ביחד 990 ₪')
    })
})

describe('what the model may say about them', () => {
    const said = draft => turn('יש משלוח?', running('bar_mitzvah'), draft).result.messages.join(' ')

    it('may give the add-on and its price', () => {
        expect(said('אפשר לקבל גם 12 מעמדים בתוספת 300 ₪.')).toContain('300')
    })

    it('never leaves the reply empty when its only sentence is dropped', () => {
        expect(said('אין מעמדים כלולים.').trim()).not.toBe('')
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
