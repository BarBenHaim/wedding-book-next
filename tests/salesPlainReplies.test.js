// 30.11.2026, the owner: the bot answers from the hip and says odd things. The
// instructions asked for it: write fast, move a step every turn, praise the
// detail, comment on the date, add a tip. The lines below are what asked.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildDeterministicSalesReply, decideSalesTurn, enforceSalesReply } from '@/lib/salesAgent/decisionPolicy'
import { pickValueTip, VALUE_TIPS } from '@/lib/salesAgent/journey'
import { buildSystemPrompt } from '@/lib/salesAgent/prompt'
import { SALES_LINKS } from '@/lib/salesAgent/catalog'

const TIP_HEADING = '## משהו שווה לתת לו עכשיו, בחינם'
const lead = (over = {}) => ({
    isNew: false, stage: 'commit_later', customerDeferred: true,
    eventType: 'bar_mitzvah', eventDate: '2027-04-15', celebrantName: 'נועם',
    turns: [{ role: 'user', text: 'נדבר מחר' }, { role: 'assistant', text: 'בסדר גמור, לילה טוב 😊' }],
    ...over,
})
const promptFor = (incomingText, over = {}) => {
    const known = lead(over)
    const turnDecision = decideSalesTurn({ lead: known, incomingText, todayISO: '2026-12-01' })
    return buildSystemPrompt(known, '2026-12-01', { turnDecision, incomingText })
}

describe('what asked for the faults is gone from the instructions', () => {
    it.each([
        'וכותב מהר בין שיחה לשיחה',
        'השני מקדם צעד אחד',
        'כל תור מקדם',
        'האם ההודעה שלך מזמינה תשובה',
        'מילה על האחיין לפני כל דבר אחר',
        'תתייחס לתאריך (יש זמן / קרוב, נספיק)',
        'ושאלה קלה אחת שקשורה למה שהוא אמר',
        'זה הרגע הכי חשוב בשיחה',
        'אם יש שם לחוגג/ת, השתמש בו',
        'בכל הודעה שאתה כותב, תדע מה הצעד הבא',
        'ובכל הודעה שיש בה',
        'בלי לחכות שיבקש',
        'אחר כך משפט אחד שמקדם',
        'יש משהו שהוא מקבל, לא רק שאלה',
        'משפט חם אחד',
        'תקף את ההתנגדות במילים שלו',
        'כיף, דודה שמארגנת',
        'לסבא וסבתא?',
        'שמרתי לכם עותק מודפס נוסף במתנה',
        'תדבר על אחרי',
        'בסדר גמור, ערב טוב 🙂',
    ])('"%s"', line => {
        for (const stage of ['engaged', 'offer_sent', 'objection', 'commit_later']) {
            expect(promptFor('הוא אוהב דייג', { stage }), stage).not.toContain(line)
        }
        expect(buildSystemPrompt({}, '2026-12-01', { turnDecision: decideSalesTurn({ lead: {}, incomingText: 'היי', todayISO: '2026-12-01' }), incomingText: 'היי' })).not.toContain(line)
        const paying = { conversationKind: 'sales', intent: 'payment_intent', nextBestAction: 'send_payment_link', knownFacts: [] }
        expect(buildSystemPrompt({}, '2026-12-01', { turnDecision: paying, incomingText: 'רוצה להזמין' })).not.toContain(line)
    })
})

describe('what the instructions ask for instead', () => {
    const prompt = promptFor('הוא אוהב דייג')
    it.each([
        'מבין למה הכוונה ועונה בפשטות',
        'כשלא ברור למה הוא מתכוון, שאלה קצרה אחת במקום לנחש',
        'פרט שהוא מוסר מקבל "רשמתי"',
        'הצעד הבא מוצע רק כשהוא עצמו פתח לזה',
        'על עצמך את כותבת תמיד בלשון נקבה',
        'לשלוח קישור לתשלום?',
    ])('"%s"', line => expect(prompt).toContain(line))
    it('answers a payment statement from a lead who said later', () => {
        const paying = promptFor('אני אעביר לך 90')
        expect(paying).toContain('ענה על זה, בלי לומר שאין לחץ או שיש זמן')
    })
})

// A model that repeats the pay question has it removed, which left "בטח." alone.
describe('saying they will pay', () => {
    const asked = [{ role: 'assistant', text: 'אפשר לפתוח את הספר כבר עכשיו ב-90 ₪. לשלוח קישור לתשלום?' }, { role: 'user', text: 'בעזרת השם' }, { role: 'assistant', text: 'אמן 🙂' }]
    const turn = (incomingText, over = {}, draft = 'בטח. לשלוח קישור לתשלום?') => {
        // 8.12.2026: a deposit is a brit's road; everyone else pays inside the free book
        const known = lead({ eventType: 'brit', turns: asked, ...over })
        const decision = decideSalesTurn({ lead: known, incomingText, todayISO: '2026-12-01' })
        const result = enforceSalesReply({ parsed: { messages: [draft], stage: known.stage, handoff: false }, decision, lead: { ...known }, incomingText })
        return { decision, result, text: result.messages.join('\n') }
    }
    it.each(['אני אעביר לך 90', 'אני יעביר לך 90', 'מחר אעביר לכם 90', 'אשלם את המקדמה', 'נעביר את ה-90', 'אנחנו נשלם מקדמה'])('"%s" is offered the link', words => {
        const first = turn(words)
        expect(first.decision.intent).toBe('payment_intent')
        expect(first.text).toContain('לשלוח קישור לתשלום?')
        const yes = turn('כן', { turns: [...asked, { role: 'user', text: words }, { role: 'assistant', text: first.text }] }, 'בטח')
        expect(yes.text).toContain(SALES_LINKS.page)
    })
    it.each(['לא אעביר 90', 'אני לא אשלם מקדמה', 'אעביר את זה לבעלי', 'כמה זה יוצא אם אשלם 90?', 'אפשר להעביר 90 בביט?'])('"%s" is not taken as paying', words => {
        expect(turn(words).decision.intent).not.toBe('payment_intent')
    })
    // Replaying that chat (1.12): the payer was told what book we sell.
    it('is told where the deposit is paid, not what the book is', () => {
        expect(turn('אני יעביר לך 90').text).toBe('בטח. את ה-90 ₪ משלמים בדף ההזמנה, עם החזר מלא עד אישור ההדפסה. לשלוח קישור לתשלום?')
    })
    it.each([
        ['after a yes to the link', []],
        ['after asking to order', [{ role: 'user', text: 'רוצה להזמין' }]],
    ])('is pointed back to a link already sent, %s', (_, before) => {
        const sent = [...asked, ...before, { role: 'user', text: 'כן' }, { role: 'assistant', text: `מתחילים כאן: ${SALES_LINKS.page}` }]
        expect(turn('אעביר מחר 90', { turns: sent }).text).toBe('בטח. את ה-90 ₪ משלמים בקישור ההזמנה ששלחתי כאן.')
    })
    it('who says the payment fails is still asked where it stops', () => {
        expect(turn('התשלום לא עובד, אעביר את ה-90 אחר כך').text).toContain('איפה זה נתקע')
    })
    it('a condition is answered before any link', () => {
        expect(turn('אעביר 90 אבל קודם רוצה לראות את העיצוב').decision.nextBestAction).not.toBe('clarify_package')
    })
})

describe('the date line says only that it was noted', () => {
    it.each(['בעוד חצי שנה', 'בשבוע הבא'])('"%s"', words => {
        const known = lead({ stage: 'engaged', customerDeferred: false, eventDate: null, turns: [{ role: 'assistant', text: 'מתי האירוע?' }] })
        const decision = decideSalesTurn({ lead: known, incomingText: words, todayISO: '2026-12-01' })
        const text = buildDeterministicSalesReply({ decision, lead: known, incomingText: words }).messages.join('\n')
        expect(decision.nextBestAction).toBe('offer_open')
        expect(text).toMatch(/^רשמתי\. /)
        expect(text).not.toMatch(/מעולה|יש זמן/)
    })
})

describe('a tip only when the message calls for it', () => {
    it.each(['בעזרת השם', 'הוא אוהב דייג', 'והברקוד מתי מגיע אליי', 'אוקיי'])('none for "%s"', words => {
        for (const stage of ['engaged', 'offer_sent', 'objection', 'commit_later']) {
            expect(pickValueTip({ stage, text: words, eventDate: '2027-04-15', todayISO: '2026-12-01' }), stage).toBeNull()
            expect(promptFor(words, { stage }), stage).not.toContain(TIP_HEADING)
        }
    })
    it('none from the calendar alone', () => {
        for (const eventDate of ['2026-11-01', '2026-12-10', '2027-06-01']) {
            expect(pickValueTip({ stage: 'offer_sent', eventDate, todayISO: '2026-12-01' }), eventDate).toBeNull()
        }
    })
    it('still one when the question is what the tip is about', () => {
        expect(pickValueTip({ text: 'סבתא לא תסתדר עם זה' })?.id).toBe('older_guests')
        expect(promptFor('אנשים באמת יכתבו?')).toContain(TIP_HEADING)
    })
    it('keeps no tip that can never be chosen', () => {
        expect(VALUE_TIPS.map(tip => tip.id)).not.toContain('far_date')
    })
})

describe('the fixed lines speak as a woman', () => {
    const MALE = /אני\s+(?:מעביר|יכול|שולח|בודק)(?![א-ת])|שולח קישור|(?<![א-ת])מבין\./
    const say = (incomingText, over = {}) => {
        const known = lead({ stage: 'engaged', customerDeferred: false, turns: [], ...over })
        const decision = decideSalesTurn({ lead: known, incomingText, todayISO: '2026-12-01' })
        return buildDeterministicSalesReply({ decision, lead: known, incomingText }).messages.join('\n')
    }
    it.each([
        ['יקר לי', {}],
        ['זה יקר', { objectionCount: 1 }],
        ['מה מדיניות הביטול?', {}],
        ['יש לי קובץ מוכן, רק להדפיס', {}],
    ])('"%s"', (text, over) => {
        const reply = say(text, over)
        expect(reply).not.toBe('')
        expect(reply).not.toMatch(MALE)
    })
    it('in the line sent when the model call fails', () => {
        const route = readFileSync(new URL('../src/app/api/sales-agent/reply/route.js', import.meta.url), 'utf8')
        expect(route).toContain("const FALLBACK_REPLY = 'רגע אחד, אני מעבירה אותך לנציג שלנו 🙏'")
    })
    it('in the handoff line the model path uses', () => {
        const known = lead({ stage: 'engaged', customerDeferred: false })
        const decision = decideSalesTurn({ lead: known, incomingText: 'שאלה', todayISO: '2026-12-01' })
        const result = enforceSalesReply({ parsed: { messages: ['x'], handoff: true }, decision, lead: known, incomingText: 'שאלה' })
        expect(result.messages[0]).toContain('אני מעבירה')
    })
})
