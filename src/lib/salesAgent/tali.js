// טלי, the digital assistant of Wedding Tales (the owner, 24.12.2026): the sales flow for
// incoming lead messages. Price, payment and goodbyes are fixed words. A message with no fixed
// answer is marked `miss`: the route asks the model (taliModel.js) and keeps the team answer for
// when that fails. Pure: the reply route sends and saves. Off unless TALI_FLOW_ENABLED is 'true'.
import { DEMO, PAGES_FACT } from './catalog'
import { NOT_A_NAME } from './designSamplesCore'
import { eventTypeOf } from './eventType'
import { firstMessageKind } from './mitzvahTrack'
import { chosenReply, chosenWay, TIMING_LINE } from './mitzvah'

export const taliOn = () => process.env.TALI_FLOW_ENABLED === 'true'

// The owner, 24.12.2026: 990 ₪ is the price; until the end of 31.1.2027 (Israel time) the launch
// price is 792 ₪. The shop sells one product at 990 (6967); 792 is its own checkout link with the
// 20% code on it. The order is tied back to the lead by the billing phone (api/createWedding).
export const TALI_LAUNCH_ENDS_MS = Date.parse('2027-02-01T00:00:00+02:00')
export const taliOffer = (nowMs = Date.now()) => (nowMs < TALI_LAUNCH_ENDS_MS
    ? {
        price: 792,
        line: 'המחיר הרגיל 990 ₪, ועד 31.1 מחיר השקה לעיצובים החדשים: 792 ₪',
        link: 'https://weddingtales.co.il/checkout-link/?products=6967:1&coupon=wt20bar',
    }
    : { price: 990, line: 'המחיר 990 ₪', link: 'https://weddingtales.co.il/checkout/?add-to-cart=6967' })

// The «ברכו את» stands are a mitzvah thing: nothing promises them for another event.
const hasStands = eventType => !['wedding', 'birthday', 'brit'].includes(eventType)

const INTRO = 'כאן טלי, העוזרת הדיגיטלית של Wedding Tales'
const CONGRATS = 'היי, מזל טוב! 🤍'
const OWNER = 'בר מהצוות'
const SAMPLE = `לדפדף בספר לדוגמה:\n${DEMO.link}`
const AFTER_PAY = name => `אחרי התשלום הקישור לספר${name ? ` של ${name}` : ''} נשלח אליכם למייל.`
const pay = offer => `להזמנה ותשלום מאובטח:\n${offer.link}`

const WAYS_LINE = 'אפשר לקבל אותו כבר באירוע, או אחריו, עם מעמדי "ברכו את" על השולחנות.'
const WHEN_QUESTION = { bar: 'מתי בר המצווה?', bat: 'מתי בת המצווה?' }
// Also reads the question when a person sent it by hand, outside this flow.
const ASKED_WHEN = /מתי (?:בר המצווה|בת המצווה|החאלקה)\?/
// 28.12.2026, the owner: half the leads never wrote again after the first reply. So it is short and
// asks one easy thing; the answer gets the cover with the child's name at once, before any price.
const CHILD = { bar: { to: 'לבן', his: 'שלו' }, bat: { to: 'לבת', his: 'שלה' } }
export const detailsQuestion = kind => `איך קוראים ${CHILD[kind].to}, ומתי ${kind === 'bat' ? 'בת' : 'בר'} המצווה?`
const nameQuestion = kind => `איך קוראים ${CHILD[kind].to}?`
const opening = kind => [
    CONGRATS,
    `${INTRO}. כל הברכות והתמונות מה${kind === 'bat' ? 'בת' : 'בר'} מצווה נכנסות לספר שנשאר אצלכם לתמיד.`,
    `${detailsQuestion(kind)}\nאכין לכם מיד את הכריכה עם השם ${CHILD[kind].his}.`,
]
const UNOPENED = 'ההודעה הראשונה לא נפתחה אצלי, אז שאלה קטנה:'
const OPENINGS = {
    bar: opening('bar'),
    bat: opening('bat'),
    general: [CONGRATS, `${INTRO}. כל הברכות והתמונות נכנסות לספר מודפס שנשאר אצלכם לתמיד.`, 'איזה אירוע אתם חוגגים, ומתי?'],
}
const INTERESTED = /^(?:(?:כן|אוקיי|אוקי|סבבה|מעניין|נשמע (?:מעניין|טוב|מגניב|יפה)|(?:אשמח|נשמח)(?: (?:לפרטים|לשמוע|לדעת|לקבל פרטים))?(?: נוספים)?|(?:תשלחו|שלחו|אפשר)(?: לי| לנו)? (?:פרטים|מידע)(?: נוספים)?|פרטים|מה זה|מגניב|וואו|יפה|אהבתי|בטח|בבקשה) ?)*$/
const IN_SHORT = 'בקצרה: האורחים פותחים קישור, כותבים ברכה ומעלים תמונה מהטלפון, והכל נכנס לספר מודפס.'
/** The words that go with the cover; said only on a turn that carries it. */
export const coverWords = name => `איזה שם יפה 🤍 ככה הכריכה של ${name} יכולה להיראות.`
const HOW_TO_GET_IT = 'איך נוח לכם שהספר יגיע: לפני האירוע, או אחריו, עם מעמדי "ברכו את" על השולחנות?'
/** The price is a present for somebody before it is a sum. */
export const giftLine = name => `זו מתנה שנשארת ${name ? `ל${name}` : 'לכם'}: כל מה שהמשפחה והחברים כתבו, בספר אחד 🎁`

const OFFER_PRICE = 'רוצים שאשלח לכם את המחיר ומה כלול?'
// What the date decides between the two ways (the three weeks are TIMING_LINE's).
const DATE_FIT = 'כדי שהספר יגיע לפני החגיגה, כדאי לסגור את הברכות כשלושה שבועות לפני. אם זה צפוף, או שתרצו שהאורחים יכתבו בחגיגה עצמה, מתאימה אפשרות 2.'
const WHICH_WAY = 'איזו אפשרות מתאימה לכם?'
const howItWorks = name => [
    'ככה זה עובד:',
    `1. אתם מקבלים קישור ו-QR אישי לספר${name ? ` של ${name}` : ''}.`,
    '2. האורחים סורקים, כותבים ברכה ומעלים תמונה. בלי אפליקציה, תוך דקה.',
    '3. אנחנו מעצבים את הכל לספר בכריכה קשה ושולחים אליכם הביתה.',
].join('\n')
const HOW_AGAIN = 'פשוט מאוד. כל אורח סורק את ה-QR או פותח את הקישור שאתם שולחים, כותב ברכה ומעלה תמונה מהטלפון. בלי אפליקציה ובלי הרשמה.\nאפשר להתחיל לאסוף ברכות כבר עכשיו, לפני האירוע.'

const OPTIONS = [
    'יש שתי אפשרויות:',
    '1. הספר מוכן לאירוע: אוספים ברכות מראש, והספר המודפס מגיע לפני האירוע.',
    '2. מברכים באירוע: מעמדי "ברכו את" עם QR על השולחנות, האורחים כותבים בחגיגה, והספר מגיע אחריה.',
].join('\n')
const included = (name, stands) => `כלול במחיר: ספר ברכות מודפס בכריכה קשה${name ? ` עם השם של ${name}` : ''}, ${stands ? '12 מעמדי "ברכו את" לשולחנות, ' : ''}הקישור לאורחים, עיצוב ומשלוח עד הבית.`
const priceMessage = (name, offer, stands, ask) => [
    giftLine(name),
    stands ? OPTIONS : null,
    `${offer.line}.\n${included(name, stands)}`,
    pay(offer),
    AFTER_PAY(name),
    ask || (stands ? WHICH_WAY : 'מתי האירוע?'),
].filter(Boolean).join('\n\n')

// Which of the two, in answer to the question that closes the price.
function optionIn(text) {
    const words = bare(text)
    if (/^(?:את )?(?:ה)?(?:אפשרות |מספר )?(?:1|אחת|ראשונה|הראשונה)$|לפני האירוע$/.test(words)) return 'before'
    if (/^(?:את )?(?:ה)?(?:אפשרות |מספר )?(?:2|שתיים|שנייה|שניה|השנייה|השניה)$|^(?:עם )?(?:ה)?מעמדים$|^(?:מברכים )?באירוע$/.test(words)) return 'after'
    return chosenWay(text)
}

const BOT_ANSWER = `כן, אני טלי, העוזרת הדיגיטלית של Wedding Tales 🤍 אני יכולה לענות כאן, ואם תעדיפו לדבר עם ${OWNER}, אעביר את השיחה.`
const GOODBYE = 'תודה שעניתם, ומזל טוב על האירוע! 🤍'

// ── What the lead wrote ─────────────────────────────────────────────
// Read against what leads really wrote (24.12.2026). A miss is cheap: the team is told and the
// chat stays open, so a pattern is narrow where a wrong fixed answer would be worse.
export const IS_BOT = /(?<![א-ת])(?:בוט|רובוט)(?![א-ת])|(?:בן\s*אדם|אדם\s+אמיתי|מישהו\s+אמיתי|אנושי|מענה\s+אוטומטי)|עם\s+מי\s+(?:אני\s+)?(?:מדברת?|מתכתבת?)/
export const PAID = /(?<![א-ת])(?:ש?שילמתי|ש?שילמנו|ביצעתי\s+(?:את\s+ה)?תשלום|העברתי\s+(?:את\s+ה)?תשלום)|הזמנ(?:תי|ו)\s+(?:כבר\s+)?(?:מכם|אצלכם)/
export const REFUSAL = /(?<![א-ת])לא\s+(?:מעוניי?נ(?:ת|ים|ות)?|רלוונטי|תודה|עכשיו|כרגע)(?![א-ת])|התחרט(?:תי|נו)|כבר\s+(?:הזמנ(?:ו|תי)|סגר(?:נו|תי)|מצאנו|יש\s+לנו|עשינו|קנינו)(?:\s*(?:$|[,.!])|\s+(?:ספר|אלבום|משהו|מישהו|במקום\s+אחר|ממקום\s+אחר|אצל\s+מישהו))|(?<![א-ת])(?:נוותר|ויתרנו|לוותר|תסירו|הסירו|להסיר|הסר)(?![א-ת])|הזמנ(?:תי|ו)\s+במקום\s+אחר/
// These say no only when they are about all the message says.
export const SHORT_REFUSAL = /(?<![א-ת])לא\s+(?:מתאים|צריך|צריכים|צריכה|רוצה|רוצים)(?![א-ת])/
export const CALL = /תתקשר|להתקשר|תתקשרו|שיחה\s+טלפונית|(?:אפשר|לקבוע|נוכל)\s+שיחה|שאתקשר|יש\s+לך\s+דקה|מתי\s+(?:יהיה\s+)?נוח\s+לדבר|אפשר\s+לדבר|(?<![א-ת])(?:בטלפון|טלפונית)(?![א-ת])|לדבר\s+עם\s+(?:מישהו|נציג|אדם|בר)/
export const LATER_PAY = /(?:לשלם|תשלום|אשלם|נשלם)\s+(?:בהמשך|אחר\s*כך|מאוחר|אחרי|בשבוע|בחודש)/
export const UPFRONT = /(?:תשלום|לשלם|משלמים).*מראש|מראש.*(?:תשלום|לשלם|משלמים)/
export const DISCOUNT = /הנח(?:ה|ות)|מבצע|קופון|להוזיל|לרדת\s+במחיר/
// A price or a deal already talked about: a person's to answer, never a new quote.
export const AGREED = /(?<![א-ת])(?:ו?סגרנו\s+(?:על\s+)?(?:עלות|מחיר|סכום)|סיכמנו|אמרת(?:ם)?\s+ש|דיברנו\s+על)|על\s+סך\s+\d/
export const PAY_MEANS = /בתשלומים|(?<![א-ת])ב?ביט(?![א-ת])|פייבוקס|העברה\s+בנקאית|מזומן|חשבונית|קבלה/
// Extra copies, and limits on pages, are not promised by the one price.
const EXTRAS = /עותק|ספר(?:ים)?\s+נוס[ףפ]|עוד\s+ספר|(?:\d+|שני|כמה)\s+ספרים/
const LIMITS = /להוסיף\s+עמודים|מוגבל|הגבלה|כמה\s+(?:עמודים|דפים)/
// «זה אותו מחיר ל30 עמודים?» is a yes-or-no, not a request for the price list again (27.12).
const SAME_PRICE = /(?:אותו\s+(?:ה)?מחיר|(?:ה)?מחיר\s+(?:הוא\s+)?אותו)[^?]*(?:עמודים|דפים|ברכות)/
const STANDS_IN = /כולל|כלול|בתוספת|עולה|מקבלים/
const STANDS = /מעמד|פוסטר|(?<![א-ת])ה?(?:שלט|עמדה)(?![א-ת])/
const ORDER = /איך\s+(?:מזמינים|משלמים|מתקדמים|עושים\s+את\s+זה|סוגרים)|(?:רוצ(?:ה|ים)|אשמח|נשמח)\s+(?:להזמין|לשלם)|^\s*להזמין\s*$|(?<![א-ת])(?:בואו\s+נתקדם|נתקדם|אלך\s+על)(?![א-ת])|(?:תשלחי?|תשלחו|שלחו|שלחי)\s+(?:לי\s+)?(?:את\s+ה)?קישור|קישור\s+(?:ל|ה)?(?:תשלום|הזמנה)/
export const PRICE = /מחיר|כמה\s+(?:זה\s+)?(?:עולה|יעלה|יוצא|כסף)|כמה\s+(?:צריך|צריכים)\s+לשלם|(?<![א-ת])ו?ה{0,2}(?:עלות|עלויות)(?![א-ת])|^\s*ו?כמה\s*\?*\s*$|כמה\s+זה(?![א-ת])/
export const EXPENSIVE = /(?<![א-ת])(?:יקר|יקרה|יקרים)(?![א-ת])|הרבה\s+כסף|אין\s+(?:לנו\s+)?תקציב|מעל\s+התקציב/
export const THINKING = /(?<![א-ת])(?:אחשוב|נחשוב|חושבים|חושבת|לחשוב|[אינ]תייעץ|להתייעץ|נדבר|אחזור|נחזור|אעדכן|נעדכן|אבדוק|נבדוק|אחכה|נחכה)(?![א-ת])/
const HOW_MANY = /כמה\s+(?:ברכות|אורחים)/
const SIZE = /(?:מה|איזה|באיזה)\s+(?:ה)?(?:גודל|מידות)|(?<![א-ת])המידות/
const PRINTED = /דיגי?טלי|(?:אתם\s+)?מדפיסים|ספר\s+מודפס\?/
const OTHER_EVENTS_Q = /(?:רק\s+ל|יש\s+גם\s+ל)(?:בר|בת|חתונה|יום|אירוע)/
export const SEE = /דוגמ[הא]|(?<![א-ת])לראות(?![א-ת])|איך\s+(?:זה\s+|הספר\s+)?נראה/
export const HOW = /איך\s+(?:זה\s+)?(?:עובד|עובדת|מתבצע|נכתב)|מה\s+(?:זה|כולל|כלול|מקבלים)|תסביר|לא\s+הבנתי|לא\s+ברור|(?<![א-ת])(?:ל?פרטים|מידע)(?![א-ת])/
const WHAT_IN = /מה\s+(?:זה\s+)?(?:כולל|כלול|מקבלים)/
const BY_WHEN = /עד\s+מתי.*להזמין/
const AT_EVENT = /(?<![א-ת])(?:[שו]?ה?ספר|יגיע|מגיע|להגיע)(?![א-ת]).*(?:באירוע|בחגיגה|לפני)|(?:באירוע|בחגיגה|לפני\s+האירוע).*(?<![א-ת])(?:[שו]?ה?ספר|יגיע|מגיע)(?![א-ת])|כמה\s+זמן|מתי\s+(?:זה\s+)?(?:מגיע|יגיע)|מתי\s+(?:אני\s+)?(?:מקבל|אקבל)/
export const DATED = /\d{1,2}[./]\d{1,2}|(?<![א-ת])[בה]?(?:ינואר|פברואר|מרץ|אפריל|מאי|יוני|יולי|אוגוסט|ספטמבר|אוקטובר|נובמבר|דצמבר|תשרי|חשוון|כסלו|טבת|שבט|אדר|ניסן|אייר|סיוון|תמוז|אלול)(?![א-ת])|בעוד\s|(?:בשבוע|בחודש|בשנה)\s+הבא/
// A time, in words that are never a child's name.
export const TIME_PHRASE = /\d{1,2}\s*[./]\s*\d{1,2}|(?<![א-ת])(?:[בהלמ]{0,2}(?:ינואר|פברואר|מרץ|מרס|ספטמבר|אוקטובר|נובמבר|דצמבר|אוגוסט)|[בל](?:אפריל|מאי|יוני|יולי|אדר|ניסן|אייר|סיוון|סיון|תמוז|אלול|תשרי|חשוון|חשון|כסלו|טבת|שבט|קיץ|חורף|אביב|סתיו|פסח|סוכות|שבועות|חנוכה|פורים)|(?:אחרי|לפני|סביב)\s+(?:ה)?(?:פסח|סוכות|שבועות|חנוכה|פורים|חגים|קיץ|חורף)|בעוד|(?:שבוע|חודש|שנה)\s+(?:הבאה?|הקרובה?)|(?:ימים|שבועות|חודשים|שבועיים|חודשיים)|עוד\s+(?:שבוע|חודש|שנה)|בחגים|מחר|בקרוב|הקרובה?|בשבת|[בל]?ראש\s+השנה|ב?סוף\s+(?:ה)?(?:שנה|חודש|שבוע|קיץ|חורף)|ביום\s+(?:ראשון|שני|שלישי|רביעי|חמישי|שישי))(?![א-ת])/
// A month or a season that is also a name: a time only when the date was asked.
export const TIME_OR_NAME = /^(?:ה)?(?:אדר(?:\s+[אב])?|ניסן|אייר|סיוון|סיון|תמוז|אלול|תשרי|חשוון|כסלו|טבת|שבט|אפריל|מאי|יוני|יולי|קיץ|חורף|אביב|סתיו)(?![א-ת])/
export const NOT_SET = /עוד\s+(?:לא|אין)|לא\s+(?:יודע(?:ים|ת)?|סגרנו|נקבע)|אין\s+(?:עדיין\s+|עוד\s+)?תאריך|(?<![א-ת])טרם(?![א-ת])/
export const PREFILL = /^\s*מעניין\s+אותי\s+ספר\s+ברכות/
export const QUESTION = /\?|^\s*(?:ו)?(?:מה|איך|האם|אפשר|יש|כמה|מתי|איפה|למה|אתם|זה)(?![א-ת])/

export const bare = text => String(text || '').replace(/[^א-תa-zA-Z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim()
const YES = /^(?:(?:היי|הי) )?(?:כן|בטח)(?: (?:כן|בטח))*(?: (?:בבקשה|אשמח|תודה))?$|^(?:אשמח|נשמח|אוקיי?|סבבה|יאללה|בשמחה|תשלחי|שלחי|תשלחו)$/
const ACK_WORDS = new Set(('תודה רבה לך לכם מעולה אוקיי אוקי אוקייי סבבה אחלה יופי אה ממש יפה מהמם אמן בסדר אין בעיה הבנתי רעיון מקסים '
    + 'בעזרת השם בבקשה סליחה נכון זה').split(' '))
export const onlyAck = words => words.split(' ').filter(Boolean).every(word => ACK_WORDS.has(word))
export const GREETING = /^(?:(?:היי|הי|שלום|בוקר|ערב|צהריים|שבוע|שבועה) ?(?:טוב|טובים|רב)?)$/

const NAME = /^(?:[א-ת][א-ת׳״'-]*|[A-Za-z][A-Za-z'-]*)(?: (?:[א-ת][א-ת׳״'-]*|[A-Za-z][A-Za-z'-]*)){0,2}$/
const NOT_A_NAME_HERE = new Set('איזה כיף שאלה רוצה רוצים אפשר הכל זה משהו עובד אירוע מצוה חתונה יום הולדת ברית כמה עוד נראה אחר כך בודקת בודק שנייה שניה שלח שלחי תשלח לא רגע'.split(' '))
export function childNameIn(text) {
    if (/\?/.test(String(text || ''))) return null
    const name = String(text || '').replace(/^\s*(?:היי|הי|שלום|בוקר טוב|ערב טוב)[\s,.!]+/, '')
        .split(/[,.!\n]/)[0].trim().replace(/ {2,}/g, ' ')
        .replace(/^(?:קוראים (?:לו|לה|לבן|לבת|לילד|לילדה)|שמו|שמה|השם (?:שלו |שלה )?(?:הוא )?|זה)\s*/, '')
        .replace(/\s*[\p{Extended_Pictographic}️]+$/u, '').trim()
    if (!name || name.length > 20 || !NAME.test(name) || /^(.)\1+$/.test(name)) return null
    if (TIME_PHRASE.test(name)) return null
    return name.split(' ').some(word => NOT_A_NAME.has(word) || NOT_A_NAME_HERE.has(word)) ? null : name
}

// ── «עידו, 14.3»: the answer to the opening's question ──────────────
const MONTH = '(?:ינואר|פברואר|מרץ|מרס|אפריל|מאי|יוני|יולי|אוגוסט|ספטמבר|אוקטובר|נובמבר|דצמבר|תשרי|חשוון|חשון|כסלו|טבת|שבט|אדר(?:\\s+[אב](?![א-ת]))?|ניסן|אייר|סיוון|סיון|תמוז|אלול)'
const AROUND_THE_NAME = [
    /(?:(?<![א-ת])ו?[בלה]-?\s*)?\d{1,2}\s*[./-]\s*\d{1,2}(?:\s*[./-]\s*\d{2,4})?/g,
    new RegExp(`(?<![א-ת])(?:ב-?|ל-?)?(?:\\d{1,2}\\s*(?:ב|ל)?-?|[א-ת]{0,2}["'׳״][א-ת]?\\s*(?:ב|ל)?-?|(?:[א-ט]|[י-ל][א-ט]?)\\s+ב-?)${MONTH}(?![א-ת])(?:\\s*\\d{4})?`, 'g'),
    /(?<![א-ת])(?:ו)?(?:ב|ל|ה)?(?:בר|בת)[\s-]*ה?מצו+ה(?![א-ת])/g,
    /(?<![א-ת])ו?(?:ה|ב|ל)?(?:אירוע|חוגגים|נחגוג|חוגג|חוגגת|שבת|תאריך|מסיבה|מסיבת|עלייה לתורה|עליה לתורה)(?![א-ת])/g,
    /(?<![א-ת])ו?ה?(?:בן|בת|ילד|ילדה)\s+(?:שלי|שלנו)(?![א-ת])/g,
    /(?:עוד\s+)?(?:לא|אין)\s+(?:יודע(?:ים|ת)?|סגרנו|נקבע|קבענו|תאריך)(?:\s+(?:עדיין|תאריך))?|עוד\s+(?:לא|אין)(?![א-ת])|(?<![א-ת])(?:עדיין|טרם)(?![א-ת])/g,
    /(?<![א-ת])ו?(?:קוראים\s+(?:לו|לה|לבן|לבת|לילד|לילדה)|שמו|שמה|השם(?:\s+(?:שלו|שלה))?(?:\s+הוא)?|הבן\s+שלי|הבת\s+שלי|בתאריך|בערך)(?![א-ת])/g,
    new RegExp(TIME_PHRASE.source, 'g'),
    /^\s*(?:היי|הי|שלום|בוקר טוב|ערב טוב)(?![א-ת])/g,
]
// Names that are also everyday words: taken only as the whole answer to the name.
const A_NAME_ALONE = new Set(['בן', 'שלו'])

// Words left over from a time or from small talk: none of them is put on a cover.
const NEVER_ON_A_COVER = new Set(('אחד שתיים שתי שלוש שלושה ארבע ארבעה חמש חמישה שש שישה שבע שבעה שמונה תשע תשעה עשר עשרה '
    + 'מאוד ממש בערך אולי כנראה אז כבר רק נשמע מעניין שלחו תשלחו דוגמה אהבתי קודם בעצם לנו אני אנחנו יש אין בן הבן הבת שלי שלנו שלו שלה מתי ב ה ו של הוא היא').split(' '))

/** { name, timed, ambiguous }: what of the two the message holds. A doubtful word is no name,
 *  unless only the name was asked («asked»). */
export function detailsIn(text, asked = null) {
    const raw = String(text || '')
    if (/\?/.test(raw)) return { name: null, timed: false, ambiguous: false }
    const timed = TIME_PHRASE.test(raw) || DATED.test(raw) || NOT_SET.test(raw)
    // «ניסן» alone may be the boy or the month.
    if (TIME_OR_NAME.test(bare(raw)) && bare(raw).split(' ').length === 1) {
        return asked === 'name' ? { name: bare(raw), timed: false, ambiguous: false } : { name: null, timed: false, ambiguous: true }
    }
    if (asked && A_NAME_ALONE.has(bare(raw))) return { name: bare(raw), timed: false, ambiguous: false }
    const rest = AROUND_THE_NAME.reduce((left, pattern) => left.replace(pattern, ' , '), raw)
    const name = rest.split(/[,.;!\n|/()]+/)
        .map(part => part.trim().replace(/^(?:זה|הוא|היא)\s+/, ''))
        .filter(part => part && part.split(/\s+/).length <= 2 && !part.split(/\s+/).some(word => NEVER_ON_A_COVER.has(word)))
        .map(childNameIn)
        .map(found => found && found.length > 1 && !found.endsWith('-') ? found : null)
        .find(found => found && !onlyAck(found) && !GREETING.test(found)) || null
    return { name, timed, ambiguous: false }
}

const kindOfLead = lead => lead?.eventType === 'bar_mitzvah' ? 'bar' : lead?.eventType === 'bat_mitzvah' ? 'bat' : null

// The answer to one message: { message, stage, handoffReason?, tali, opening?, ... }. An empty
// message means she stays quiet (the team was already told).
export function taliTurn({ lead = {}, text = '', adHeadline = '', nowMs = Date.now(), unheard = false }) {
    const offer = taliOffer(nowMs)
    const isNew = lead.isNew === true && lead.hasPriorConversation !== true
    const words = bare(text)
    const turns = Array.isArray(lead.turns) ? lead.turns : []
    const said = turns.filter(turn => turn?.role === 'assistant').map(turn => String(turn.text || ''))
    const state = lead.tali || {}
    const asked = state.asked || null
    const priced = state.priced === true || said.some(line => /₪|add-to-cart=|checkout-link/.test(line))
    // 26.12.2026, the owner: the offer picture states the price, so whoever got it is never asked
    // whether to send it. Only while the price on the picture still holds.
    const sawOffer = state.shown === true && nowMs < TALI_LAUNCH_ENDS_MS
    let name = state.name || lead.celebrantName || null
    const kind = isNew ? firstMessageKind(text, adHeadline) : kindOfLead(lead)
    const eventType = kind === 'bar' || kind === 'bat' ? `${kind}_mitzvah` : eventTypeOf(text) || null
    const childOf = kind === 'bat' ? 'לבת' : 'לבן'
    // The open question is the date: asked here, or by hand in the last thing said to them.
    const dateAsked = asked === 'date' || ASKED_WHEN.test(said.at(-1) || '')
    const whenQuestion = WHEN_QUESTION[kind] || WHEN_QUESTION.bar
    const stands = hasStands(eventType || lead.eventType)
    // Which child's cover can be drawn for them, if any.
    // A lead asked for the child's name with no event saved is a son's: that is what the ads sell.
    const mitzvah = { bar_mitzvah: 'bar', bat_mitzvah: 'bat' }[eventType || lead.eventType]
        || (!(eventType || lead.eventType) && ['details', 'name'].includes(asked) ? 'bar' : null)
    const sampled = state.sampled === true
    const coverFor = child => ({ name: child, eventType: `${mitzvah}_mitzvah` })
    // The open question, said again after something that did not answer it.
    const again = !mitzvah ? '' : asked === 'details' ? detailsQuestion(mitzvah) : asked === 'name' ? nameQuestion(mitzvah) : ''

    const reply = (message, { stage = 'engaged', next = null, saidPrice = false, opening = null, toTeam = null, pause = false, waiting = false, miss = false, picture = false, photo = null, dated = false } = {}) => ({
        // Whoever first writes to her hears who she is, whatever they asked.
        message: isNew && message && !opening && stage !== 'closed_lost' && !message.includes('טלי') ? `${INTRO} 🤍\n\n${message}` : message,
        miss,
        // The offer picture: with the words that state the price, and after the bar mitzvah opening.
        picture,
        // The cover with the name: the route sends it on this very turn.
        photo,
        stage: pause ? 'handoff' : stage,
        handoff: pause,
        handoffReason: pause ? toTeam : null,
        teamNote: toTeam,
        opening,
        eventType,
        celebrantName: name,
        tali: { seen: true, asked: next, priced: priced || saidPrice, name, waiting, shown: state.shown === true || picture, sampled: sampled || !!photo, dated: state.dated === true || dated },
    })
    // The team is told. `pause` hands the whole chat over (a call, a payment, a deal already
    // discussed); otherwise she stays in it, and says she is checking only once in a row.
    const team = (message, reason, pause = false, miss = false) => reply(
        !pause && state.waiting ? '' : message,
        { toTeam: `טלי: ${reason}`, pause, waiting: true, next: asked, miss },
    )
    // The offer picture shows a bar mitzvah boy and states the launch price: nobody else gets
    // it, and it stops when that price does. One lead sees it once.
    const offerPicture = which => which === 'bar_mitzvah' && nowMs < TALI_LAUNCH_ENDS_MS && state.shown !== true
    const price = () => {
        // Not sent their cover yet: it goes with the price when the name is known, and is asked for when not.
        const photo = mitzvah && !sampled && name ? coverFor(name) : null
        const ask = mitzvah && !sampled && !name ? `${nameQuestion(mitzvah)} אכין לכם את הכריכה עם השם.` : null
        const words = priceMessage(name, offer, stands, ask)
        return reply(
            isNew ? `${CONGRATS}\n${INTRO}.\n\n${words}` : words,
            {
                stage: 'ready_to_pay', saidPrice: true, photo,
                picture: !photo && offerPicture(eventType || lead.eventType),
                next: ask ? 'name' : stands ? 'option' : 'date',
            },
        )
    }
    const close = () => reply(['מעולה! 🎉', pay(offer), AFTER_PAY(name)].join('\n\n'), { stage: 'ready_to_pay', saidPrice: true })
    const checking = `אני בודקת את זה עם ${OWNER}, ונחזור אליכם כאן.`

    if (IS_BOT.test(text)) return reply(BOT_ANSWER, { next: asked })
    if (PAID.test(text)) {
        return team(`תודה שכתבתם! אני מעבירה את זה עכשיו ל${OWNER}, ונחזור אליכם עם הסטטוס של הספר.`, 'כתבו ששילמו, לבדוק', true)
    }
    if (AGREED.test(text)) return team(checking, 'מזכירים מחיר או סיכום קודם', true)
    // Before anything else about money: «כבר הזמנו, היה זול יותר» is a goodbye, not a price question.
    if (REFUSAL.test(text) || (SHORT_REFUSAL.test(text) && words.split(' ').length <= 3)) return reply(GOODBYE, { stage: 'closed_lost' })
    if (CALL.test(text)) {
        return team(`בשמחה. אני מעבירה את השיחה ל${OWNER}, ונחזור אליכם בהקדם. מתי נוח לכם, בבוקר או אחר הצהריים?`, 'מבקשים שיחה', true)
    }
    if (asked === 'option') {
        const way = optionIn(text)
        if (way && priced) return reply(`${chosenReply(way, { eventType })}\n\n${pay(offer)}`, { stage: 'ready_to_pay', saidPrice: true })
        if (way) return reply(`${chosenReply(way, { eventType })}\n\nכשתרצו את המחיר ומה כלול, כתבו לי.`)
    }
    if (LATER_PAY.test(text)) return reply(`בטח. הקישור לתשלום פתוח:\n${offer.link}`, { stage: 'ready_to_pay', saidPrice: true })
    if (UPFRONT.test(text)) return reply('כן, משלמים בעת ההזמנה, בקישור מאובטח.', { next: asked })
    // «יקר לי, אפשר להוזיל?»: the worry is answered here; a discount stays the team's to give.
    if (EXPENSIVE.test(text)) {
        const discount = DISCOUNT.test(text)
        return reply([
            'מבינה לגמרי 🤍',
            giftLine(name),
            `כלולים: ספר מודפס בכריכה קשה, ${stands ? '12 מעמדי "ברכו את" לשולחנות, ' : ''}עיצוב ומשלוח עד הבית.`,
            discount ? 'לגבי הנחה, אבדוק עם הצוות ונחזור אליכם כאן.' : null,
            `כדי לראות מה מקבלים, ${SAMPLE}`,
        ].filter(Boolean).join('\n'), { stage: 'objection', next: asked, toTeam: discount ? 'טלי: אומרים שיקר ושואלים על הנחה' : null })
    }
    if (DISCOUNT.test(text)) return team('אבדוק את זה עם הצוות ונחזור אליכם כאן.', 'שואלים על הנחה')
    if (PAY_MEANS.test(text)) return team('אבדוק את זה עם הצוות ונחזור אליכם כאן.', 'שואלים על אמצעי תשלום או חשבונית')
    if (EXTRAS.test(text)) return team(checking, 'שואלים על עותקים, עמודים או תוספות')
    if (LIMITS.test(text)) return reply(PAGES_FACT, { next: asked })
    if (priced && SAME_PRICE.test(text)) return reply(`כן, אותו מחיר 🙂 ${PAGES_FACT}`, { next: asked })
    if (STANDS.test(text) && !PRICE.test(text)) {
        if (stands && STANDS_IN.test(text)) return reply('כן 🤍 המחיר כולל 12 מעמדי "ברכו את" עם QR לשולחנות.', { next: asked })
        return team(`לגבי המעמדים אני בודקת עם ${OWNER}, ונחזור אליכם כאן.`, 'שואלים על מעמדים או שלט')
    }
    if (BY_WHEN.test(text)) return reply(TIMING_LINE, { next: asked })
    if (ORDER.test(text)) return priced ? close() : price()
    if (PRICE.test(text) || (priced && WHAT_IN.test(text))) return price()

    if (isNew) {
        const which = kind === 'bar' || kind === 'bat' ? kind : 'general'
        const words = which === 'general' && unheard ? [...OPENINGS.general.slice(0, 2), `${UNOPENED} ${OPENINGS.general[2]}`] : OPENINGS[which]
        // No picture here: the offer picture states a price, and no price is said unasked.
        return reply(words.join('\n\n'), {
            next: which === 'general' ? 'event' : 'details',
            opening: which === 'general' ? null : which,
        })
    }

    // A nod or «ספרו עוד» while a question is open: one line, the sample book, the question again.
    const plain = String(text).replace(/[\p{Extended_Pictographic}️\u200d?!.,]/gu, ' ').replace(/\s+/g, ' ').trim()
    if (mitzvah && ['details', 'name', 'date', 'option'].includes(asked) && INTERESTED.test(plain) && !((priced || asked === 'price_offer') && YES.test(words))) {
        const question = again || (asked === 'date' ? WHEN_QUESTION[mitzvah] : HOW_TO_GET_IT)
        return reply([IN_SHORT, SAMPLE, question].join('\n\n'), { next: asked })
    }
    // A second tap on the ad's button: the open question again.
    if (PREFILL.test(text)) {
        return reply(again ? again : asked === 'date' && kind ? whenQuestion : asked === 'name' ? `איך קוראים ${childOf}?` : asked === 'event' ? 'איזה אירוע אתם חוגגים, ומתי?' : `אני כאן 🤍\n${SAMPLE}`, { next: asked })
    }
    if (THINKING.test(text)) return reply(`בטח, קחו את הזמן 🤍\nשולחת לכם את הדמו לדפדוף בינתיים:\n${DEMO.link}\nאם תרצו לשאול משהו, אני כאן.`)
    if (SIZE.test(text)) return reply('הספר בגודל 22×22 ס״מ, בכריכה קשה.', { next: asked })
    if (PRINTED.test(text)) return reply('זה ספר מודפס בכריכה קשה, 22×22 ס״מ, שמגיע עד הבית. המחיר כולל גם את הגרסה הדיגיטלית.', { next: asked })
    if (OTHER_EVENTS_Q.test(text)) return reply('זה מתאים לכל אירוע: בר ובת מצווה, חתונה, יום הולדת ועוד 🤍', { next: asked })
    if (HOW_MANY.test(text)) return reply('אין מינימום. הספר מתעצב לפי מה שהאורחים כותבים, עם התמונות שהם מצרפים ותמונות שתעלו מהאירוע.', { next: asked })
    if (AT_EVENT.test(text)) return reply(`${TIMING_LINE}${lead.eventDate ? '' : '\nמתי האירוע?'}`, { next: 'date' })
    if (HOW.test(text)) return reply(priced || sawOffer ? HOW_AGAIN : `${HOW_AGAIN}\n${OFFER_PRICE}`, { next: priced ? null : sawOffer ? asked : 'price_offer' })
    if (SEE.test(text)) {
        if (!mitzvah || sampled) return reply(SAMPLE, { next: asked })
        if (name) return reply(`${coverWords(name)}\n\n${SAMPLE}`, { next: asked, photo: coverFor(name) })
        return reply(`${SAMPLE}\n\n${nameQuestion(mitzvah)} אכין לכם גם את הכריכה עם השם.`, { next: 'name' })
    }

    if (YES.test(words)) {
        if (priced) return close()
        if (asked === 'price_offer') return price()
    }
    if (words === 'לא') return reply('אין בעיה 🤍 אם תרצו לשאול משהו, אני כאן.')
    // The answer to «איך קוראים, ומתי?», in either half or both. The name gets its cover on this
    // turn. Also «מתי?» asked by an earlier opening, or by hand.
    const awaiting = ['details', 'name', 'date'].includes(asked) || dateAsked
    // Whoever already has the payment link is not walked back to the choice.
    const linked = said.some(line => /add-to-cart=|checkout-link/.test(line))
    // Unless the name is what was asked: «כמה עולה?» first, then «עידו».
    if (mitzvah && awaiting && (!linked || ['details', 'name'].includes(asked)) && !text.includes('?')) {
        const found = detailsIn(text, ['details', 'name'].includes(asked) ? asked : null)
        // A name is read only while the name is the open question: never off an answer to «מתי?».
        const naming = asked === 'details' || (asked === 'name' && !dateAsked)
        if (found.ambiguous && naming) {
            return reply(`רק לוודא: ${nameQuestion(mitzvah)} אם זה ${text.trim()}, כתבו לי את השם שוב.`, { next: 'name' })
        }
        const given = sampled || name || !naming ? null : found.name
        const dated = found.timed || found.ambiguous || (dateAsked && (DATED.test(text) || TIME_OR_NAME.test(words)))
        if (given) name = given
        if (given && (dated || state.dated)) {
            return reply(`${coverWords(given)}\n\n${HOW_TO_GET_IT}`, { next: 'option', photo: coverFor(given), dated: true })
        }
        if (given) return reply(`${coverWords(given)}\n\n${WHEN_QUESTION[mitzvah]}`, { next: 'date', photo: coverFor(given) })
        if (dated) {
            const opener = NOT_SET.test(text) ? 'אין בעיה 🙂' : 'מעולה 🙂'
            if (!name && naming) return reply(`${opener} ואיך קוראים ${CHILD[mitzvah].to}? אכין מיד את הכריכה עם השם.`, { next: 'name', dated: true })
            // Their cover went, or goes now (a name an earlier opening saved): on to the two ways.
            if (name && !linked && (sampled || state.shown !== true)) {
                const photo = sampled ? null : coverFor(name)
                return reply([photo ? coverWords(name) : opener, OPTIONS, DATE_FIT, WHICH_WAY].join('\n\n'), { next: 'option', photo, dated: true })
            }
        }
    }
    // Whoever the cover does not reach (another event, an earlier opening) keeps the earlier answer.
    const unset = dateAsked && NOT_SET.test(text)
    const timed = TIME_PHRASE.test(text) || (dateAsked && (DATED.test(text) || TIME_OR_NAME.test(words)))
    if (stands && !linked && dateAsked && !text.includes('?') && (unset || timed)) {
        const opener = unset ? 'אין בעיה 🙂' : 'מעולה 🙂'
        return priced || sawOffer
            ? reply([opener, OPTIONS, DATE_FIT, WHICH_WAY].join('\n\n'), { next: 'option', saidPrice: true })
            : reply([opener, said.some(line => line.includes(TIMING_LINE)) ? null : TIMING_LINE, OFFER_PRICE].filter(Boolean).join('\n\n'), { next: 'price_offer' })
    }
    if (asked === 'event') {
        const which = firstMessageKind(text)
        if (which === 'bar' || which === 'bat') {
            return reply(`מזל טוב! 🤍 ${detailsQuestion(which)}\nאכין לכם מיד את הכריכה עם השם.`, { next: 'details' })
        }
        if (eventTypeOf(text) || DATED.test(text)) return reply(['איזה כיף 🤍', howItWorks(name), OFFER_PRICE].join('\n\n'), { next: 'price_offer' })
    }
    if (DATED.test(text) && !QUESTION.test(text)) {
        return priced || sawOffer ? reply('מעולה 🙂 אם תרצו לשאול משהו, אני כאן.', { next: priced ? null : asked })
            : reply(`מעולה 🙂 ${OFFER_PRICE}`, { next: 'price_offer' })
    }
    if (String(text).trim() === '?') return reply('אני כאן 🤍 מה תרצו לדעת?', { next: asked })
    if (GREETING.test(words)) return reply(`היי 🤍 אני כאן. ${again || 'איך אפשר לעזור?'}`, { next: asked })
    if (onlyAck(words)) return reply('בשמחה 🤍 אם תרצו לשאול משהו, אני כאן.', { next: asked })
    // A few words that held no name, while the name is what was asked: ask it again.
    if (mitzvah && again && !sampled && !QUESTION.test(text) && words.split(' ').length <= 3) {
        return reply(`${again} אכין לכם מיד את הכריכה עם השם.`, { next: asked, miss: true })
    }

    return QUESTION.test(text)
        ? team(checking, 'שאלה שאין לה תשובה מוכנה', false, true)
        : team(`תודה 🤍 העברתי את זה ל${OWNER}.`, 'הודעה שאין לה תשובה מוכנה', false, true)
}
