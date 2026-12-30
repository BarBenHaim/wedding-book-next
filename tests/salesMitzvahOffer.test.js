// 12.12.2026, the owner: a new bar or bat mitzvah lead is on a track of its own. 990 ₪ with 12
// table stands included, no free book, and an order goes to the owner. Nobody else changes.
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/firebaseAdmin', () => ({ adminDb: {}, adminStorage: {} }))

import { decideSalesTurn, buildDeterministicSalesReply, enforceSalesReply, firstReplyCard } from '../src/lib/salesAgent/decisionPolicy'
import { MITZVAH_OFFER, offerForNewLead, isMitzvahLead, statesOtherAge, firstMessageKind, WHAT_YOU_GET, HOW_AGAIN, TIMING_LINE, nameReceived } from '../src/lib/salesAgent/mitzvah'
import { nudgeMessage } from '../src/lib/salesAgent/leadNudgeCore'
import { planFollowUp } from '../src/lib/salesAgent/followupStrategy'
import { buildSystemPrompt } from '../src/lib/salesAgent/prompt'
import { shouldOfferSample } from '../src/lib/salesAgent/designSamplesCore'
import { buildExchangePatch } from '../src/lib/salesAgent/leads'


const PREFILL = 'מעניין אותי ספר ברכות לבר מצווה'
const DEMO_LINK = 'https://app.weddingtales.co.il/demo'
// What a lead on this track must never read.
const NOT_THEIRS = /690|weddingtales\.co\.il\/start|מקדמה|במתנה|תוספת\s+300|בתוספת\s+300|300\s*₪|checkout|weddingtales\.co\.il\/?(?![\w./-])/

const newLead = extra => ({ isNew: true, turns: [], offer: MITZVAH_OFFER, ...extra })
const OPENING = [
    'היי, מזל טוב! 🎉',
    'המשפחה והחברים כותבים ברכה מהטלפון, ואתם מקבלים ספר כזה בכריכה קשה.',
    'לדפדף בספר לדוגמה:',
    DEMO_LINK,
    'מתי האירוע?',
].join('\n')
// 23.12.2026: what a new lead reads now. OPENING above stays as the history of leads from before.
const NEW_OPENING = [
    'היי, מזל טוב! 🤍\nכאן בר. בבר מצווה נאמרות הרבה מילים יפות, ובאלבום הברכות שלנו הן נשארות.',
    'מתי תרצו את הספר בידיים?\n• כבר באירוע: אוספים ברכות ותמונות מראש, וכולם מדפדפים בו בחגיגה.\n• אחרי האירוע: מעמדי "ברכו את" על השולחנות, וגם האורחים מוסיפים ברכה בזמן החגיגה.',
    `לדפדף בספר לדוגמה:\n${DEMO_LINK}`,
    'מתי האירוע?',
].join('\n\n')
const talking = extra => ({
    offer: MITZVAH_OFFER, eventType: 'bar_mitzvah', stage: 'engaged',
    turns: [{ role: 'user', text: PREFILL }, { role: 'assistant', text: OPENING }], ...extra,
})
const turn = (incomingText, lead = talking()) => {
    const decision = decideSalesTurn({ lead, incomingText, todayISO: '2026-12-12' })
    const reply = buildDeterministicSalesReply({ decision, lead, incomingText })
    return { decision, reply, text: reply.messages.join('\n\n'), lead }
}

describe('who is on the bar/bat mitzvah track', () => {
    const first = (text, extra) => offerForNewLead({ lead: { isNew: true, turns: [], ...extra }, text })

    it.each([PREFILL, 'ספר ברכות לבת מצווה', 'כמה עולה ספר לבר-מצוה?'])('a first message «%s» is', text => {
        expect(first(text)).toBe(MITZVAH_OFFER)
    })

    it.each(['היי', 'ספר ברכות ליום הולדת', 'ספר לחתונה', 'שבת מצווה', 'אפשר לקבל מידע נוסף?'])('«%s» is not', text => {
        expect(first(text)).toBeNull()
    })

    it('not someone who already wrote to us, whatever they say now', () => {
        expect(offerForNewLead({ lead: { isNew: false, turns: [] }, text: PREFILL })).toBeNull()
        expect(first(PREFILL, { hasPriorConversation: true })).toBeNull()
    })

    it('the mark is kept on the lead', () => {
        const save = parsed => buildExchangePatch({ phone: '972500000000', incomingText: 'x', parsed: { messages: ['y'], stage: 'engaged', ...parsed }, isNew: true }).patch
        expect(save({ offer: MITZVAH_OFFER }).offer).toBe(MITZVAH_OFFER)
        expect(save({})).not.toHaveProperty('offer')
    })

    it('a birthday asked about later is sold as a birthday', () => {
        expect(isMitzvahLead(talking(), 'יש לכם גם ספר ליום הולדת?')).toBe(false)
        expect(isMitzvahLead(talking(), 'כמה עולה?')).toBe(true)
    })
})

describe('the first reply', () => {
    it("is the owner's words, under the picture of a bar mitzvah book, with no price and no free book", () => {
        const { reply, lead } = turn(PREFILL, newLead())
        const card = firstReplyCard({ parsed: reply, lead, incomingText: PREFILL })
        expect(card).toEqual({ key: 'first_card_bar_mitzvah', url: 'https://app.weddingtales.co.il/first-reply/bar_mitzvah_noam.jpg', text: NEW_OPENING })
        expect(card.text).not.toMatch(/₪|990|\/start|בחינם/)
    })

    it('a bat mitzvah gets the bat mitzvah picture', () => {
        const text = 'ספר ברכות לבת מצווה'
        const { reply, lead } = turn(text, newLead())
        expect(firstReplyCard({ parsed: reply, lead, incomingText: text })?.key).toBe('first_card_bat_mitzvah')
    })

    it('a bat mitzvah keeps the picture of a girl\'s book', () => {
        const text = 'ספר ברכות לבת מצווה'
        const { reply, lead } = turn(text, newLead())
        expect(firstReplyCard({ parsed: reply, lead, incomingText: text })?.url).toBe('https://app.weddingtales.co.il/first-reply/bat_mitzvah.jpg')
    })

    // 13.12 the stands were named only when asked about; 23.12 the owner's opening names them as one of
    // the two ways. Still no price for them: they are in the 990.
    it('a price asked first is answered: 990, with the stands named only as a way to collect', () => {
        const { text } = turn('כמה עולה ספר לבר מצווה?', newLead())
        expect(text).toContain('990 ₪')
        expect(text).not.toMatch(/300|תוספת/)
        expect(text).toContain(DEMO_LINK)
        expect(text).not.toMatch(NOT_THEIRS)
    })

    it('offers the sign sample with it when samples are on', () => {
        const { decision, reply, lead } = turn(PREFILL, newLead())
        const sample = { settings: { enabled: true }, mode: 'full_sales', lead, incomingText: PREFILL, reply, decision, openingBundle: true }
        expect(shouldOfferSample(sample)).toBe('bar')
        expect(shouldOfferSample({ ...sample, settings: { enabled: false } })).toBeNull()
        // Everyone else still gets no offer on a first reply.
        expect(shouldOfferSample({ ...sample, lead: { isNew: true, turns: [] } })).toBeNull()
    })
})

// 13.12, the owner: whenever the link is sent, the picture goes with it.
describe('the sample book link and its picture', () => {
    const card = (incomingText, lead) => {
        const { reply } = turn(incomingText, lead)
        return { card: firstReplyCard({ parsed: reply, lead, incomingText }), text: reply.messages.join('\n\n') }
    }
    const had = { mediaRequested: ['first_card_bar_mitzvah'] }

    it('a later reply with the link gets the picture when they never had one', () => {
        const sent = card('יש דוגמה?', talking())
        expect(sent.text).toContain(DEMO_LINK)
        expect(sent.card).toEqual({ key: 'first_card_bar_mitzvah', url: 'https://app.weddingtales.co.il/first-reply/bar_mitzvah_noam.jpg', text: sent.text })
    })

    it('and in her own picture for a bat mitzvah', () => {
        const sent = card('יש דוגמה?', talking({ eventType: 'bat_mitzvah' }))
        expect(sent.card?.url).toBe('https://app.weddingtales.co.il/first-reply/bat_mitzvah.jpg')
    })

    it('a lead who already has the picture gets the link alone', () => {
        const sent = card('יש דוגמה?', talking(had))
        expect(sent.text).toContain(DEMO_LINK)
        expect(sent.card).toBeNull()
    })

    it('the opening sent again keeps its picture, because its words point at it', () => {
        const lead = talking(had)
        const parsed = { messages: [NEW_OPENING], stage: 'engaged' }
        expect(firstReplyCard({ parsed, lead, incomingText: PREFILL })?.text).toBe(NEW_OPENING)
    })

    it('a reply that already carries a picture keeps it, because its words may point at it', () => {
        const parsed = { messages: [`כך נראה מסך האורחים. ספר לדוגמה: ${DEMO_LINK}`], image: 'guest_screen', stage: 'engaged' }
        expect(firstReplyCard({ parsed, lead: talking(), incomingText: 'איך נראה המסך?' })).toBeNull()
    })

    it.each(['present_offer', 'show_workflow'])('«%s» with the link leaves room for the sample picture', nextBestAction => {
        const lead = talking({ turns: [{ role: 'user', text: 'כמה עולה?' }, { role: 'assistant', text: '990 ₪. מתי האירוע?' }] })
        const incomingText = 'זה לבר מצווה'
        const decision = { ...decideSalesTurn({ lead, incomingText, todayISO: '2026-12-13' }), nextBestAction }
        const reply = enforceSalesReply({ parsed: { messages: ['x'], stage: 'engaged' }, decision, lead, incomingText })
        expect(reply.messages.join('\n')).toContain(DEMO_LINK)
        expect(reply.image).toBeNull()
    })

    it('a reply without the link has no picture', () => {
        const sent = card('כמה עולה?', talking())
        expect(sent.text).not.toContain(DEMO_LINK)
        expect(sent.card).toBeNull()
    })
})

describe('later in the chat', () => {
    it('the price is 990 with delivery, and what they get, with no stand count or promise', () => {
        const { text } = turn('כמה עולה?')
        expect(text).toContain('990 ₪')
        expect(text).toContain('אזור אישי')
        expect(text).not.toMatch(/מעמדים|12 מעמד/)
        expect(text).toContain('משלוח')
        expect(text).not.toMatch(NOT_THEIRS)
    })

    it.each(['המעמדים כלולים?', 'תוסיפו מעמדים'])('«%s»: the stands are in, and the chat goes on', incomingText => {
        const { text, reply } = turn(incomingText)
        expect(text).toContain('כלולים')
        expect(reply.handoff).toBe(false)
        expect(text).not.toMatch(NOT_THEIRS)
    })

    it('what the stands cost, after we said they are in, is answered and not handed over', () => {
        const lead = talking()
        lead.turns.push({ role: 'user', text: 'כמה עולה?' }, { role: 'assistant', text: turn('כמה עולה?').text })
        const { text, reply } = turn('כמה עולים המעמדים?', lead)
        expect(text).toContain('990 ₪')
        expect(text).toContain('כלולים')
        expect(reply.handoff).toBe(false)
    })

    it('when the stands arrive is for a person', () => {
        expect(turn('מתי מגיעים המעמדים?').reply.handoff).toBe(true)
    })

    it.each(['אני רוצה להזמין', 'איך משלמים?', 'שלחו לי קישור', 'איך מתחילים?', 'אני רוצה להדפיס את הספר'])('«%s» goes to the owner, with no link and no terms', incomingText => {
        const { text, reply } = turn(incomingText)
        expect(reply.handoff).toBe(true)
        expect(reply.stage).toBe('handoff')
        expect(reply.handoffReason).toContain('990')
        expect(text).not.toMatch(/https?:|₪/)
    })

    it('a model that wants a person does not erase the order handoff', () => {
        const lead = talking()
        const decision = decideSalesTurn({ lead, incomingText: 'אני רוצה להזמין' })
        const reply = enforceSalesReply({ parsed: { messages: ['x'], handoff: true }, decision, lead, incomingText: 'אני רוצה להזמין' })
        expect(reply.handoffReason).toContain('990')
    })

    it('«too expensive» gets what is included, with no deposit and no gift', () => {
        const { text } = turn('זה יקר לי')
        expect(text).toContain('משלוח')
        expect(text).not.toMatch(/מעמד/)
        expect(text).not.toMatch(NOT_THEIRS)
    })

    it('the ad button again gets the information again', () => {
        const { text } = turn(PREFILL)
        expect(text).toContain(DEMO_LINK)
        expect(text).not.toMatch(NOT_THEIRS)
    })

    const EVERYTHING = [
        'היי', 'אשמח לפרטים', 'איך זה עובד?', 'יש דוגמה?', 'כן', 'תודה', 'יקר לי', 'אחשוב על זה', 'יש עוד הרבה זמן', 'כמה ברכות אפשר?',
        'מה הגודל של הספר?', 'באוגוסט', 'תתקשרו אליי', 'לא רלוונטי', 'כמה עולה עם משלוח?', 'בר מצווה', 'כבר פתחתי ספר', 'אני אשלם',
        'כמה תמונות בכל ברכה?', 'אפשר לקבל מידע נוסף?', 'שני ספרים כמה זה?',
    ]
    it.each(EVERYTHING)('«%s» never reads the other track, on any road', incomingText => {
        expect(turn(incomingText).text).not.toMatch(NOT_THEIRS)
    })

    it.each(EVERYTHING)('«%s» is not told how many stands, or that they are included, before they ask', incomingText => {
        expect(turn(incomingText).text).not.toMatch(/מעמדים|12 מעמד/)
    })

    it.each([
        'הספר עולה 690 ₪.',
        'פותחים בחינם כאן: https://app.weddingtales.co.il/start',
        'משלמים מקדמה של 90 ₪ היום.',
        'המעמדים בתוספת 300 ₪.',
    ])('a model draft «%s» is thrown away', draft => {
        const lead = talking()
        const incomingText = 'מה מקבלים?'
        const decision = decideSalesTurn({ lead, incomingText })
        const reply = enforceSalesReply({ parsed: { messages: [draft], stage: 'engaged' }, decision, lead, incomingText })
        expect(reply.messages.join('\n')).not.toMatch(NOT_THEIRS)
    })

    it('a model draft saying the stands are included is kept', () => {
        const lead = talking()
        const incomingText = 'ספרו לי עוד'
        const decision = decideSalesTurn({ lead, incomingText })
        const draft = 'ספר בכריכה קשה, ואיתו 12 מעמדים שולחניים שכלולים במחיר.'
        expect(enforceSalesReply({ parsed: { messages: [draft] }, decision, lead, incomingText }).messages[0]).toBe(draft)
    })
})

describe('what else writes to a lead on this track', () => {
    it('the reminder carries the 30.12 offer and does not hand out the free book', () => {
        expect(nudgeMessage(talking()).text).toContain('https://weddingtales.co.il/album/#price')
        expect(nudgeMessage(talking()).text).not.toMatch(/990|792|\/start|במתנה|מעמד/)
        expect(nudgeMessage(talking()).variant).not.toBe('free_book')
    })

    it.each([1, 2, 3, 4])('follow-up %i names no price, no gift and no free book', attempt => {
        const plan = planFollowUp(talking({ eventDate: '2027-02-01' }), { attempt, todayISO: '2026-12-12' })
        expect(plan.templateText).not.toMatch(/₪|שח|בחינם|מקדמה|במתנה|690|990/)
    })

    it('the model is told this offer and no other', () => {
        const system = buildSystemPrompt(talking(), '2026-12-12', { incomingText: 'כמה עולה?', turnDecision: decideSalesTurn({ lead: talking(), incomingText: 'כמה עולה?' }) })
        expect(system).toContain('990')
        expect(system).toContain('12 מעמדים שולחניים')
        expect(system).toContain('הפתיחה כבר מציגה אותם כאחת משתי הדרכים')
        expect(system).not.toMatch(/690|weddingtales\.co\.il\/start|מקדמה של|checkout|עמוד המכירה: /)
    })
})

// The guard looks at what is about to be sent, whatever wrote it.
describe('nothing from the other track gets out', () => {
    const send = (messages, incomingText, decision, lead = talking()) =>
        enforceSalesReply({ parsed: { messages, stage: 'engaged' }, decision: decision || decideSalesTurn({ lead, incomingText }), lead, incomingText })

    it.each(['יש מקדמה?', 'אפשר בתשלומים?', 'אפשר החזר?', 'איפה משלמים?', 'מה תנאי התשלום?', 'אפשר חשבונית?'])('«%s» goes to the team: no terms were set', text => {
        const { decision, reply } = turn(text)
        expect(decision.nextBestAction).toBe('handoff_question')
        expect(send(reply.messages, text, decision).handoff).toBe(true)
    })

    it.each([
        'אשלח לכם קישור לתשלום', 'אפשר להזמין כאן: https://weddingtales.co.il/', 'ממשיכים בדף ההזמנה', 'פותחים בחינם: https://app.weddingtales.co.il/start', 'הספר עולה 690 ₪',
    ])('a model draft «%s» is not sent', draft => {
        const out = send([draft], 'ספרו לי עוד').messages.join('\n')
        expect(out).not.toContain(draft)
        expect(out).not.toMatch(NOT_THEIRS)
    })

    it.each(['free_print', 'confirm_checkout', 'send_payment_link', 'present_offer'])('a standard %s reply that slips through is replaced and handed over', action => {
        const decision = { ...decideSalesTurn({ lead: talking(), incomingText: 'אוקיי' }), nextBestAction: action, modelEligible: false }
        const out = send(['בשמחה, קודם פותחים את הספר בחינם: https://app.weddingtales.co.il/start'], 'אוקיי', decision)
        expect(out.messages.join('\n')).not.toMatch(NOT_THEIRS)
    })

    it('the live settings\' own instructions and the opening experiment do not reach this lead', () => {
        const lead = talking({ variant: 'price_upfront', turns: [] })
        const system = buildSystemPrompt(lead, '2026-12-12', { incomingText: 'שלום', businessInstructions: 'הובילי לקישור התשלום המתאים', activeOpeningIds: ['price_upfront'] })
        expect(system).not.toContain('איך לפתוח את השיחה הזאת')
        expect(system).not.toContain('קישור תשלום כשהוא מוכן')
        expect(system).not.toContain('לדחוף קישור תשלום')
        expect(system).toContain('לא חלות על הלקוח הזה')
    })
})

describe('what the model is told about the sign sample', () => {
    it('makes it from the name alone', async () => {
        const { mitzvahPromptBlock } = await import('@/lib/salesAgent/mitzvah')

        expect(mitzvahPromptBlock()).toContain('בלי תמונה')
        expect(mitzvahPromptBlock()).toContain('celebrant_name')
        expect(mitzvahPromptBlock()).not.toContain('אחרי שמגיעה תמונה')
    })
})

// 13.12: a lead celebrating only at the synagogue was told to stand the sign by the kiddush.
describe('an event at the synagogue', () => {
    it('is told to write ahead from home, never to scan there on shabbat', () => {
        const prompt = buildSystemPrompt(newLead(), '2026-12-13')
        expect(prompt).toContain('בית כנסת')
        expect(prompt).toContain('בשבת לא סורקים')
    })
})

// 13.12: the owner: the bot has to know how to handle a moment like the synagogue one.
describe('when a lead tells us something about their event', () => {
    it.each([['a mitzvah lead', newLead()], ['a birthday lead', { isNew: true, turns: [], eventType: 'birthday' }]])('%s: the bot is told to answer the doubt and invent nothing', (_name, lead) => {
        const prompt = buildSystemPrompt(lead, '2026-12-13')
        expect(prompt).toContain('זה בכלל מתאים לנו')
        expect(prompt).toContain('לא ממציאים דברים על האורחים')
        expect(prompt).toContain('שולחים את הקישור בקבוצת הוואטסאפ')
    })

    it('an "ok" is not an opening for another argument', () => {
        expect(buildSystemPrompt(newLead(), '2026-12-13')).toContain('בלי לחזור על ההסבר ובלי טיעון נוסף')
    })
})

describe('how it works and what it costs, asked in one message', () => {
    const lead = () => newLead({ isNew: false, eventType: 'bar_mitzvah', turns: [{ role: 'user', text: PREFILL }, { role: 'assistant', text: OPENING }] })
    const reply = text => {
        const decision = decideSalesTurn({ lead: lead(), incomingText: text, todayISO: '2026-12-13' })
        return buildDeterministicSalesReply({ decision, lead: lead(), incomingText: text }).messages.join('\n')
    }

    it('gets both, not only the price', () => {
        const out = reply('איך זה עובד ומה העלות לספר כזה?')
        expect(out).toContain('קישור אחד לשיתוף')
        expect(out).toContain('990 ₪')
    })

    it('a price question alone gets the price, and once what they get', () => {
        const out = reply('כמה זה עולה?')
        expect(out).toContain('990 ₪')
        expect(out).toContain('אזור אישי')
    })
})

// 13.12, a trial of these moments: a worry about the guests got "that is something you decide together".
describe('a worry about the guests is not a "let me think"', () => {
    const lead = () => newLead({ isNew: false, eventType: 'bar_mitzvah', stage: 'engaged', turns: [{ role: 'user', text: PREFILL }, { role: 'assistant', text: OPENING }] })
    const DRAFT = 'זה קל: נכנסים לקישור, כותבים ברכה ומצרפים תמונה, בלי אפליקציה.'
    const sent = text => {
        const decision = decideSalesTurn({ lead: lead(), incomingText: text, todayISO: '2026-12-13' })
        return enforceSalesReply({ parsed: { malformed: false, messages: [DRAFT], handoff: false, stage: 'engaged' }, decision, lead: lead(), incomingText: text }).messages.join('\n')
    }

    it.each([
        'לא בטוח שאנשים יכתבו',
        'אני מתלבטת אם האורחים יסתדרו עם זה',
        'חלק מהמשפחה גרים רחוק ולא יגיעו',
        'סבתא שלו לא תגיע, היא רחוק',
    ])('«%s» keeps the answer written for it', text => {
        expect(sent(text)).toBe(DRAFT)
    })

    it.each(['אחשוב על זה', 'אני לא בטוח', 'יקר לי, לא בטוח שאנשים יכתבו', 'יש עוד הרבה זמן, זה רחוק'])('«%s» keeps its own rule', text => {
        expect(sent(text)).not.toBe(DRAFT)
    })
})

// The same worry on the free track, before any sample link: it used to get the sample link line.
describe('a birthday lead with a worry about the guests', () => {
    const lead = () => ({ eventType: 'birthday', stage: 'engaged', turns: [{ role: 'user', text: 'שלום', at: 1 }, { role: 'assistant', text: 'היי, אפשר לשאול כאן כל דבר.', at: Date.now() - 1000 }] })

    it.each(['לא בטוח שאנשים יכתבו', 'חלק מהמשפחה גרים רחוק ולא יגיעו'])('«%s» keeps the answer written for it', text => {
        const decision = decideSalesTurn({ lead: lead(), incomingText: text, todayISO: '2026-12-13' })
        expect(decision.nextBestAction).toBe('answer_then_qualify')
        expect(enforceSalesReply({ parsed: { malformed: false, messages: ['זה קל, בלי אפליקציה.'], handoff: false, stage: 'engaged' }, decision, lead: lead(), incomingText: text }).messages).toEqual(['זה קל, בלי אפליקציה.'])
    })
})

// 14.12: hard moments that got a fixed line that did not fit.
describe('a mitzvah lead in a hard moment', () => {
    const opening = 'היי, מזל טוב! לדפדף בספר לדוגמה: https://app.weddingtales.co.il/demo'
    const lead = () => ({ offer: 'mitzvah_990', eventType: 'bar_mitzvah', stage: 'engaged', turns: [{ role: 'user', text: 'שלום', at: 1 }, { role: 'assistant', text: opening, at: Date.now() - 1000 }] })
    const reply = text => {
        const decision = decideSalesTurn({ lead: lead(), incomingText: text, todayISO: '2026-12-14' })
        return { action: decision.nextBestAction, ...enforceSalesReply({ parsed: { malformed: false, messages: ['תשובת המודל.'], handoff: false, stage: 'engaged' }, decision, lead: lead(), incomingText: text }) }
    }

    it.each(['ב-700 שקל אני סוגר', 'אעביר לך 200', 'סגרנו על 850 ש"ח, תשלחו קישור'])('does not sound like a yes to another price: %s', text => {
        const out = reply(text)
        expect(out.messages).toEqual(['על המחיר אני מעבירה לצוות, וחוזרים אליכם כאן.'])
        expect(out.handoff).toBe(true)
    })

    it('still takes an order that names our own price', () => {
        expect(reply('אשלם 990 ₪, שלחו קישור לתשלום').messages).toEqual(['בשמחה 🙂 אני מעבירה לצוות, וחוזרים אליכם כאן להשלים את ההזמנה.'])
    })

    it('hands a question about instalments to the team instead of closing an order', () => {
        const out = reply('אפשר לשלם בתשלומים?')
        expect(out.action).toBe('handoff_question')
        expect(out.handoff).toBe(true)
    })

    // The prompt already says how to answer this, so the answer is the model's own.
    it.each(['אתם בן אדם או בוט?', 'זה בוט?', 'אני מדברת עם בוט?', 'רגע, אתה בן אדם?'])('does not take the question for a request to be called: %s', text => {
        const out = reply(text)
        expect(out.action).not.toBe('offer_call')
        expect(out.messages).toEqual(['תשובת המודל.'])
    })

    it('still passes a request for a person to the owner', () => {
        expect(reply('אפשר לדבר עם בן אדם?').action).toBe('offer_call')
    })

    it.each(['סבתא לא תסתדר עם הטלפון, אפשר לכתוב ביד?', 'אירוע דצי, בלי סמארפונים. יש ספר לכתוב ביד?'])('does not give up on the event over: %s', text => {
        const out = reply(text)
        expect(out.messages.join(' ')).toContain('בן משפחה')
        expect(out.stage).not.toBe('closed')
        expect(out.messages.join(' ')).not.toContain('בהצלחה באירוע')
    })

    it.each(['זה בוט? אפשר לדבר עם נציג?', 'אתה בוט? תתקשרו אליי'])('a request for a person wins over the question: %s', text => {
        expect(reply(text).action).toBe('offer_call')
    })

    it('an order that also asks about instalments is still an order', () => {
        const out = reply('אני רוצה להזמין, אפשר בתשלומים?')
        expect(out.action).toBe('mitzvah_order')
        expect(out.handoffReason).toContain('990')
    })

    it('says the same about itself and about writing by hand off the mitzvah track', () => {
        const free = text => {
            const birthday = { eventType: 'birthday', stage: 'engaged', turns: lead().turns }
            const decision = decideSalesTurn({ lead: birthday, incomingText: text, todayISO: '2026-12-14' })
            return enforceSalesReply({ parsed: { malformed: false, messages: ['תשובת המודל.'], handoff: false, stage: 'engaged' }, decision, lead: birthday, incomingText: text }).messages[0]
        }
        expect(free('אתה בן אדם?')).toBe('תשובת המודל.')
        expect(free('סבא לא מסתדר עם טלפון, אפשר לכתוב ביד?')).toContain('בן משפחה')
    })

    // The masculine form ends in a final nun, so only «מעוניינת» used to count as a no.
    it.each(['אני לא מעוניין', 'תפסיקו לשלוח לי', 'אל תשלחו לי יותר'])('takes a no as a no: %s', text => {
        expect(reply(text).action).toBe('close_lost')
    })

    it('still lets go of someone who wants only a book to write in', () => {
        expect(reply('אני מעדיפה שייכתבו בכתב יד, צריכה רק ספר ריק').action).toBe('close_lost')
    })
})

// 14.12, the owner: nothing is added to a printed book; before that the personal area shows and edits everything.
describe('the after-print question has an answer', () => {
    const said = 'אחרי שהספר הודפס אי אפשר להוסיף לו ברכות'
    it.each([
        ['a mitzvah lead', { offer: 'mitzvah_990', eventType: 'bar_mitzvah', stage: 'engaged', turns: [] }],
        ['a birthday lead', { eventType: 'birthday', stage: 'engaged', turns: [] }],
        ['a wedding lead', { eventType: 'wedding', stage: 'engaged', turns: [] }],
    ])('the prompt of %s carries it', (_name, lead) => {
        const prompt = buildSystemPrompt(lead, '2026-12-14', {})
        expect(prompt).toContain(said)
        expect(prompt).toContain('באזור האישי')
    })
})


// 14.12: a lead from the bar mitzvah ad gave a kindergarten age, and the chat went on as a bar mitzvah.
describe('an age that is not a mitzvah age', () => {
    it.each([
        'נדב, חוגג 4', 'נדב חוגג4', 'חוגגת 5', 'בן 3', 'הוא בן 6 🎉', 'הבן שלי בן 3', 'גיל 3', 'חוגג שלוש', 'עושים לו חלאקה', 'חאלקה', 'סבא חוגג 80',
    ])('is read in «%s»', text => {
        expect(statesOtherAge(text)).toBe(true)
    })

    it.each([
        'חוגג 13', 'בת 12', 'נדב בן 13', 'חוגג 3/1', 'חוגג ב-3 בינואר', 'חוגגים 2 בני מצווה', 'יש לי גם בן 5', 'אני בת 40',
        'היא בת 3 חודשים', 'ב 11/1', '3', 'סבתא בגיל 90, היא תסתדר?', 'אח שלו בגיל 3.', 'נדב', 'בת שבע',
    ])('is not read in «%s»', text => {
        expect(statesOtherAge(text)).toBe(false)
    })

    it('does not put a new lead with such a child on the mitzvah track by the ad alone', () => {
        expect(firstMessageKind('נדב, חוגג 4', 'ספר ברכות לבר מצווה')).toBe(null)
    })
})

// 15.12.2026, the owner: leads ask again, or call, because the replies never say what they get.
describe('what they get, said in the answers', () => {
    // The reply to a name as leads got it until 23.12: it already said the link and the personal area.
    const OLD_NAME_REPLY = 'איזה כיף 🙂\n\nאפשרות 1: מקבלים קישור לשיתוף, ואליו כולם מעלים ברכות ותמונות לספר.'
    const twoWays = () => talking({ turns: [{ role: 'user', text: PREFILL }, { role: 'assistant', text: OPENING }, { role: 'user', text: 'איתמר' }, { role: 'assistant', text: OLD_NAME_REPLY }] })

    it.each(['איך זה עובד?', 'מה מקבלים?', 'ואיך האורחים כותבים?'])('«%s» gets the four lines, no price', incomingText => {
        const { decision, text } = turn(incomingText)
        expect(decision.nextBestAction).toBe('explain_how')
        expect(text).toBe(WHAT_YOU_GET) // the date was already asked in the opening: not asked twice
        expect(text).not.toMatch(/₪|\d{3}/)
        expect(text).not.toMatch(NOT_THEIRS)
    })

    it('asked again after the two ways were written, it gets the steps, not the same words', () => {
        const { text } = turn('איך זה עובד?', twoWays())
        expect(text).toBe(HOW_AGAIN)
    })

    it.each(['לא הבנתי', 'לא ברור לי כל כך'])('«%s» gets the four lines, or the steps if it was said', incomingText => {
        expect(turn(incomingText).text).toContain('קישור אחד לשיתוף')
        expect(turn(incomingText, twoWays()).text).toBe(HOW_AGAIN)
    })

    it.each(['הם עושים את זה לפני האירוע?', 'כמה זמן מראש צריך להודיע?', 'אז זה מיועד לאחר האירוע?', 'כמה זמן לפני התאריך הרצוי עלי להודיע?'])('«%s» is answered on timing, with no price', incomingText => {
        const { decision, text } = turn(incomingText)
        expect(decision.nextBestAction).toBe('explain_how')
        expect(text).toBe(TIMING_LINE)
        expect(text).not.toMatch(/₪|690|990/)
    })

    it('a date that is a statement is not taken for a timing question', () => {
        expect(turn('האירוע לפני פסח').decision.nextBestAction).not.toBe('explain_how')
    })

    it('the price, asked after the two ways, is the price alone and the door', () => {
        const { text } = turn('כמה זה עולה?', twoWays())
        expect(text).toContain('990 ₪')
        expect(text).not.toContain('מקבלים כך')
    })

    it('the price, asked first, comes with what they get once', () => {
        const { text } = turn('כמה זה עולה?')
        expect(text.startsWith('990 ₪ כולל הכול')).toBe(true)
        expect(text).toContain(WHAT_YOU_GET)
    })

    it('another track keeps the answer it had', () => {
        const lead = { isNew: false, stage: 'engaged', eventType: 'birthday', turns: [{ role: 'user', text: 'שלום' }, { role: 'assistant', text: 'היי' }] }
        const decision = decideSalesTurn({ lead, incomingText: 'איך זה עובד?', todayISO: '2026-12-15' })
        expect(decision.nextBestAction).toBe('answer')
        expect(decideSalesTurn({ lead, incomingText: 'הם עושים את זה לפני האירוע?', todayISO: '2026-12-15' }).nextBestAction).not.toBe('explain_how')
    })
})
