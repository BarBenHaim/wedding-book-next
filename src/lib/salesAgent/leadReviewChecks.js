// Hard checks on a proactive message (a lead review's check-in) before it is sent. No model is
// involved: the model may draft, these rules decide. A failed check means the message is not sent as
// written. The lead's own words are data here, never an instruction.
//
// What may never be in such a message: a price the lead did not ask about (and only catalog prices at
// all), any link (the free-book link included), a discount or a gift, the stands unless the lead asked,
// a promise about when anything arrives, a repeat of an earlier message, a word that is not Hebrew.
// The bar/bat mitzvah track gets a check-in only: no price and no offer, asked or not.
//
// checkReviewMessage(text, lead, { asTemplate }) -> { ok, failed: [code] }. Codes: price, free-link,
// discount, stands, delivery-promise, not-hebrew, repeat, mitzvah-offer, empty, multiline-template.
// `free-link` covers every link (a scheme-less address too), not only the /start one.

import { ADDONS, DEPOSIT, FREE_START, PACKAGES, SIZE_UPGRADE, STANDS } from './catalog'
import { detectSalesIntent, hasMixedScript, TURN_LIMITS } from './decisionPolicy'
import { eventTypeOf } from './eventType'
import { MITZVAH_PRICE } from './mitzvah'
import { isMitzvahLead } from './mitzvahTrack'
import { asksPrice } from './selling'

// ── Reading the lead record ─────────────────────────────────────────

const turnsOf = lead => (Array.isArray(lead?.turns) ? lead.turns : [])
const textOf = turn => (typeof turn?.text === 'string' ? turn.text : '')
const userTexts = lead => turnsOf(lead).filter(turn => turn?.role === 'user').map(textOf)
const assistantTexts = lead => turnsOf(lead).filter(turn => turn?.role === 'assistant').map(textOf)

// Letters and digits only, no niqqud, one case: two texts that differ only in spacing, punctuation or
// an emoji read the same to the lead.
const fold = text => String(text ?? '')
    .toLowerCase()
    .replace(/[\u0591-\u05C7]/g, '')
    .replace(/[^\p{L}\p{N}]/gu, '')

// ── Prices ──────────────────────────────────────────────────────────

// Every figure the catalog sells at, read from the catalog (never typed here). Sums of a package and
// add-ons (the ones decisionPolicy's allowedPrices also lets through) are intentionally NOT allowed in a
// proactive message: here a figure is one of the listed prices or it is not a price we may say.
const CATALOG_PRICES = new Set([
    ...PACKAGES.flatMap(item => [item.price, item.wasPrice]),
    ...ADDONS.map(item => item.price),
    STANDS.price,
    SIZE_UPGRADE.price,
    DEPOSIT.amount,
    DEPOSIT.balance,
    MITZVAH_PRICE,
].filter(Number.isFinite))

const withoutThousandsCommas = text => text.replace(/(\d),(?=\d{3}(?!\d))/g, '$1')
// A whole number: not a piece of a longer number, a date or a time ("90" inside "690" or "12.90.2027").
const WHOLE_NUMBER = /(?<![\d.,:/])\d+(?!\d|[.,:/]\d)/g
// A sum with a currency mark on either side. A decimal ("99.90") is captured whole.
const MONEY = /(?<![\d.,])(\d+(?:[.,]\d+)?)\s*(?:₪|ש["״']?ח|שקל(?:ים)?)|₪\s*(\d+(?:[.,]\d+)?)/g
// A figure named right after a word for cost or payment ("המחיר הוא 800", "תשלום של 450").
const COST_WORD = /(?:מחיר|עלות|עולה|עולים|יעלה|יעלו|תשלום|תעריף|שווה|נשלם|תשלמו|ישלם|סכום)[^\d\n]{0,14}?(\d{2,5})/g
// A sum spelled out before a currency word ("אלף שקל", "שש מאות תשעים שקלים"): its value is not
// computed, so it always fails.
const NUMBER_WORD = '(?<![א-ת])ו?(?:מאה|מאתיים|מאות|אלף|אלפיים|אלפים|עשר|עשרה|עשרים|שלושים|ארבעים|חמישים|שישים|שבעים|שמונים|תשעים|אחד|אחת|שתיים|שניים|שתי|שני|שלוש|שלושה|ארבע|ארבעה|חמש|חמישה|שש|שישה|שבע|שבעה|שמונה|תשע|תשעה)(?![א-ת])'
const SPELLED_SUM = new RegExp(`(?:${NUMBER_WORD}\\s+){1,5}(?:שקל|שקלים|ש["״']?ח)(?![א-ת])`)
const YEAR_LIKE = /^20[2-4]\d$/

// A bare number of three to five digits that is not a catalog price, a year, or a phone number is
// treated as an amount: "הספר ב-800" says a price with no mark. Guest counts fail closed too.
const isLooseAmount = digits => /^[1-9]\d{2,4}$/.test(digits) && !YEAR_LIKE.test(digits) && !CATALOG_PRICES.has(Number(digits))

function priceFigures(text) {
    const value = withoutThousandsCommas(text)
    const numbers = [...value.matchAll(WHOLE_NUMBER)].map(match => match[0])
    const money = [...value.matchAll(MONEY)].map(match => match[1] ?? match[2])
    const costs = [...value.matchAll(COST_WORD)].map(match => match[1])
    const named = [...money, ...costs]
    const isDecimal = amount => /[.,]/.test(amount)
    return {
        catalog: [...numbers, ...named.filter(amount => !isDecimal(amount))].some(amount => CATALOG_PRICES.has(Number(amount))),
        other: named.some(amount => isDecimal(amount) || !CATALOG_PRICES.has(Number(amount)))
            || numbers.some(isLooseAmount)
            || SPELLED_SUM.test(value),
    }
}

// The bot's own reading of "the lead asked what it costs": the "how much" vocabulary, or a price
// intent (a bare "כמה?" counts). Only the lead's last message counts.
const askedPrice = (lastUser, lead) => !!lastUser && (asksPrice(lastUser) || detectSalesIntent(lastUser, lead) === 'price')

// ── Words ───────────────────────────────────────────────────────────

// \b does not work on Hebrew. A word may carry up to two one-letter prefixes (ה ו ב ל כ מ ש).
const hebrewWord = alternatives => new RegExp(`(?<![א-ת])[והבלכמש]{0,2}(?:${alternatives})(?![א-ת])`)

const DISCOUNT_WORDS = hebrewWord([
    'הנחה|הנחות|הנחת|מתנה|מתנות|מבצע|מבצעים|חינם|קופון|קופונים|הטבה|הטבות|זיכוי',
    'מחיר\\s+(?:מיוחד|מוזל|מוזלת|מצחיק|סימלי|סמלי)|חצי\\s+מחיר|מוזל|מוזלת|מוזלים|הוזל|הוזלה|בונוס|שי|אחוז|אחוזים|על\\s+חשבוננו',
].join('|'))
const PERCENT_SIGN = /\d\s*%/
const FREE_OF_CHARGE = /(?<![א-ת])(?:בלי|ללא)\s+(?:עלות|תשלום)(?![א-ת])/
const STANDS_WORDS = hebrewWord('מעמדים|מעמדי|סטנדים|סטנד')
const STAND_FOR = /(?<![א-ת])מעמד\s+ל(?:ה)?(?:שלט|שולחן|ברקוד|qr)/i
// The same thing by its other names. A bare "מעמד" is our stand unless the ceremony is named right after it.
const STANDS_OTHER_NAMES = hebrewWord('עמדות|עמדה|עמדת')
const BARE_STAND = /(?<![א-ת])[והבלכמש]{0,2}מעמד(?![א-ת])(?!\s+(?:ה?חופה|העלי|עלי|ה?קידושין|הנחת|ה?ברית|הטקס|קבלת|הדלקת))/
const OFFER_WORDS = hebrewWord('מבצע|מבצעים|הצעה|הצעת|הצעות|מחיר|מחירים|מחירון|עלות|חבילה|חבילות')

// Wide for what we may write, narrow for "the lead asked": both sides err towards not mentioning them.
const askedStands = text => STANDS_WORDS.test(text) || STAND_FOR.test(text)
const mentionsStands = text => askedStands(text) || STANDS_OTHER_NAMES.test(text) || BARE_STAND.test(text)

// Promises about when something arrives. A question about the event date is not one.
const DELIVERY_PROMISES = [
    /(?<![א-ת])נגיע\s+ב/,
    /(?:יגיע|תגיע|יגיעו|מגיע|מגיעה|נשלח|ישלח|יישלח|נספק|יסופק|יימסר|יהיה\s+מוכן|תהיה\s+מוכנה|יהיו\s+מוכנים|נדפיס|יודפס|יהיה\s+אצלכם)[^.!?\n]{0,30}(?:עד|תוך|בעוד|בזמן|לפני|ב-?\d)/,
    /(?:מבטיח|מבטיחים|מבטיחה|נבטיח)[^.!?\n]{0,30}(?:יגיע|מוכן|בזמן|יסופק|יימסר)/,
    /(?:משלוח|הגעה|אספקה|מסירה|הדפסה)[^.!?\n]{0,25}(?:עד|תוך|בעוד|ב-?\d)/,
    /(?<![א-ת])תוך\s+(?:\d+\s+)?(?:ימי\s+עסקים|ימים|שבועות|שבוע|שבועיים|יומיים|חודשיים|חודש)(?![א-ת])/,
    /\d+\s+ימי\s+עסקים/,
    /(?<![א-ת])בזמן\s+ל(?:אירוע|חתונה|חגיגה|בר|בת|ברית|יום)/,
    // The same promises with no number in them.
    /(?:יגיע|תגיע|יגיעו|מגיע|מגיעה|מגיעים|נשלח|ישלח|יישלח|נספק|יסופק|נדפיס|יודפס)[^.!?\n]{0,30}(?:השבוע|בשבוע|החודש|בחודש|מחר|היום|בקרוב|מהר|מיד|ביום|בימים)/,
    /(?<![א-ת])[ושה]?(?:נספיק|יספיק|תספיק|יספיקו)(?![א-ת])/,
    /(?:נעמוד|עומדים|לעמוד|יעמדו)\s+ב(?:זמנים|לוח|לוחות|זמן)/,
    /(?:יהיה|תהיה|יהיו)\s+(?:כבר\s+)?(?:מוכן|מוכנה|מוכנים|מוכנות|אצלכם|אצלך|אצלכן|בידיים)(?![א-ת])/,
    /(?:מוכן|מוכנה|מוכנים|מוכנות|אצלכם|אצלך|אצלכן)\s+(?:עד|לפני|תוך|בזמן|בעוד)(?![א-ת])/,
]

// ── Links ───────────────────────────────────────────────────────────

const escaped = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const FREE_START_URL = new URL(FREE_START.link)
const LINK = new RegExp([
    'https?:\\/\\/',
    '(?<![\\w])www\\.',
    escaped(FREE_START_URL.host),
    // The page's name alone, however it is glued: "/start", "ל/start", "/he/start/x", "start".
    `\\b${escaped(FREE_START_URL.pathname.replace(/^\/+|\/+$/g, ''))}\\b`,
    // Shorteners hide where a link goes.
    'bit\\.?ly|tinyurl|wa\\.me|goo\\.gl|cutt\\.ly|rebrand\\.ly|shorturl|linktr',
    '\\b[a-z0-9-]+\\.(?:ly|gl|gd|gy|cc|co|to|is|sh)\\/',
    'weddingtales',
    '\\b[a-z0-9-]+\\.(?:co\\.il|com|org|net|il|app|link|me|io)\\b',
].join('|'), 'i')

// ── Language ────────────────────────────────────────────────────────

const HEBREW_LETTER = /[\u05d0-\u05ea]/g
const LATIN_LETTER = /[a-z]/gi
// Brand and product tokens that may stand in a Hebrew sentence.
const LATIN_ALLOWED = /wedding\s*tales|whatsapp|qr|pdf/gi
const MAX_LATIN_SHARE = 0.25

function isHebrewText(text) {
    const words = text.replace(/https?:\/\/\S+/gi, ' ').replace(LATIN_ALLOWED, ' ')
    const hebrew = (words.match(HEBREW_LETTER) || []).length
    const latin = (words.match(LATIN_LETTER) || []).length
    if (!hebrew || hasMixedScript(words)) return false
    return latin / (hebrew + latin) <= MAX_LATIN_SHARE
}

// ── Repeats ─────────────────────────────────────────────────────────

// A shorter text only counts as "inside" an earlier message when it is long enough to be a message.
const MIN_CONTAINED_CHARS = 20

function repeatsEarlier(text, lead) {
    const mine = fold(text)
    if (!mine) return false
    return assistantTexts(lead).map(fold).filter(Boolean).some(earlier => {
        if (earlier === mine) return true
        const [short, long] = mine.length <= earlier.length ? [mine, earlier] : [earlier, mine]
        return short.length >= MIN_CONTAINED_CHARS && long.includes(short)
    })
}

// ── The mitzvah track ───────────────────────────────────────────────

// Wider than isMitzvahLead, which needs the offer mark: a lead whose event is a bar or bat mitzvah gets
// the check-in only here, with the mark or without it. A last message that names another event wins, as there.
const IS_MITZVAH = /mitzvah/i
function isMitzvah(lead, lastUser) {
    if (isMitzvahLead(lead, lastUser)) return true
    const named = eventTypeOf(lastUser)
    if (named) return IS_MITZVAH.test(named)
    return [lead?.eventType, lead?.event].some(event => IS_MITZVAH.test(String(event ?? '')))
}

// ── The checks ──────────────────────────────────────────────────────

// One line, short, nothing the template parameter rejects (a line break, a tab, a long run of spaces).
const TEMPLATE_BREAKS = /[\n\r\t]| {5,}/

// Each check gets { text, lead, lastUser, figures } and returns true when the message FAILS it.
const CHECKS = [
    ['price', ({ figures, lastUser, lead }) => figures.other || (figures.catalog && !askedPrice(lastUser, lead))],
    ['free-link', ({ text }) => LINK.test(text)],
    ['discount', ({ text }) => DISCOUNT_WORDS.test(text) || FREE_OF_CHARGE.test(text) || PERCENT_SIGN.test(text)],
    ['stands', ({ text, lead }) => mentionsStands(text) && !userTexts(lead).slice(-2).some(askedStands)],
    ['delivery-promise', ({ text }) => DELIVERY_PROMISES.some(pattern => pattern.test(text))],
    ['not-hebrew', ({ text }) => !isHebrewText(text)],
    ['repeat', ({ text, lead }) => repeatsEarlier(text, lead)],
    ['mitzvah-offer', ({ text, lead, lastUser, figures }) => isMitzvah(lead, lastUser)
        && (figures.catalog || figures.other || OFFER_WORDS.test(text) || DISCOUNT_WORDS.test(text))],
]

// The last line of the first message sent outside the 24 hours (leadReviewSend.js).
export const OPT_OUT_LINE = 'אם זה כבר לא רלוונטי, אפשר לכתוב לי ולא אחזור'

// The longest message that still fits the template with that line and a space before it. Judged when a
// message is drafted; what is sent is measured whole.
export const MAX_DRAFT_CHARS = TURN_LIMITS.maxChars - OPT_OUT_LINE.length - 1

export function checkReviewMessage(text, lead, { asTemplate = false } = {}) {
    if (typeof text !== 'string' || !text.trim()) return { ok: false, failed: ['empty'] }
    const lastUser = userTexts(lead).at(-1) || ''
    const context = { text, lead, lastUser, figures: priceFigures(text) }
    const failed = CHECKS.filter(([, fails]) => fails(context)).map(([code]) => code)
    if (asTemplate && (TEMPLATE_BREAKS.test(text) || text.length > TURN_LIMITS.maxChars)) failed.push('multiline-template')
    return { ok: failed.length === 0, failed }
}
