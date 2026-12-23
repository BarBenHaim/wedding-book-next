// טלי, the digital assistant of Wedding Tales (the owner, 24.12.2026): the sales flow for
// incoming lead messages. Every answer is fixed words, never a model's, and what she does not
// recognise goes to the team. Pure: the reply route sends and saves. Off unless
// TALI_FLOW_ENABLED is 'true'.
import { PRINT_PRICE } from '../onboarding'
import { DEMO } from './catalog'
import { NOT_A_NAME } from './designSamplesCore'
import { eventTypeOf } from './eventType'
import { firstMessageKind } from './mitzvahTrack'
import { TIMING_LINE } from './mitzvah'

export const taliOn = () => process.env.TALI_FLOW_ENABLED === 'true'

// The shop's own product at 690, the whole price, no deposit. The order is tied back to the lead
// by the billing phone (api/createWedding), so the link carries nothing about them.
export const TALI_PAY_LINK = 'https://weddingtales.co.il/checkout/?add-to-cart=6271'
// Not confirmed by the owner at 690 (stands were a paid add-on on it): nothing promises them.
export const TALI_STANDS_INCLUDED = false

const INTRO = 'כאן טלי, העוזרת הדיגיטלית של Wedding Tales'
const CONGRATS = 'היי, מזל טוב! 🤍'
const OWNER = 'בר מהצוות'
const SAMPLE = `לדפדף בספר לדוגמה:\n${DEMO.link}`
const AFTER_PAY = name => `אחרי התשלום הקישור לספר${name ? ` של ${name}` : ''} נשלח אליכם למייל.`
const PAY = `להזמנה ותשלום מאובטח:\n${TALI_PAY_LINK}`

const WAYS_LINE = TALI_STANDS_INCLUDED
    ? 'אפשר לקבל אותו כבר באירוע, או אחריו, עם מעמדי "ברכו את" על השולחנות.'
    : 'אפשר לקבל אותו כבר באירוע, או אחריו, עם הברכות שנכתבו גם בחגיגה.'
const OPENINGS = {
    bar: [CONGRATS, `${INTRO}. כל הברכות והתמונות מהבר מצווה נכנסות לספר מודפס בכריכה קשה, שנשאר אצלכם לתמיד.\n${WAYS_LINE}`, SAMPLE, 'איך קוראים לבן?'],
    bat: [CONGRATS, `${INTRO}. כל הברכות והתמונות מהבת מצווה נכנסות לספר מודפס בכריכה קשה, שנשאר אצלכם לתמיד.\n${WAYS_LINE}`, SAMPLE, 'איך קוראים לבת?'],
    general: [CONGRATS, `${INTRO}. האורחים סורקים QR באירוע, כותבים ברכה ומעלים תמונה, ואתם מקבלים הכל בספר מודפס בכריכה קשה.`, SAMPLE, 'איזה אירוע אתם חוגגים, ומתי?'],
}

const OFFER_PRICE = 'רוצים שאשלח לכם את המחיר ומה כלול?'
const howItWorks = name => [
    'ככה זה עובד:',
    `1. אתם מקבלים קישור ו-QR אישי לספר${name ? ` של ${name}` : ''}.`,
    '2. האורחים סורקים, כותבים ברכה ומעלים תמונה. בלי אפליקציה, תוך דקה.',
    '3. אנחנו מעצבים את הכל לספר בכריכה קשה ושולחים אליכם הביתה.',
].join('\n')
const HOW_AGAIN = 'פשוט מאוד. כל אורח סורק את ה-QR או פותח את הקישור שאתם שולחים, כותב ברכה ומעלה תמונה מהטלפון. בלי אפליקציה ובלי הרשמה.\nאפשר להתחיל לאסוף ברכות כבר עכשיו, לפני האירוע.'

const priceMessage = name => [
    `הכל כלול ב-${PRINT_PRICE} ₪:\n${[
        `• ספר ברכות מודפס בכריכה קשה, מעוצב ${name ? `עם השם של ${name}` : 'במיוחד לאירוע שלכם'}`,
        TALI_STANDS_INCLUDED ? '• 12 מעמדי "ברכו את" עם QR לשולחנות' : null,
        '• הקישור לאורחים, עיצוב ומשלוח עד הבית',
    ].filter(Boolean).join('\n')}`,
    PAY,
    AFTER_PAY(name),
].join('\n\n')

const BOT_ANSWER = `כן, אני טלי, העוזרת הדיגיטלית של Wedding Tales 🤍 אני יכולה לענות כאן, ואם תעדיפו לדבר עם ${OWNER}, אעביר את השיחה.`
const GOODBYE = 'תודה שעניתם, ומזל טוב על האירוע! 🤍'

// ── What the lead wrote ─────────────────────────────────────────────
const IS_BOT = /(?<![א-ת])(?:בוט|רובוט)(?![א-ת])|(?:בן\s*אדם|אדם\s+אמיתי|מישהו\s+אמיתי|אנושי|מענה\s+אוטומטי)/
const PAID = /(?<![א-ת])(?:ש?שילמתי|ש?שילמנו|ביצעתי\s+(?:את\s+ה)?תשלום|העברתי\s+(?:את\s+ה)?תשלום)|הזמנ(?:תי|ו)\s+(?:כבר\s+)?(?:מכם|אצלכם)/
const REFUSAL = /(?<![א-ת])לא\s+(?:מעוניי?נ(?:ת|ים|ות)?|רלוונטי|תודה|עכשיו)(?![א-ת])|כבר\s+(?:הזמנ(?:ו|תי)|סגר(?:נו|תי)|מצאנו|יש\s+לנו|עשינו|קנינו)(?:\s*(?:$|[,.!])|\s+(?:ספר|אלבום|משהו|מישהו|במקום\s+אחר|ממקום\s+אחר|אצל\s+מישהו))|(?<![א-ת])(?:נוותר|ויתרנו|תסירו|הסירו|להסיר|הסר)(?![א-ת])|הזמנ(?:תי|ו)\s+במקום\s+אחר/
// These say no only when they are about all the message says.
const SHORT_REFUSAL = /(?<![א-ת])לא\s+(?:מתאים|צריך|צריכים|צריכה|רוצה|רוצים)(?![א-ת])/
const PAY_MEANS = /בתשלומים|(?<![א-ת])ב?ביט(?![א-ת])|פייבוקס|העברה\s+בנקאית|מזומן|חשבונית|קבלה/
// Extra copies and pages are not in the one price.
const EXTRAS = /עותק|ספר(?:ים)?\s+נוס[ףפ]|עוד\s+ספר|כמה\s+ספרים|שני\s+ספרים|להוסיף\s+עמודים/
const WHAT_IN = /מה\s+(?:זה\s+)?(?:כולל|כלול|מקבלים)/
const CALL = /תתקשר|להתקשר|תתקשרו|שיחה\s+טלפונית|(?:אפשר|לקבוע|נוכל)\s+שיחה|(?<![א-ת])(?:בטלפון|טלפונית)(?![א-ת])|לדבר\s+עם\s+(?:מישהו|נציג|אדם|בר)/
const LATER_PAY = /(?:לשלם|תשלום|אשלם|נשלם)\s+(?:בהמשך|אחר\s*כך|מאוחר|בשבוע|בחודש)/
const DISCOUNT = /הנח(?:ה|ות)|מבצע|קופון|להוזיל|לרדת\s+במחיר/
const EXPENSIVE = /(?<![א-ת])(?:יקר|יקרה|יקרים)(?![א-ת])|הרבה\s+כסף|אין\s+(?:לנו\s+)?תקציב|מעל\s+התקציב/
const THINKING = /(?<![א-ת])(?:אחשוב|נחשוב|חושבים|לחשוב|נתייעץ|אתייעץ|נדבר\s+על\s+זה|אחזור|נחזור|אעדכן|נעדכן)(?![א-ת])/
const STANDS = /מעמד/
const ORDER = /איך\s+(?:מזמינים|משלמים|מתקדמים|עושים\s+את\s+זה|סוגרים)|(?:רוצ(?:ה|ים)|אשמח|נשמח)\s+להזמין|(?<![א-ת])(?:נזמין|להזמין|לשלם|בואו\s+נתקדם|נתקדם)(?![א-ת])|קישור\s+(?:ל|ה)?(?:תשלום|הזמנה)/
const PRICE = /מחיר|כמה\s+(?:זה\s+)?(?:עולה|יעלה|יוצא|כסף)|(?<![א-ת])עלות|כמה\s+זה(?![א-ת])/
const HOW_MANY = /כמה\s+(?:ברכות|אורחים|עמודים)/
const HOW = /איך\s+(?:זה\s+)?(?:עובד|עובדת|מתבצע)|מה\s+(?:זה|כולל|כלול|מקבלים)|תסביר|לא\s+הבנתי|(?<![א-ת])(?:פרטים|מידע)(?![א-ת])/
const AT_EVENT = /(?:ספר|יגיע|מגיע|להגיע|לקבל).*(?:באירוע|בחגיגה|לפני)|(?:באירוע|בחגיגה|לפני\s+האירוע).*(?:ספר|יגיע|מגיע)|כמה\s+זמן|מתי\s+(?:זה\s+)?(?:מגיע|יגיע)/
const DATED = /\d{1,2}[./]\d{1,2}|(?<![א-ת])ב?(?:ינואר|פברואר|מרץ|אפריל|מאי|יוני|יולי|אוגוסט|ספטמבר|אוקטובר|נובמבר|דצמבר|תשרי|חשוון|כסלו|טבת|שבט|אדר|ניסן|אייר|סיוון|תמוז|אלול)(?![א-ת])|בעוד\s|שבוע|חודש|שנה\s+הבאה/

const bare = text => String(text || '').replace(/[^א-תa-zA-Z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim()
const YES = /^(?:כן|כן בבקשה|כן אשמח|כן תודה|בטח|אשמח|נשמח|אוקיי?|סבבה|יאללה|בשמחה|תשלחי|שלחי|תשלחו)$/
const THANKS = /^(?:תודה(?: רבה)?|אוקיי?|בסדר|מעולה|סבבה|אחלה|יופי)?$/

const NAME = /^(?:[א-ת][א-ת׳״'-]*|[A-Za-z][A-Za-z'-]*)(?: (?:[א-ת][א-ת׳״'-]*|[A-Za-z][A-Za-z'-]*)){0,2}$/
const NOT_A_NAME_HERE = new Set('איזה כיף שאלה רוצה רוצים אפשר הכל זה משהו עובד אירוע מצוה חתונה יום הולדת ברית כמה עוד'.split(' '))
export function childNameIn(text) {
    if (/\?/.test(String(text || ''))) return null
    const name = String(text || '').split(/[,.!\n]/)[0].trim().replace(/ {2,}/g, ' ')
        .replace(/^(?:קוראים (?:לו|לה|לבן|לבת|לילד|לילדה)|שמו|שמה|השם (?:שלו |שלה )?(?:הוא )?|זה)\s*/, '')
        .replace(/\s*[\p{Extended_Pictographic}️]+$/u, '').trim()
    if (!name || name.length > 20 || !NAME.test(name)) return null
    return name.split(' ').some(word => NOT_A_NAME.has(word) || NOT_A_NAME_HERE.has(word)) ? null : name
}

const kindOfLead = lead => lead?.eventType === 'bar_mitzvah' ? 'bar' : lead?.eventType === 'bat_mitzvah' ? 'bat' : null

// The answer to one message: { message, stage, handoffReason?, tali, opening?, ... }.
export function taliTurn({ lead = {}, text = '', adHeadline = '' }) {
    const isNew = lead.isNew === true && lead.hasPriorConversation !== true
    const words = bare(text)
    const turns = Array.isArray(lead.turns) ? lead.turns : []
    const said = turns.filter(turn => turn?.role === 'assistant').map(turn => String(turn.text || ''))
    const state = lead.tali || {}
    const asked = lead.tali ? state.asked : /איך קוראים/.test(said.at(-1) || '') ? 'name' : null
    const priced = state.priced === true || said.some(line => /₪|add-to-cart=/.test(line))
    let name = state.name || lead.celebrantName || null
    const kind = isNew ? firstMessageKind(text, adHeadline) : kindOfLead(lead)
    const eventType = kind === 'bar' || kind === 'bat' ? `${kind}_mitzvah` : eventTypeOf(text) || null

    // One answer. `intro` marks the first time she speaks to someone who was already talking.
    const reply = (message, { stage = 'engaged', next = null, handoffReason = null, saidPrice = false, intro = true, opening = null } = {}) => ({
        message: intro && !isNew && !lead.tali && stage !== 'closed_lost' && !message.includes(INTRO)
            ? `${INTRO} 🤍\n\n${message}` : message,
        stage: handoffReason ? 'handoff' : stage,
        handoff: !!handoffReason,
        handoffReason,
        opening,
        eventType,
        celebrantName: name,
        tali: { seen: true, asked: next, priced: priced || saidPrice, name },
    })
    const team = (message, reason) => reply(message, { handoffReason: `טלי: ${reason}` })
    const price = () => reply(
        isNew ? `${CONGRATS}\n${INTRO}.\n\n${priceMessage(name)}` : priceMessage(name),
        { stage: 'ready_to_pay', saidPrice: true },
    )
    const close = () => reply(['מעולה! 🎉', PAY, AFTER_PAY(name)].join('\n\n'), { stage: 'ready_to_pay', saidPrice: true })

    if (IS_BOT.test(text)) return reply(BOT_ANSWER, { next: asked, intro: false })
    if (PAID.test(text)) {
        return team(`תודה שכתבתם! אני מעבירה את זה עכשיו ל${OWNER}, ונחזור אליכם עם הסטטוס של הספר.`, 'כתבו ששילמו, לבדוק')
    }
    // Before anything about money: «כבר הזמנו, היה זול יותר» is a goodbye, not a price question.
    if (REFUSAL.test(text) || (SHORT_REFUSAL.test(text) && words.split(' ').length <= 3)) return reply(GOODBYE, { stage: 'closed_lost' })
    if (CALL.test(text)) {
        return team(`בשמחה. אני מעבירה את השיחה ל${OWNER}, ונחזור אליכם בהקדם. מתי נוח לכם, בבוקר או אחר הצהריים?`, 'מבקשים שיחה')
    }
    if (LATER_PAY.test(text)) return reply(`בטח. הקישור לתשלום פתוח:\n${TALI_PAY_LINK}`, { stage: 'ready_to_pay', saidPrice: true })
    if (DISCOUNT.test(text)) return team('אבדוק את זה עם הצוות ונחזור אליכם כאן.', 'שואלים על הנחה')
    if (PAY_MEANS.test(text)) return team('אבדוק את זה עם הצוות ונחזור אליכם כאן.', 'שואלים על אמצעי תשלום או חשבונית')
    if (EXTRAS.test(text)) return team(`אני בודקת את זה עם ${OWNER}, ונחזור אליכם כאן.`, 'שואלים על עותקים או תוספות')
    if (ORDER.test(text)) return isNew ? price() : close()
    if (STANDS.test(text) && !TALI_STANDS_INCLUDED) {
        return team(`לגבי מעמדים לשולחנות אני בודקת עם ${OWNER}, ונחזור אליכם כאן.`, 'שואלים על מעמדים ב-690')
    }
    if (EXPENSIVE.test(text)) {
        return reply([
            'מבינה לגמרי 🤍',
            `ב-${PRINT_PRICE} ₪ מקבלים ספר מודפס בכריכה קשה, ${TALI_STANDS_INCLUDED ? '12 מעמדים לשולחנות, ' : ''}עיצוב ומשלוח. ומה שנשאר ממנו הוא מה שכל האורחים כתבו ${name ? `ל${name}` : 'לכם'}, במקום אחד.`,
            'מה מתאים לכם?',
        ].join('\n'), { stage: 'objection', saidPrice: true })
    }
    if (PRICE.test(text) || (priced && WHAT_IN.test(text))) return price()

    if (isNew) {
        const which = kind === 'bar' || kind === 'bat' ? kind : 'general'
        return reply(OPENINGS[which].join('\n\n'), {
            next: which === 'general' ? 'event' : 'name',
            opening: which === 'general' ? null : which,
        })
    }

    if (THINKING.test(text)) return reply(`בטח, קחו את הזמן 🤍\nשולחת לכם את הדמו לדפדוף בינתיים:\n${DEMO.link}\nאם תרצו לשאול משהו, אני כאן.`)
    if (HOW_MANY.test(text)) return reply('אין מינימום. הספר מתעצב לפי מה שהאורחים כותבים, עם התמונות שהם מצרפים ותמונות שתעלו מהאירוע.')
    if (AT_EVENT.test(text)) return reply(`${TIMING_LINE}${lead.eventDate ? '' : '\nמתי האירוע?'}`, { next: 'date' })
    if (HOW.test(text)) return reply(priced ? HOW_AGAIN : `${HOW_AGAIN}\n${OFFER_PRICE}`, { next: priced ? null : 'price_offer' })

    if (YES.test(words)) {
        if (priced) return close()
        if (asked === 'price_offer') return price()
    }
    if (asked === 'name') {
        const given = childNameIn(text)
        if (given) {
            name = given
            return reply([`איזה שם יפה, ${given} 🤍`, howItWorks(given), OFFER_PRICE].join('\n\n'), { next: 'price_offer' })
        }
    }
    if (asked === 'event') {
        const which = firstMessageKind(text)
        if (which === 'bar' || which === 'bat') return reply(`מזל טוב! 🤍 איך קוראים ${which === 'bar' ? 'לבן' : 'לבת'}?`, { next: 'name' })
        if (eventTypeOf(text) || DATED.test(text)) return reply([`איזה כיף 🤍`, howItWorks(name), OFFER_PRICE].join('\n\n'), { next: 'price_offer' })
    }
    if (DATED.test(text) && !/\?/.test(text)) {
        return priced ? reply('רשמתי 🙂 אם תרצו לשאול משהו, אני כאן.')
            : reply(`רשמתי 🙂 ${OFFER_PRICE}`, { next: 'price_offer' })
    }
    if (THANKS.test(words)) return reply('בשמחה 🤍 אם תרצו לשאול משהו, אני כאן.', { next: asked })
    if (/^(?:היי|הי|שלום|בוקר טוב|ערב טוב)$/.test(words)) return reply('היי 🤍 אני כאן. איך אפשר לעזור?', { next: asked })

    return team(`אני מעבירה את זה ל${OWNER}, ונחזור אליכם כאן.`, 'שאלה שאין לה תשובה מוכנה')
}
