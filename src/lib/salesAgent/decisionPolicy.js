// A model may phrase a sales response, but it must not invent the next
// move. This policy turns the current message and durable lead facts into
// one small, testable instruction before any provider is called.

import { PACKAGES, recordedEvent, ADDONS, CONCESSION, BUSINESS, DEMO, DEPOSIT, FREE_START, startsFree, proofLine, STANDS, PAGES_FACT, BLESSING_FACT, SIZE_FACT, SIZE_UPGRADE } from './catalog'
import { PRINT_IN_BOOK_REPLY, PRINT_REQUEST_REPLY } from '../onboarding'
import { asksPrice } from './selling'
import { eventTypeOf, EVENT_HE } from './eventType'
import { isCustomerDeferral, customerWillReturn, applyCustomerTiming } from './journeyMemory'
import * as mz from './mitzvah'
import { mitzvahKind } from './designSamplesCore'

// One bubble, two sentences, and a hard ceiling the model cannot talk
// past. 24.9, Lord: "הוא מספים, כותב ישר המון טקסט, יורה מידע". 420 chars
// let the model write a paragraph and call it a message; 260 is two
// real sentences plus a short question. The payment turn is the one
// place two bubbles are still built (a warm line, then the link).
export const TURN_LIMITS = Object.freeze({
    maxMessages: 1,
    maxChars: 260,
    maxQuestions: 1,
})

const KNOWN_FACT_FIELDS = Object.freeze([
    'name',
    'eventType',
    'eventDate',
    'celebrantName',
    'packageInterest',
])

function normalizedText(text) {
    return String(text || '').trim().toLowerCase()
}

// Each question is asked once in a chat (30.11: the event was asked in every
// reply). These recognise a question the bot already put.
const EVENT_ASK = /(?:לאיזה|איזה)\s+אירוע/
const DATE_ASK = /מתי\s+(?:האירוע|יום\s+ההולדת|בדיוק|הוא\s+מתקיים)|מה\s+התאריך|ומתי\s+בערך/
const PAY_ASK = /לשלוח\s+קישור\s+לתשלום/
// Someone asking how to order, or for the link. Owner, 3.12.2026: value first, but the
// door is always open, so these get the way to order at once (one book is sold).
const ORDER_REQUEST = /רוצ(?:ה|ים|ות)\s+להזמין|רוצ[הים]\s+לסגור|איך\s+משלמ|אפשר\s+לשלם|קישור.{0,12}תשלום|אקח\s+את|נלך\s+על|אפשר\s+להזמין|איך\s+מזמינ|איך\s+מתחיל|איך\s+(?:ממשיכ|מתקדמ)|מה\s+עכשיו|(?:שלח|תשלח|שלחו|תשלחו)(?:\s+לי)?(?:\s+את)?(?:\s+ה)?\s*(?:קישור|לינק)/
const ORDER_REQUEST_ALL = new RegExp(ORDER_REQUEST.source, 'g')
const isOrderRequest = text => ORDER_REQUEST.test(text)
// The one soft line at the end of a price answer: the door, not a push.
// 22.12.2026, the owner: no free book and no sample cover, the same soft door as the bar/bat mitzvah track.
const COVER_DOOR = mz.DOOR_LINE
const COVER_ASKED = /כשתרצו\s+להזמין,\s+כתבו\s+לי/
// 8.12.2026, the owner: everyone who writes may open a book free (catalog.startsFree). The first
// reply is the wording he approved; the same link and closing line follow a price when it was not sent yet.
const PRINT_LINE = 'כשתרצו אותו מודפס בכריכה קשה, כתבו לי.'
const freeBody = () => `אפשר לפתוח ספר ברכות בחינם ולהתחיל לאסוף ברכות כבר עכשיו, זה לוקח דקה:\n${FREE_START.link}\n${PRINT_LINE}`
const firstFree = () => `היי 😊 ${freeBody()}`
const freeStartDoor = () => `פותחים כאן, כבר עכשיו:\n${FREE_START.link}\n${PRINT_LINE}`
const FREE_LINK_SENT = /app\.weddingtales\.co\.il\/start/
export const freeLinkSent = lead => asked(lead, FREE_LINK_SENT)
// How many pages or blessings fit. Answered from the shop's own words (8.12.2026); it went to a person.
// 15.12.2026: «is it done before the event?», «how long ahead do I tell you?» (a lead asked exactly that, in other words, four times)
const MITZVAH_TIMING = /(?:לפני|אחרי|לאחר)\s+ה?(?:אירוע|תאריך|טקס|חגיגה|בר\s+מצו+ה|בת\s+מצו+ה)|כמה\s+זמן\s+(?:מראש|לפני)/
const NOT_UNDERSTOOD = /לא\s+הבנ(?:תי|ו|נו)|לא\s+ברור|לא\s+מבינ(?:ה|ים)/
const PAGES_QUESTION = /כמה\s+(?:עמודים|דפים|ברכות)|מספר\s+ה?(?:עמודים|דפים)|(?:מגבלת|הגבלת|תוספת)\s+(?:ה?עמודים|ה?דפים)|(?:הגבלה|מגבלה)\s+(?:על\s+|של\s+)?(?:מספר\s+)?ה?(?:עמודים|דפים|ברכות)|40.{0,15}100/
// Photos in one blessing, or how long it may be (9.12.2026; it went to a person).
// "לשלוח" is left out on purpose: "send me a few pictures" asks for a sample.
// The size and quality of the book (owner, 9.12.2026): answered in full, 30x30 included, only to
// whoever asks. "גודל התמונה" or "גודל האירוע" is not about the book.
const SIZE_QUESTION = /(?:גודל|גדלים|מידות|מידה|מימדים|ממדים)\s+(?:של\s+)?ה?(?:ספר|אלבום)|(?:מה|באיזה|איזה)\s+ה?(?:גודל|מידות|מידה)(?!\s+(?:של\s+)?ה?(?:תמונ|אירוע|קובץ|ברכ|שלט|מעמד|פוסטר))|כמה\s+גדול.{0,15}(?:ספר|אלבום)|(?:ספר|אלבום)\s+(?:יותר\s+)?גדול|להגדיל.{0,15}(?:ספר|אלבום)|(?<!\d)30\s*(?:x|×|\*|על)\s*30(?!\d)|סוג\s+ה?נייר|איכות\s+(?:ה?נייר|ה?דפוס|ההדפסה|הספר)|כרומו/
const BLESSING_QUESTION =/יותר\s+מתמונה|(?:להעלות|לצרף|להוסיף|לשים)\s+(?:כמה|שתי|שלוש|\d+)\s+תמונות|כמה\s+תמונות.{0,25}(?:(?:בכל|לכל)\s+|ל|ב)ברכה|(?:מגבלת|הגבלת|מגבלה|הגבלה).{0,20}(?:מילים|תווים|אותיות|אורך)|כמה\s+(?:מילים|תווים)\s+(?:אפשר|ניתן|מותר|נכנס|בברכה)|אורך\s+ה?ברכה/
// "רוצה שאפתח?" is a request to open a book, not to pay for one.
const OPEN_ASK = /רוצה\s+שאפתח|פותחים\s+את\s+הספר/
// Every way of asking to order or pay. For a free book they all end inside the book (8.12.2026).
const PAY_ROADS = new Set(['send_payment_link', 'clarify_package', 'confirm_checkout', 'handoff_own_print'])
const OPENED_ASK = /כבר\s+פתחתם\s+ספר\s+בחינם/
const OPENED_LINE = 'כבר פתחתם ספר בחינם? כתבו לי לפני התשלום, כדי שלא ייפתח ספר שני.'
// "I want to print it" from someone who has the free book. Printing a sign or at home is another
// question, a file of their own is print_only, and "when" or "how much" is answered first.
// Stands as a thing ("מעמדים", "מעמד לשלט", "ואת המעמד?"). The same word is also "the occasion".
const STANDS_QUESTION = /מעמדים|מעמד\s+(?:\S+\s+)?ל(?:ה)?(?:שלט|שולחן|ברקוד|qr)|(?:את\s+|יש\s+|ו)ה?מעמד\s*\?/i
// The add-on answer covers "is there / which / how much". When, how they look, "add them", and a
// lead who was told they are inside the price need a person.
const STANDS_DECLINED = /(?:לא|בלי)\s+(?:(?:צריך|צריכה|צריכים|רוצה|רוצים|מעוניינת|מעוניין|מעוניינים)\s+)?(?:את\s+)?ה?מעמד/
const STANDS_DETAIL = /מתי|מגיע|משלוח|נרא|תמונ|גודל|חומר|קיבל/
const STANDS_ASK = /כמה|(?<![א-ת])[והש]?עול(?:ה|ים|ות)(?![א-ת])|מחיר|עלות|(?<![א-ת])(?:יש|מה)(?![א-ת])|אילו|איזה|מדובר|כלול|כולל|אפשר/
// The whole message, or it is not an order: "סבבה", "כן הבנתי" and "רוצה לראות דוגמה" are not.
const STANDS_YES = /^(?:כן(?:[\s,]+(?:בבקשה|תוסיפו|תוסיף))?|(?:כן[\s,]+)?(?:תוסיפו|תוסיף|נוסיף|(?:(?:אני|אנחנו)\s+)?(?:רוצה|רוצים|מעוניינים|מעוניינת))(?:\s+(?:להוסיף|אותם|גם|את\s+זה))*)[\s!.]*$/
// Only the reply that ends this way offers to add them; a first reply carries the free link instead.
const STANDS_OFFERED = /כדי להוסיף אותם, כתבו לי/
const STANDS_TOTAL = /ביחד|סה["״']?כ|בסך\s+הכ|סך\s+הכל/
const STANDS_PROMISED = /מעמדים\s+מוכנים|כולל(?:ת)?[^.!?\n]{0,30}מעמד|עם\s+מעמדים/
const STANDS_WANT = /רוצה|רוצים|מעוניינ|תוסיפ|תוסיף|אקח|ניקח|נקח|מזמינ/
function standsIntent(value, lead) {
    if (mz.isMitzvahLead(lead, value)) {
        if (!STANDS_QUESTION.test(value) || STANDS_DECLINED.test(value)) return null
        return STANDS_DETAIL.test(value) ? 'needs_verified_answer' : 'stands_question'
    }
    const offered = STANDS_OFFERED.test(lastAssistantText(lead))
    if (offered && STANDS_YES.test(value)) return 'stands_add'
    if (offered && STANDS_TOTAL.test(value)) return 'stands_question'
    if (!STANDS_QUESTION.test(value) || STANDS_DECLINED.test(value)) return null
    // A birthday is written from home through a link: a person decides about table stands there.
    if (recordedEvent(lead?.eventType, eventTypeOf(value)) === 'birthday') return 'needs_verified_answer'
    if (assistantTexts(lead).some(text => STANDS_PROMISED.test(text)) || STANDS_DETAIL.test(value)) return 'needs_verified_answer'
    if (!STANDS_ASK.test(value)) return STANDS_WANT.test(value) ? 'stands_add' : 'needs_verified_answer'
    return 'stands_question'
}
const PRINT_OWN = /(?:רוצ(?:ה|ים|ות)|אשמח|נשמח|אפשר|מעוניינ(?:ת|ים|ות)?|בואו|יאללה)\s+(?:כבר\s+|גם\s+)?להדפיס|איך\s+מדפיסים|להדפיס\s+את\s+(?:ה)?ספר|^להדפיס[\s!.]*$/
const PRINT_OTHER = /לא\s+(?:רוצ|צריכ|מעוניינ)|שלט|qr|קובץ|לבד|בבית|בעצמ|מתי|כמה/
// Someone who opened one on the site never got the link in this chat, and says so.
const SAYS_OPENED = /פתח(?:תי|נו)/
function asksToPrintOwnBook(value, lead) {
    if (!asked(lead, FREE_LINK_SENT) && !asked(lead, OPENED_ASK) && !SAYS_OPENED.test(value)) return false
    if (OPENED_ASK.test(lastAssistantText(lead)) && /^(?:כן[\s,.!]*)?(?:כבר\s+)?(?:פתחתי|פתחנו)|^כן[\s!.]*$/.test(value)) return true
    return PRINT_OWN.test(value) && !PRINT_OTHER.test(value)
}
// A time, not a topic: "משנה" and "ראשון" alone are not one.
const TIME_WORDS = /(?:^|[\s,])(?:ב|ו|ל)?(?:עוד\s+)?(?:חצי\s+שנה|שנה|שנתיים|חודשיים|חודשים|חודש|שבועיים|שבועות|שבוע|ימים|מחר|ינואר|פברואר|מרץ|מרס|אפריל|מאי|יוני|יולי|אוגוסט|ספטמבר|אוקטובר|נובמבר|דצמבר|קיץ|חורף|אביב|סתיו|פסח|סוכות|חנוכה|שבועות)(?=$|[\s,.!])|\d{1,2}[./]\d{1,2}/
function asked(lead, pattern) {
    return assistantTexts(lead).some(text => pattern.test(text))
}

// The way to pay is a link, and since 22.11 the first link on that way is
// the sales page itself (name the book there, then checkout). A model line
// carrying either one, outside a turn where the customer chose a package,
// is a payment link nobody authorised and is replaced by the policy's own.
// The sales-page pattern is the bare origin only: the demo and every other
// page keep their own paths. (A test pins it to SALES_LINKS.page.)
const SALES_PAGE_URL = /(?<![\w.-])(?:https?:\/\/)?(?:www\.)?weddingtales\.co\.il\/?(?![\w/?=&%#-])/i
export function hasCheckoutLink(text) {
    const value = String(text || '')
    return /https?:\/\/\S*checkout/i.test(value) || SALES_PAGE_URL.test(value)
}

function hasCheckoutFriction(text) {
    const value = normalizedText(text)
    return /(לא\s+הצלח|לא\s+עובד|נתקע|בעיה|תקלה).{0,30}(תשלום|לשלם|קישור|הזמנה)|(תשלום|לשלם|קישור).{0,30}(לא\s+עובד|בעיה|תקלה|נתקע)/.test(value)
}

// A package mentioned by the model (or inferred from a funnel stage) is
// not a customer choice. Keep checkout tied to an explicit customer turn.
function ambiguousOrWithdrawnPackage(text) {
    const value = normalizedText(text)
    return (/דיגיטל/.test(value) && /מודפס/.test(value))
        || /(?:לא\s+|מתלבט|במקום).{0,45}(?:מודפס|דיגיטל)/.test(value)
}

function explicitPackageChoice(text) {
    const value = normalizedText(text)
    if (ambiguousOrWithdrawnPackage(value)) return null
    const linkRequest = /(?:שלח|אפשר|צריך).{0,14}(?:קישור|לינק).{0,12}(?:לתשלום|להזמנה)/.test(value)
    if (/^(?:כמה|מה|האם|איך)|אבל|לפני|אם\s|לא\s+רוצה|מתלבט|אולי/.test(value) || (value.includes('?') && !linkRequest)) return null
    if (!linkRequest && !/^(?:ספר\s+)?(?:דיגיטלי|מודפס)[\s!.]*$|(?:רוצה\s+להזמין|רוצה\s+(?:את\s+)?(?:הספר\s+)?|אקח\s+|נלך\s+על\s+|בחרתי\s+|בעצם\s+)/.test(value)) return null
    const digital = /דיגיטל/.test(value)
    const printed = /מודפס/.test(value)
    return digital !== printed ? (digital ? 'digital' : 'printed') : null
}

// The digital-only book is no longer sold (23.11). A customer's latest explicit
// wish for it is 'no confirmed package' (the policy then explains there is one
// book, digital included), and it also stops an older printed choice from
// being sent as if it were the latest.
function confirmedPackageId(lead, incomingText) {
    // One book is sold, so a plain yes to "לשלוח קישור לתשלום?" chooses it.
    if (PACKAGES.length === 1 && isAffirmative(incomingText) && PAY_ASK.test(lastAssistantRequest(lead))) return PACKAGES[0].id
    const current = explicitPackageChoice(incomingText)
    if (current === 'digital') return null
    if (current) return current
    if (ambiguousOrWithdrawnPackage(incomingText)) return null
    const turns = Array.isArray(lead?.turns) ? lead.turns : []
    for (let i = turns.length - 1; i >= 0; i -= 1) {
        if (turns[i]?.role !== 'user') continue
        if (ambiguousOrWithdrawnPackage(turns[i].text)) return null
        const selected = explicitPackageChoice(turns[i].text)
        if (selected === 'digital') return null
        if (selected) return selected
    }
    // One book is sold: someone asking to order it, or for the link, has chosen it, unless
    // their own words earlier (digital only, a withdrawal) say otherwise (returned above).
    return PACKAGES.length === 1 && isOrderRequest(normalizedText(incomingText)) ? PACKAGES[0].id : null
}

function needsQuantityScope(text, lead) {
    const value = normalizedText(text)
    if (!/(?:[2-9]|שני|שתי|שניים|כמה)\s*ספרים/.test(value)) return false
    const context = [value, ...(lead?.turns || []).filter(t => t?.role === 'user').slice(-4).map(t => normalizedText(t.text))].join(' ')
    return !/עותקים|אותו\s+ספר|ספר\s+נפרד|ספרים\s+נפרדים|שני\s+אירועים/.test(context)
}

// Since 22.11 the printed book is a 90 ₪ deposit today and 600 ₪ at print
// approval, with a full refund until that approval. So "מקדמה" and "do I
// pay everything upfront" are ordinary sales questions with an answer in
// the catalog, and no longer go to a human. What stays with a person:
// a refund/cancellation POLICY question, cancelling an order that already
// exists, and anything about a refund AFTER the approval, the shipping or
// the event - the catalog only knows the period before print approval.
const UNVERIFIED_POLICY = /(?:מדיניות|תנאי|דמי|עמלת|קנס)\s+(?:ה)?(?:ביטול|החזר)|(?:לבטל|ביטול)\s+(?:את\s+)?(?:ה)?(?:הזמנה|תשלום|רכישה)|(?:ביטול|לבטל|החזר).{0,40}(?:אחרי|לאחר|נשלח|משלוח|הגיע)|(?:אחרי|לאחר).{0,30}(?:ביטול|לבטל|החזר)/
const AUTHENTIC_PROOF = /(?:דוגמ|תמונ|ספר).{0,20}אמיתי|לא\s*ai\b|לא\s+בינה\s+מלאכותית/i
const PROOF_REQUEST = /לראות.{0,24}(?:דוגמ|תמונ|ספר)|(?:תשלח|שלח|אפשר).{0,24}(?:דוגמ|תמונ)|דוגמ.{0,20}לפני|איך\s+זה\s+נראה/

// Did the bot already state the catalog prices in its last two turns? A
// customer who then merely MENTIONS price ("חשבתי שהצעת מחיר הנחה") is
// not asking for the list again. On 19.9 the enforcer replaced a warm
// model reply with the bare price line twice in a row for exactly that
// sentence, and the customer answered "כן כן אני רואה".
export function pricesRecentlyStated(lead = {}) {
    const turns = Array.isArray(lead?.turns) ? lead.turns : []
    const recent = turns.filter(t => t?.role === 'assistant').slice(-2)
    return recent.some(t => hasOnlyCurrentCatalogPrices(String(t?.text || '')))
}

// "אני אעביר לך 190" is someone paying. Left to the model it could end in a
// bare "בטח.", because a repeated pay question is removed from its reply (1.12).
const PAY_STATEMENT = /(?<![א-ת])(?<!לא\s)(?:אעביר|יעביר|נעביר|אשלם|ישלם|נשלם)(?![א-ת])(?:\s+\S+){0,2}?\s+(?:את\s+)?(?:ה[-־\s]?)?(?:1?90|מקדמה)/

function isPayStatement(text) {
    const value = normalizedText(text)
    return PAY_STATEMENT.test(value) && !isQuestion(value)
}

const BY_HAND = /בכתב\s+יד|לכתוב\s+ביד|ספר\s+אורחים\s+(?:רגיל|פיזי|קלאסי)|ספר\s+(?:אורחים\s+)?ריק/
const SOME_GUESTS = /סבא|סבתא|מבוגר|(?<![א-ת])(?:דתי|דצי)|שבת|בלי\s+(?:ה)?(?:סמארט?פונים|טלפונים|פלאפונים)/
const ASKS_IF_BOT = /(?<![א-ת])(?:אתה|את|אתם|זה)\s+(?:בוט|רובוט|בן\s+אדם|אדם\s+אמיתי|אנושי)(?![א-ת])|מדבר(?:ת|ים)?\s+(?:עם\s+)?(?:בוט|רובוט|מחשב)(?![א-ת])/
const HAND_LINE = 'אין אצלנו כתיבה ביד. כותבים מהטלפון, גם מהבית לפני האירוע או אחריו, ומי שלא מסתדר, בן משפחה כותב בשבילו ומצרף תמונה.'
const COMMITS = /אסגור|סוגר|נסגור|סגרנו|אעביר|יעביר|אשלם|נשלם/
const PRICE_TALK_LINE = 'על המחיר אני מעבירה לצוות, וחוזרים אליכם כאן.'
// A sum that is not ours, said about what they would pay: agreeing to it is not the bot's to do.
const NAMED_SUM = /(?<!\d)(\d{3,4})\s*(?:₪|ש["״]?ח|שקל)|(?:נלך\s+על|סגור\s+על|אעביר(?:\s+לך)?|יעביר(?:\s+לך)?)\s+(\d{3,4})(?!\d)/
function namesAnotherSum(text) {
    const found = NAMED_SUM.exec(normalizedText(text))
    return !!found && Number(found[1] || found[2]) !== mz.MITZVAH_PRICE
}

export function detectSalesIntent(text = '', lead = null) {
    const value = normalizedText(text)

    // Terminal intent comes before generic phrases such as "דיברתי עם בן
    // אדם". A polite no is a closed loop, not a human-handoff request.
    if (/ויתר|לוותר|מוותר|החלטנו\s+שלא|לא\s+רלוונט|לא\s+מעוניי[נן]|תפסיק(?:ו|י)?\s+(?:לשלוח|להציק)|אל\s+תשלח(?:ו|י)?\s+(?:לי\s+)?(?:יותר|עוד)|לא\s+מתאים\s+לנו|ירדנו\s+מזה|^לא\s+תודה[\s!.]*$|לא\s+מה\s+ש(?:אני|אנחנו)\s+מחפש/.test(value)) return 'negative_exit'
    // A guest book to write in by hand is a different product (30.9, שלומית:
    // "מעדיפה שייכתבו בכתב יד… צריכה רק את הספר שהאורחים ייכתבו לה"). Three
    // closes in a row did not change that. One honest line, and let go.
    // Writing by hand raised as a worry about some of the guests, or about a religious event, is
    // not a wish for another product (14.12).
    if (BY_HAND.test(value)) return SOME_GUESTS.test(value) ? 'hand_writing_doubt' : 'not_our_product'
    if (isCustomerDeferral(value) && /תתקשר|להתקשר|שיחת\s+טלפון|אפשר\s+לדבר/.test(value)) return 'defer_request'
    // A 690 ₪ decision made by parents in Israel is often made on the
    // phone. Until 1.10 the bot refused every mention of a call; now a
    // request for one is the warmest lead there is, and it goes to Bar.
    // «אתה בן אדם?» asks who is answering and asks for nobody: the prompt tells the model to say what it is.
    if (/תתקשר|להתקשר|תתקשרו|שיחת\s+טלפון|אפשר\s+לדבר|לדבר\s+עם|נציג|בן\s+אדם|מישהו\s+אמיתי|טלפון\s+שלכם|מספר\s+טלפון/.test(value.replace(ASKS_IF_BOT, ' '))) return 'call_request'

    // Checkout trouble has to beat both the word "מחיר" and a second
    // payment-link send. The useful move is diagnosis, not another pitch.
    if (hasCheckoutFriction(value)) return 'payment_intent'
    // Buying interest does not cancel a condition in the same sentence.
    if (UNVERIFIED_POLICY.test(value) || AUTHENTIC_PROOF.test(value)) return 'needs_verified_answer'
    const stands = standsIntent(value, lead)
    if (stands) return stands
    if (BLESSING_QUESTION.test(value)) return 'blessing_limits'
    if (SIZE_QUESTION.test(value)) return 'book_size'
    if (PAGES_QUESTION.test(value)) return 'pages'
    if (/אותו\s+ספר.{0,25}ספר\s+נפרד/.test(lastAssistantText(lead))
        && /נפרד|אירועים\s+שונים|שני\s+אירועים/.test(value)) return 'needs_verified_answer'
    if (PROOF_REQUEST.test(value)) return 'demo'
    if (lead && lead.isNew !== true && isSignOff(value)) return 'sign_off'
    const asksAlongsideDeferral = asksPrice(value) || /איך\s+(?:זה\s+עובד|עובד\s+ה?ספר)|מה\s+(?:מקבלים|כלול)|איך\s+האורחים|מתי.{0,12}(?:מגיע|מוכן)|האם/.test(value)
    if (isCustomerDeferral(value) && !asksAlongsideDeferral) return 'defer_request'
    if (explicitPackageChoice(value) && /איזה\s+ספר\s+תרצו/.test(lastAssistantText(lead))) return 'payment_intent'
    if (isOrderRequest(value) || isPayStatement(value)) {
        // Answer a condition/question in THIS turn before looking up a
        // package from history. “I want to order, but when does it arrive?”
        // is not permission to skip the delivery question. The order request
        // itself ("איך מזמינים", "מה עכשיו") is not such a question.
        const rest = value.replace(ORDER_REQUEST_ALL, ' ')
        if (/אבל|בתנאי|תלוי|לפני|קודם|(?:^|[\s,:])(?:כמה|מה|מתי|האם|למה)\s|איך\s+/.test(rest)) return 'question_before_checkout'
        return 'payment_intent'
    }

    // The button text of the Facebook/Instagram ad. It is not a question,
    // it is a click. On a lead who already got the opening it means "I
    // pressed the button again" (21.9: two clicks, four minutes apart, and
    // the bot re-sent the opening in its own words). The deterministic
    // answer is tapAgainMessage.
    if (isAdCta(value) && lead && lead.isNew !== true && (lead.turnCount > 0 || (Array.isArray(lead.turns) && lead.turns.length > 0))) return 'ad_cta_repeat'

    // "I have a file, just print it" is not a product we sell, and on 22.9
    // the model quoted the full package price for it as if it were. A
    // person from the team has to price that, so it is a handoff.
    if (asksToPrintOwnBook(value, lead)) return 'print_own_book'
    if (/רק\s+(?:רוצה\s+)?להדפיס|יש\s+ל[ינ]ו?\s+(?:כבר\s+)?קובץ|קובץ\s+מוכן|להדפיס\s+(?:לי\s+)?קובץ|הדפסה\s+בלבד|רק\s+הדפסה/.test(value)) return 'print_only'

    // asksPrice carries the full "how much" vocabulary ("כמה זה יוצא",
    // "כמה כסף", "how much"); the regex keeps the broader topic words.
    // The two must agree or the dodge-guard repairs a reply the enforcer
    // then throws away.
    // An explicit "how much" is always a price question. A bare topic word
    // ("מחיר", "חבילות") counts only while the prices have not just been
    // given - otherwise it is conversation about the price, not a request.
    if (asksPrice(value) || /^כמה[\s?!.]*$/.test(value)) return 'price'
    if (/מחיר|כמה.{0,12}עולה|עלות|חבילות|טווח\s+מחירים/.test(value) && !pricesRecentlyStated(lead)) return 'price'
    if (/דוגמ|תמונה|תמונות|סרטון|וידאו|לראות.{0,18}(ספר|איך|מוצר)|איך\s+זה\s+נראה/.test(value)) return 'demo'
    if (/יקר|להתייעץ|לחשוב|אחשוב|נדבר\s+על\s+זה|רחוק|לא\s+בטוח|מתלבט|תקציב/.test(value) && !isGuestWorry(value)) return 'objection'
    if (/וואו|מדהים|אהבתי|נראה.{0,8}אש|מושלם|יפה\s+ממש|זה\s+בדיוק|נשמע\s+(?:טוב|מעולה|מצוין)/.test(value)) return 'positive_signal'
    // "כן", "סבבה", "יאללה" on its own. What it means depends on what we
    // asked last; nextAction reads the previous bot line for that.
    if (isAffirmative(value)) return 'affirmative'
    // The bar/bat mitzvah track (15.12.2026): a question about timing, or «I did not understand», is answered
    // with the steps, not with the price (nextAction: explain_how).
    if (lead && mz.isMitzvahLead(lead, value)) {
        if (isQuestion(value) && MITZVAH_TIMING.test(value)) return 'timing'
        if (NOT_UNDERSTOOD.test(value)) return 'confused'
    }
    if (/איך\s+(?:זה\s+עובד|עובד\s+ה?ספר)|מה\s+מקבלים|איך\s+האורחים|איך\s+מתחילים/.test(value)) return 'process'
    // "בר מצווה", "חתונה בפברואר": the answer to the one question the
    // opening asked. Until 29.9 the model answered it with another
    // explanation and another question, and the customer left. Now it
    // is the moment the offer goes out.
    if (lead && lead.isNew !== true && !lead.eventDate && DATE_ASK.test(lastAssistantText(lead))
        && TIME_WORDS.test(value) && !isQuestion(value)) return 'date_answer'
    if (eventTypeOf(value) && !lead?.eventType && !isQuestion(value)) return 'event_answer'
    return 'general'
}

function isQuestion(text) {
    return /\?|^(?:איך|מה|כמה|האם|אפשר|למה|מתי|יש\s+מצב|יש\s+אפשרות)\b|\s(?:איך|האם|אפשר|יש\s+מצב)\s/.test(normalizedText(text))
}

// "תשלחו" and its forms are a yes to "לשלוח קישור לתשלום?" (30.11: they got no link).
const AFFIRMATIVE = /^(?:כן|כן\s+כן|כן\s+בבקשה|כן\s+תודה|אוקיי|אוקי|אוקיי\s+תודה|ok|okay|yes|sure|סבבה|בסדר|יאללה|קדימה|מתאים|מתאים\s+לי|בטח|אשמח|כן\s+אשמח|אשמח\s+לקישור|(?:כן\s+)?תשלחו?(?:\s+לי)?|נשמע\s+טוב|למה\s+לא|בואי|בוא|יאללה\s+בוא|👍|🙏|👌|💪)[\s!.,🙂😊👍🙏]*$/u
export function isAffirmative(text) {
    const value = normalizedText(text)
    return value.length <= 24 && AFFIRMATIVE.test(value)
}

const AD_CTA = /אפשר\s+לקבל\s+מידע\s+נוסף|هل\s+يمكنني\s+الحصول\s+على\s+مزيد|can\s+i\s+get\s+more\s+info|более\s+подробн|можно\s+(?:получить\s+)?больше\s+информации/i
export function isAdCta(text) {
    return AD_CTA.test(normalizedText(text))
}

function knownFacts(lead) {
    const facts = KNOWN_FACT_FIELDS.filter(field => {
        const value = lead?.[field]
        return value !== undefined && value !== null && String(value).trim() !== ''
    })
    if (!facts.includes('packageInterest') && lead?.package_interest) facts.push('packageInterest')
    return facts
}

function qualificationTarget(lead = {}) {
    if (!lead.eventType && !lead.eventDate) return 'eventTypeAndDate'
    if (!lead.eventType) return 'eventType'
    if (!lead.eventDate) return 'eventDate'
    return null
}

function openingFields(lead = {}) {
    const blocked = lead.isNew !== true
        || lead.hasPriorConversation === true
        || lead.human === true
        || lead.paymentVerified === true
        || ['handoff', 'closed_won', 'closed_lost'].includes(lead.stage)
    return {
        openingBundleRequired: !blocked,
        qualificationTarget: blocked ? null : qualificationTarget(lead),
    }
}

function paymentLinkWasSent(lead) {
    return Boolean(
        lead?.paymentLinkSentAt
        || lead?.checkoutLinkSentAt
        || lead?.checkoutUrlSentAt
        || lead?.paymentLinkSent === true,
    )
}

function explicitlyRequestsPaymentLink(text) {
    return /(שלח|תשלח|אפשר|צריך).{0,18}(קישור|לינק)|(קישור|לינק).{0,12}(שוב|מחדש)/.test(normalizedText(text))
}

// ── What the conversation already contains ──────────────────────────

function assistantTexts(lead) {
    const turns = Array.isArray(lead?.turns) ? lead.turns : []
    return turns.filter(t => t?.role === 'assistant').map(t => String(t?.text || ''))
}

function lastAssistantText(lead) {
    const texts = assistantTexts(lead)
    return texts.length ? texts[texts.length - 1] : ''
}

function lastAssistantRequest(lead) {
    const text = lastAssistantText(lead).replace(/https?:\/\/\S+/g, '[link]')
    const sentences = text.match(/[^.!?]+[.!?]?/g) || []
    return sentences.filter(sentence => sentence.trim().endsWith('?')).at(-1)?.trim()
        || sentences.at(-1)?.trim() || ''
}

// Both catalog prices went out at some point in this chat (opening
// pricing sheet excluded: that is an image the bot cannot read back).
export function pricesStated(lead = {}) {
    if (['offer_sent', 'objection', 'commit_later', 'ready_to_pay'].includes(lead?.stage)) return true
    // The total plus how it is paid: the deposit (690 / 90 / 600), or "only when the book is ready".
    const printed = PACKAGES.find(p => p.id === 'printed')?.price
    // The deposit must stand alone: "90" is also inside "690".
    const depositAlone = new RegExp(`(?<!\\d)${DEPOSIT.amount}(?!\\d)`)
    return assistantTexts(lead).some(t => t.includes(String(printed))
        && (depositAlone.test(t) || /ומשלמים\s+(?:עליו\s+)?רק\s+כש/.test(t)))
}

// The one concession goes out once per conversation, whatever the model
// or the follow-up ladder would like.
export function concessionOffered(lead = {}) {
    return assistantTexts(lead).some(t => /במתנה/.test(t))
}

// Simple quantity questions ("2 ספרים", "עותק נוסף") keep the model: the
// arithmetic is allowed and validated. A plain "כמה עולה" is answered
// by the catalog itself.
function plainPriceQuestion(text) {
    return !/\b[2-9]\b|שני|שתי|שניים|עותק|נוסף|עוד\s+ספר|ספרים|שדרוג|לשדרג|פוסטר|אקספרס|משלוח/.test(normalizedText(text))
}

// "תודה לך" after the bot closed the loop. On 30.9 it got "רגע, אני בודק
// ומיד חוזר אלייך" - the generic fallback - from a bot that had just said
// goodbye. Silence is the right answer to a courtesy.
const COURTESY = /^(?:תודה|תודה לך|תודה רבה|תודה בכל מקרה|בסדר|אוקיי|אוקי|סבבה|יום טוב|ערב טוב|לילה טוב|בוקר טוב|שבוע טוב|שבת שלום|יום נעים|להתראות|ביי|בהצלחה)[\s!.🙏🙂😊❤️]*$/u
export function isCourtesy(text) {
    return COURTESY.test(normalizedText(text))
}
// A message that only acknowledges: yes, thanks, done, lovely. No question, no figure, no new fact.
const ACK_ONLY = /^(?:(?:תודה\s+רבה|תודה\s+לך|תודה|כן|בטח|בהחלט|הצלחתי|הצלחנו|קיבלתי|קיבלנו|פתחתי|פתחנו|נפתח|מעולה|אחלה|סבבה|אוקיי|אוקי|בסדר|ממש\s+יפה|יפה|מהמם|מדהים|👍|🙏|🙂|😊|❤️)[\s,!.]*)+$/u
// A bare "כן" or "סבבה" answers something ("כדי להוסיף אותם, כתבו לי"), so it is not here: an
// acknowledgment has thanks, a done or a compliment in it.
const ACK_WARMTH = /תודה|הצלחתי|הצלחנו|קיבלתי|קיבלנו|פתחתי|פתחנו|נפתח|מעולה|אחלה|יפה|מהמם|מדהים|👍|🙏|🙂|😊|❤️/u
export function isAckOnly(text) {
    const value = normalizedText(text)
    return value.length <= 40 && ACK_ONLY.test(value) && ACK_WARMTH.test(value)
}
// 13.12: "אה אוקיי" after an explanation got the same explanation again. A bare "I see" is
// silence, unless what we last said asked or offered something it could be answering.
const UNDERSTOOD = /^(?:(?:אה+|אוקיי|אוקי|או קיי|הבנתי)(?![א-ת])[\s,!.🙏🙂😊❤️]*)+$/u
const WE_ASKED = /\?|כתבו|שלחו|אשלח|נשלח|אכין|נכין|אעצב|נעצב|רוצים|אם תרצ/
export function isUnderstood(text) {
    const value = normalizedText(text)
    return value.length <= 30 && UNDERSTOOD.test(value)
}
// Everything we said since the lead last wrote: an answer is stored one turn per bubble.
function ourLastAnswer(lead) {
    const turns = lead?.turns || []
    let from = turns.length
    while (from > 0 && turns[from - 1]?.role === 'assistant') from -= 1
    return turns.slice(from).map(turn => String(turn.text || '')).join('\n')
}

// What the bot says to an acknowledgment. The value step is said once; after it, or after a goodbye, nothing.
export const ACK_LINE = 'בשמחה 🙂'
export const ACK_VALUE_STEP = 'בשמחה 🙂 ברגע שהספר פתוח, הצעד שהכי עוזר הוא לשלוח את הקישור לאורחים שבתוכו לכמה מהמשפחה והחברים, ולכתוב גם ברכה ראשונה בעצמכם כדי לראות איך זה נראה.'
const isOurAckLine = text => text === ACK_LINE || text === ACK_VALUE_STEP

// Someone wrapping up ("מחר בבוקר נדבר"). The owner, 30.11: say "בסדר גמור,
// ערב טוב" and leave it there, no praise, push or question.
// "Talk" alone is no goodbye ("בוא נדבר", "עם מי מדברים"): it needs a later time.
const TALK = String.raw`(?<![א-ת])(?:נדבר|מדברים|נשוחח)(?![א-ת])`
const LATER_TIME = String.raw`(?<![א-ת])(?:מחר|בבוקר|בצהריים|בערב|בלילה|אחר\s+כך|אח"כ|בהמשך|בשבוע|אחרי\s+\S+|ביום\s+\S+)(?![א-ת])`
const SIGN_OFF = new RegExp([
    String.raw`(?<![א-ת])(?:נהיה\s+בקשר|אעדכן|נעדכן)(?![א-ת])`,
    `${LATER_TIME}.{0,16}${TALK}`,
    `${TALK}.{0,16}${LATER_TIME}`,
    String.raw`(?<![א-ת])מחר.{0,24}(?:נבחר|יבחר|תבחר|נחליט|יחליט|תחליט)`,
].join('|'))
// Money, a link, a price or a call in the same breath is a request, not a goodbye.
const NOT_A_SIGN_OFF = /1?90|מקדמה|תשלום|לשלם|אשלם|ישלם|אעביר|יעביר|קישור|לינק|מחיר|טלפון|להתקשר|תתקשר/
export function isSignOff(text) {
    const value = normalizedText(text)
    return value.length <= 60 && !isQuestion(value) && !NOT_A_SIGN_OFF.test(value) && SIGN_OFF.test(value)
}

// A thanks hours later is someone coming back to the chat, not leaving it.
const GOODBYE_WINDOW_MS = 3 * 3_600_000
function justSpoke(lead, now = Date.now()) {
    const last = [...(lead?.turns || [])].reverse().find(turn => turn?.role === 'assistant')
    return !last?.at || now - Number(last.at) < GOODBYE_WINDOW_MS
}
// The fixed line, or the same goodbye as the model words it.
const CLOSE_LINE = /^בסדר גמור(?:, [א-ת ]{3,12})?\s*(?:😊|🙂|\.)?$/u
function greetingNow(now = new Date()) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jerusalem', hour: '2-digit', hourCycle: 'h23', weekday: 'short' })
        .formatToParts(now).map(part => [part.type, part.value]))
    const hour = Number(parts.hour)
    if ((parts.weekday === 'Fri' && hour >= 14) || (parts.weekday === 'Sat' && hour < 19)) return 'שבת שלום'
    if (hour >= 5 && hour < 12) return 'יום נעים'
    if (hour >= 12 && hour < 17) return 'יום טוב'
    return hour >= 17 && hour < 21 ? 'ערב טוב' : 'לילה טוב'
}

function nextAction(intent, lead, incomingText) {
    if (intent === 'sign_off') return 'sign_off'
    if (intent === 'negative_exit') return 'close_lost'
    if (intent === 'not_our_product') return 'close_lost'
    if (intent === 'call_request') return 'offer_call'
    if (intent === 'hand_writing_doubt') return 'answer_handwriting'
    if (intent === 'needs_verified_answer') return 'handoff_question'
    if (intent === 'defer_request') return 'respect_timing'
    if (intent === 'question_before_checkout') return 'answer'
    if (intent === 'payment_intent') {
        if (hasCheckoutFriction(incomingText)) return 'diagnose_checkout'
        if (!confirmedPackageId(lead, incomingText)) return 'clarify_package'
        return paymentLinkWasSent(lead) && !explicitlyRequestsPaymentLink(incomingText)
            ? 'diagnose_checkout'
            : 'send_payment_link'
    }
    if (intent === 'ad_cta_repeat') return 'send_demo'
    if (intent === 'print_only') return 'handoff_print'
    if (intent === 'print_own_book') return 'handoff_own_print'
    if (intent === 'stands_question') return 'answer_stands'
    if (intent === 'pages') return 'answer_pages'
    if (intent === 'blessing_limits') return 'answer_blessing'
    if (intent === 'book_size') return 'answer_size'
    if (intent === 'stands_add') return 'handoff_stands'
    if (intent === 'price') {
        if (needsQuantityScope(incomingText, lead)) return 'clarify_quantity'
        if (/ספר\s+נפרד|ספרים\s+נפרדים|שני\s+אירועים/.test(normalizedText(incomingText))) return 'handoff_question'
        return plainPriceQuestion(incomingText) ? 'quote_price' : 'answer'
    }
    if (['process', 'timing', 'confused'].includes(intent) && lead && mz.isMitzvahLead(lead, incomingText)) return 'explain_how'
    if (intent === 'process') return 'answer'
    if (intent === 'demo') return 'show_proof'
    if (intent === 'event_answer') return 'show_workflow'
    if (intent === 'date_answer') return 'offer_open'
    // A yes answers the last request. Prices/stage alone never authorize
    // checkout, and opening a book is not selecting its printed package.
    if (intent === 'affirmative') {
        const previous = lastAssistantRequest(lead)
        if (PROOF_REQUEST.test(previous) || /(?:רוצה|תרצו|תרצי|תרצה).{0,18}(?:דוגמ|תמונ)/.test(previous)) return 'show_proof'
        if (/(?:רוצה|תרצו|תרצי|תרצה|שאשלח|לשלוח).{0,35}(?:קישור|לינק).{0,16}(?:לתשלום|להזמנה)|(?:רוצה|תרצו).{0,12}לשלם\s+עכשיו/.test(previous)) {
            return confirmedPackageId(lead, incomingText) ? 'send_payment_link' : 'clarify_package'
        }
        if (OPEN_ASK.test(previous)) {
            return confirmedPackageId(lead, incomingText) ? 'confirm_checkout' : 'clarify_package'
        }
        return 'answer_then_qualify'
    }
    if (intent === 'positive_signal') {
        return 'answer_then_qualify'
    }
    if (intent === 'objection') return 'handle_objection'
    // The event is known and the offer never went out: a statement (not a
    // question) from the customer is the opening to make it. A question
    // is answered by the model first; the close follows next turn.
    if (intent === 'general'
        && lead?.eventType
        && !pricesStated(lead)
        && !assistantTexts(lead).some(text => text.includes(DEMO.link) || text.includes(DEMO.birthdayLink))
        && !isQuestion(incomingText)
        && !isGuestWorry(incomingText)
        && ['new', 'opening_completed', 'engaged', undefined, null, ''].includes(lead?.stage)) {
        return 'show_workflow'
    }
    return 'answer_then_qualify'
}

export function decideSalesTurn({ lead = {}, incomingText = '', isExistingCustomer = false, pausedForHuman = null, todayISO = null } = {}) {
    const facts = knownFacts(lead)
    const base = {
        ...TURN_LIMITS,
        knownFacts: facts,
        forbiddenRepeats: [...facts],
        todayISO: todayISO || isoTodayInIsrael(),
        ...openingFields(lead),
    }

    if (isExistingCustomer) {
        return {
            ...base,
            openingBundleRequired: false,
            qualificationTarget: null,
            conversationKind: 'customer',
            intent: 'support',
            nextBestAction: 'route_existing_customer',
            modelEligible: false,
        }
    }

    // The raw flags are the legacy check. A caller that knows whether the
    // 48h handoff pause is still running (isPausedForHuman) passes it in;
    // otherwise a lead handed off once would stay mute forever even after
    // the documented expiry.
    const paused = pausedForHuman === null
        ? (lead?.human === true || lead?.stage === 'handoff')
        : pausedForHuman === true
    if (paused) {
        return {
            ...base,
            openingBundleRequired: false,
            qualificationTarget: null,
            conversationKind: 'paused',
            intent: 'handoff_active',
            nextBestAction: 'silence',
            modelEligible: false,
        }
    }

    if (lead?.stage === 'closed_lost' && isCourtesy(incomingText)) {
        return {
            ...base,
            openingBundleRequired: false,
            qualificationTarget: null,
            conversationKind: 'sales',
            intent: 'courtesy_after_close',
            nextBestAction: 'silence',
            modelEligible: false,
        }
    }

    if (!lead?.isNew && isUnderstood(incomingText) && ourLastAnswer(lead) && !WE_ASKED.test(ourLastAnswer(lead).replace(/https?:\/\/\S+/g, ''))) {
        return {
            ...base,
            openingBundleRequired: false,
            qualificationTarget: null,
            conversationKind: 'sales',
            intent: 'understood',
            nextBestAction: 'silence',
            modelEligible: false,
        }
    }

    // Thanks after a "later", with nothing of ours left to answer: one plain
    // line, and once it has been said, nothing more.
    if ((lead?.customerDeferred === true || lead?.stage === 'commit_later')
        && isCourtesy(incomingText) && justSpoke(lead) && !lastAssistantRequest(lead).endsWith('?')) {
        const said = CLOSE_LINE.test(lastAssistantText(lead).trim())
        return {
            ...base,
            openingBundleRequired: false,
            qualificationTarget: null,
            conversationKind: 'sales',
            intent: said ? 'courtesy_after_close' : 'sign_off',
            nextBestAction: said ? 'silence' : 'sign_off',
            modelEligible: false,
        }
    }

    // 9.12.2026: "כן, תודה" from someone the owner had asked on his own phone whether the book opened
    // was read as a yes to nothing and got the event questions again. A message that only
    // acknowledges, after a line of ours that asked nothing, answers nothing: it gets a warm word and,
    // once, the one step that makes a new book useful. It is not a cue for the script.
    if (lead?.isNew !== true && isAckOnly(incomingText) && !lastAssistantRequest(lead).endsWith('?')) {
        const lastSaid = lastAssistantText(lead).trim()
        const closed = CLOSE_LINE.test(lastSaid) || isOurAckLine(lastSaid)
        return {
            ...base,
            openingBundleRequired: false,
            qualificationTarget: null,
            conversationKind: 'sales',
            intent: closed ? 'courtesy_after_close' : 'acknowledgment',
            nextBestAction: closed ? 'silence' : 'ack_value',
            modelEligible: false,
        }
    }

    const intent = detectSalesIntent(incomingText, lead)
    const road = nextAction(intent, lead, incomingText)
    const printsFromBook = (lead, text) => {
        const event = recordedEvent(lead?.eventType, eventTypeOf(text))
        return startsFree(event) || (event !== 'brit' && (asked(lead, FREE_LINK_SENT) || asked(lead, OPENED_ASK)))
    }
    const action = mz.isMitzvahLead(lead, incomingText)
        ? mitzvahRoad(road, lead, incomingText)
        // Whoever already got the free link (before 22.12.2026) still prints from inside their book.
        : PAY_ROADS.has(road) && printsFromBook(lead, incomingText) ? 'free_print' : road
    return {
        ...base,
        conversationKind: 'sales',
        intent,
        nextBestAction: base.openingBundleRequired && isFirstTouch(intent, action, incomingText) ? 'first_touch' : action,
        modelEligible: action !== 'sign_off',
    }
}

const PAY_TERMS = /מקדמה|תשלומים|משלמים|תנאי\s+(?:ה)?תשלום|החזר|ביטול|לבטל|חשבונית|אשראי/
const ASKS_TERMS = /מקדמה|תשלומים|תנאי\s+(?:ה)?תשלום|החזר|ביטול|לבטל|חשבונית/
function mitzvahRoad(road, lead, incomingText) {
    const value = normalizedText(incomingText)
    // «אפשר בתשלומים?» asks for a term nobody set, it is not an order yet.
    const ordering = /להזמין|מזמינ|להדפיס/.test(value)
    if (road !== 'silence' && !ordering && ASKS_TERMS.test(value) && isQuestion(incomingText)) return 'handoff_question'
    if (!['silence', 'close_lost'].includes(road) && COMMITS.test(value) && namesAnotherSum(incomingText)) return 'mitzvah_order'
    if (PAY_ROADS.has(road) || road === 'diagnose_checkout' || (PRINT_OWN.test(value) && !PRINT_OTHER.test(value))) return 'mitzvah_order'
    // No terms were set for this price: a question about them is the owner's to answer.
    if (road !== 'silence' && PAY_TERMS.test(value)) return 'handoff_question'
    if (lead?.isNew !== true && mz.AD_PREFILL.test(value)) return 'send_demo'
    return road
}

// A new lead who asks for details, names the event or asks the price gets one
// written first message. A specific question goes to the model.
const FIRST_TOUCH_ACTIONS = new Set(['answer_then_qualify', 'answer', 'show_proof', 'show_workflow', 'quote_price'])
function isFirstTouch(intent, action, incomingText) {
    if (!FIRST_TOUCH_ACTIONS.has(action)) return false
    const value = normalizedText(incomingText)
    // The price message says what delivery and size are; anything else asked goes on.
    if (intent === 'price') return !OTHER_TOPIC.test(value)
    if (OTHER_TOPIC.test(value) || /משלוח/.test(value)) return false
    if (['process', 'event_answer'].includes(intent)) return true
    // The word "picture" alone is not a request to see the book.
    if (intent === 'demo') return /דוגמ|סרטון|וידאו|לראות|איך\s+זה\s+נראה/.test(value)
    if (intent !== 'general') return false
    // A bare greeting, or a request for details; a greeting before a question is that question.
    const rest = value.replace(GREETING, '').trim()
    // 9.12.2026: a first message with no words in it (an emoji alone) is a greeting too. The model wrote
    // its own opener for it, with no picture; the owner wants the picture of the book.
    if (value && !/[\p{L}\p{N}]/u.test(value)) return true
    return rest ? ASKS_DETAILS.test(rest) : GREETING.test(value)
}
const GREETING = /^(?:היי+|הי|שלום|אהלן|בוקר\s+טוב|ערב\s+טוב|צהריים\s+טובים)(?=$|[\s,.!?🙂😊👋])[\s,.!?🙂😊👋]*/u
const ASKS_DETAILS = /פרטים|מידע|מעוניינ|מתעניינ|מעניין\s+אותי/
const OTHER_TOPIC = /מתי|איפה|נייר|דפים|עמודים|כמה\s+זמן|צלמת?(?![א-ת])|לשתף|שיתוף|קבלה|חשבונית|החזר|ביטול|הנחה|תשלומים/

// gpt-4.1-mini sometimes finishes a Hebrew word in Arabic letters:
// "לאיזה אירוע זה אצلكם?" (seven of ten follow-up drafts on 29.9). The
// customer reads a typo in a script they may not know; the bot reads as
// broken. A message that mixes the two scripts never goes out. Arabic
// on its own is fine: the ad CTA has an Arabic variant and the agent
// answers in the customer's language.
const HEBREW_LETTERS = /[\u05d0-\u05ea]/
const ARABIC_LETTERS = /[\u0600-\u06ff]/
export function hasMixedScript(text = '') {
    const s = String(text || '')
    return HEBREW_LETTERS.test(s) && ARABIC_LETTERS.test(s)
}

const CALL_LANGUAGE = /(שיחת\s+טלפון|בטלפון|אתקשר|להתקשר|נדבר\s+בטלפון|אחזור\s+אליך)/
const KNOWN_QUESTION_PATTERNS = Object.freeze({
    name: /(איך\s+קוראים\s+לך|מה\s+השם)/,
    eventType: /(איזה\s+אירוע|לאיזה\s+אירוע|סוג\s+האירוע)/,
    eventDate: /(מתי\s+האירוע|מה\s+התאריך|תאריך\s+האירוע)/,
    celebrantName: /(איך\s+קוראים\s+לחוגג|מה\s+שם\s+החוגג|שם\s+החוגג)/,
    packageInterest: /(איזו\s+חבילה|איזה\s+מסלול|איזה\s+ספר\s+בחר)/,
})

function packageFor({ lead, incomingText }) {
    return PACKAGES.find(item => item.id === confirmedPackageId(lead, incomingText)) || null
}

// ── The offer, the close, the two doors ─────────────────────────────
//
// These lines are the funnel. They are written here and not by the model
// because on 21-28.9 the model, given 86 leads and every instruction to
// close, asked for the order zero times. It explained, it asked which
// package "speaks to you", it asked about the style of the event. A
// salesperson asks for the order every time the customer gives an
// opening; this policy does it for him.

const HE_MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר']
function isoTodayInIsrael() {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' })
}
function addDays(iso, days) {
    const d = new Date(`${iso}T12:00:00Z`)
    if (Number.isNaN(d.getTime())) return iso
    d.setUTCDate(d.getUTCDate() + Number(days || 0))
    return d.toISOString().slice(0, 10)
}
function hebrewDayMonth(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''))
    if (!m) return String(iso || '')
    return `${Number(m[3])} ב${HE_MONTHS[Number(m[2]) - 1] || ''}`
}
export function concessionLine(todayISO) {
    const until = hebrewDayMonth(addDays(todayISO || isoTodayInIsrael(), CONCESSION.validDays))
    return CONCESSION.text.replace('{DATE}', until)
}

const price = id => PACKAGES.find(p => p.id === id)?.price || 0
const soldFor = ({ parsed, lead, incomingText }) => recordedEvent(lead?.eventType, eventTypeOf(incomingText), parsed?.eventType)

// One sentence that puts the book at THEIR event. The generic line
// ("האורחים סורקים QR...") is what the opening already said; here the
// job is to make the parent picture the specific evening.
const EVENT_LINE = Object.freeze({
    bar_mitzvah: 'בר מצווה זה בדיוק האירוע לזה: ספר שהוא פותח גם בעוד עשרים שנה, עם ברכה ותמונה מכל מי שהיה.',
    bat_mitzvah: 'בת מצווה זה בדיוק האירוע לזה: ספר שהיא פותחת גם בעוד עשרים שנה, עם ברכה ותמונה מכל מי שהיה.',
    wedding: 'מהחתונה נשארות תמונות, ומהספר נשארות המילים של כל מי שהיה שם.',
    brit: 'מהברית נשאר ספר שהוא יקרא כשיגדל, עם ברכה ותמונה מכל המשפחה.',
    birthday: 'מיום ההולדת נשאר ספר עם משהו אישי מכל מי שהיה, לא רק תמונות.',
    other: 'בסוף האירוע נשאר ספר כריכה קשה עם ברכה ותמונה מכל מי שהיה.',
})

function celebrant(lead, parsed) {
    return String(parsed?.celebrantName || lead?.celebrantName || '').trim()
}

function closeQuestion(lead, parsed) {
    const name = celebrant(lead, parsed)
    return name ? `רוצה שאפתח את הספר של ${name}? שולחת קישור.` : 'רוצה שאפתח לכם את הספר? שולחת קישור.'
}

function presentOfferMessage({ parsed, lead, incomingText }) {
    const type = eventTypeOf(incomingText) || parsed?.eventType || lead?.eventType || 'other'
    const line = EVENT_LINE[type] || EVENT_LINE.other
    // 12.12.2026, the owner: no price unless they ask. The offer is the event line and the close.
    return `${line} ${closeQuestion(lead, parsed)}`
}

const PRODUCT = 'האורחים סורקים QR באירוע, כותבים ברכה ומעלים תמונה, ואתם מקבלים ספר בכריכה קשה.'
// 3.12.2026: birthday ads lead to WhatsApp. Nobody scans at a party here: the family writes from home.
const PRODUCT_BIRTHDAY = 'כל המשפחה והחברים כותבים ברכה ומוסיפים תמונה דרך קישור פשוט אחד, והמתנה היא ספר מעוצב בכריכה קשה.'
const demoLinkFor = type => (type === 'birthday' ? DEMO.birthdayLink : DEMO.link)
const dateQuestion = type => (type === 'birthday' ? 'מתי יום ההולדת?' : 'מתי האירוע?')

function knownEvent({ parsed, lead, incomingText }) {
    return eventTypeOf(incomingText) || parsed?.eventType || lead?.eventType || null
}
function dateIsKnown({ parsed, lead, incomingText }) {
    return Boolean(parsed?.eventDate || lead?.eventDate || TIME_WORDS.test(normalizedText(incomingText)))
}

function mentionsPrice(text) {
    return asksPrice(text) || /מחיר|עלות|כמה.{0,12}עולה/.test(normalizedText(text))
}

// 4.12.2026: the ad's ready-made first message already names the event ("מעניין אותי ספר ברכות לבר
// מצווה"). Of 43 leads since 25.11, 19 wrote once and 30 wrote at most twice, and not one answered the
// date question this reply used to end with. So a lead whose event is known gets the offer at once: the
// price, the free first step, the example. Nothing to answer, nothing to type.
function firstTouchOffer({ parsed, lead, incomingText }) {
    const type = knownEvent({ parsed, lead, incomingText })
    // 22.12.2026, the owner: like the bar/bat mitzvah opening, the example book to look at and nothing asked of the lead.
    return ['היי, מזל טוב! 🎉',
        'האורחים סורקים QR וכותבים ברכה, ואתם מקבלים ספר בכריכה קשה.',
        `הכי קל לראות: ${demoLinkFor(type)}`].join('\n')
}

const ASKS_TO_LOOK = /דוגמ|סרטון|וידאו|לראות|איך\s+זה\s+נראה/
const ASKS_HOW = /איך\s+(?:זה\s+עובד|עובד\s+ה?ספר)|מה\s+מקבלים|איך\s+האורחים/

// 8.12.2026, the owner on a screenshot of the first reply ("אין תמונה", then "כן, תכין"): the first
// reply that hands over the free book is one message, a picture of the book with the words under it.
// 11.12.2026, the owner: no price in this first message; it is answered when asked.
// The words below go out only with the picture. Without it the reply stays as written above.
const FIRST_CARDS = 'https://app.weddingtales.co.il/first-reply'
const FIRST_CARD_EVENTS = new Set(['birthday', 'bar_mitzvah', 'bat_mitzvah', 'wedding'])
const CAPTION_LIMIT = 1024 // WhatsApp's
const whoWrites = type => `${type === 'birthday' ? 'המשפחה והחברים' : 'האורחים'} כותבים ברכה ומוסיפים תמונה מהטלפון, והכול נאסף לספר מודפס.`
const cardWords = type => [
    'היי 😊 ככה זה נראה.',
    whoWrites(type),
    '',
    'פותחים בחינם, זה לוקח דקה:',
    FREE_START.link,
].join('\n')

// 13.12.2026, the owner: whenever the sample book link is sent, the picture goes with it. Once per lead,
// and never over a picture the reply already carries. The opening is the exception to both: its words
// point at the picture above them.
function mitzvahCard({ parsed, lead, incomingText }) {
    const text = (parsed?.messages || []).join('\n\n')
    if (!text.includes(DEMO.link) || text.length > CAPTION_LIMIT) return null
    if (!text.startsWith(mz.HELLO) && (parsed?.image || gotFirstCard(lead))) return null
    const name = soldFor({ parsed, lead, incomingText }) === 'bat_mitzvah' ? 'bat_mitzvah' : 'bar_mitzvah'
    // The boy's picture is the sample book behind the link; the standard track keeps bar_mitzvah.jpg.
    const file = name === 'bar_mitzvah' ? 'bar_mitzvah_noam' : name
    return { key: `first_card_${name}`, url: `${FIRST_CARDS}/${file}.jpg`, text }
}

export function firstReplyCard({ parsed, lead, incomingText }) {
    if (mz.isMitzvahLead(lead, incomingText)) return mitzvahCard({ parsed, lead, incomingText })
    // A new lead, or a second tap on the ad that is getting the opening again: earlier turns, and
    // never a picture they already got (the same message can be handled twice).
    const opensAgain = isAdCta(incomingText) && lead?.turns?.length > 0 && !gotFirstCard(lead)
        && parsed?.messages?.[0] === firstFree()
    if (lead?.isNew !== true && !opensAgain) return null
    const type = soldFor({ parsed, lead, incomingText })
    const said = (parsed?.messages || []).join('\n\n')
    if (!startsFree(type) || !said.includes(FREE_START.link)) return null
    const text = said
        .replace(`\n${PRODUCT_BIRTHDAY}`, '')
        .replace(`\n${PRODUCT}`, '')
        .replace(firstFree(), cardWords(type))
    if (text.length > CAPTION_LIMIT) return null
    const name = FIRST_CARD_EVENTS.has(type) ? type : 'general'
    return { key: `first_card_${name}`, url: `${FIRST_CARDS}/${name}.jpg`, text }
}

// The first reply where the free book is offered: the approved words, plus only what was asked.
function firstTouchFree({ parsed, lead, incomingText }) {
    const type = knownEvent({ parsed, lead, incomingText })
    const value = normalizedText(incomingText)
    const size = /גודל|מידות/.test(value) ? 'הספר בגודל 22x22 ס״מ.' : ''
    if (mentionsPrice(incomingText)) {
        const hello = type === 'birthday' ? 'היי 🙂 איזה רעיון יפה למתנה.' : type ? 'היי, מזל טוב! 🎉' : 'היי 😊'
        return [`${hello} הספר המודפס עולה ${price('printed')} ₪ כולל משלוח עד הבית.`,
            FREE_TERMS, size, freeStartDoor()].filter(Boolean).join('\n')
    }
    const how = ASKS_HOW.test(value) ? (type === 'birthday' ? PRODUCT_BIRTHDAY : PRODUCT) : ''
    const demo = how || ASKS_TO_LOOK.test(value) ? `אפשר לראות דוגמה: ${demoLinkFor(type)}` : ''
    return [firstFree(), how, size, demo].filter(Boolean).join('\n')
}

// The free book where the start page has the event; a brit gets the sample cover instead.
function firstTouchMessage({ parsed, lead, incomingText }) {
    const type = knownEvent({ parsed, lead, incomingText })
    if (startsFree(type)) return firstTouchFree({ parsed, lead, incomingText })
    if (!mentionsPrice(incomingText)) return firstTouchOffer({ parsed, lead, incomingText })
    const about = `הספר עולה ${price('printed')} ₪ כולל משלוח עד הבית: ${DEPOSIT.amount} ₪ היום, ו-${DEPOSIT.balance} ₪ רק כשהוא מוכן ואישרתם אותו להדפסה.`
    const question = dateIsKnown({ parsed, lead, incomingText }) ? '' : dateQuestion(type)
    const size = /גודל|מידות/.test(normalizedText(incomingText)) ? ' הספר בגודל 22x22 ס״מ.' : ''
    return [`היי, מזל טוב! 🎉 ${about}${size}`, `הכי קל לראות: ${demoLinkFor(type)}`, question].filter(Boolean).join('\n')
}

// 10.12.2026: a second tap on the ad button asks for the information again, so it gets it. It used to
// get "it is above", and above was a note about a voice message, or a price we no longer charge.
// Twice in one sitting: the links. Later: the opening again, its picture only for who never had it.
const SITTING_MS = 3_600_000
const thisSitting = turn => Date.now() - Number(turn?.at) < SITTING_MS
// Measured from their own message: a follow-up of ours does not reopen the conversation.
function openedThisSitting(lead, link) {
    const turns = Array.isArray(lead?.turns) ? lead.turns : []
    return turns.some(t => t?.role === 'user' && thisSitting(t))
        && turns.some(t => t?.role === 'assistant' && thisSitting(t) && String(t.text).includes(link))
}
const gotFirstCard = lead => [...seenImages(lead)].some(key => key.startsWith('first_card_'))

function tapAgainMessage({ parsed, lead, incomingText }) {
    const type = knownEvent({ parsed, lead, incomingText })
    const free = startsFree(soldFor({ parsed, lead, incomingText }))
    const start = free ? `פותחים בחינם, זה לוקח דקה:\n${FREE_START.link}` : ''
    const look = `ספר לדוגמה לדפדוף:\n${demoLinkFor(type)}`
    // Already with a person, about to pay, or just got it: the links, not the pitch.
    if (['handoff', 'ready_to_pay'].includes(lead?.stage) || openedThisSitting(lead, free ? FREE_START.link : demoLinkFor(type))) {
        return ['בשמחה 🙂', start, look].filter(Boolean).join('\n')
    }
    if (!free) return firstTouchOffer({ parsed, lead, incomingText })
    if (!gotFirstCard(lead)) return firstFree()
    return ['בשמחה 🙂', whoWrites(type), '', start, '', look].join('\n')
}

// The next thing not yet asked, in the order a sale goes: event, date, order.
function nextQuestion({ parsed, lead, incomingText }) {
    if (!knownEvent({ parsed, lead, incomingText })) return asked(lead, EVENT_ASK) ? '' : 'לאיזה אירוע זה?'
    if (!dateIsKnown({ parsed, lead, incomingText }) && !asked(lead, DATE_ASK)) return dateQuestion(knownEvent({ parsed, lead, incomingText }))
    // 3.12.2026 (evening), the owner: the bot gives value and does not push for
    // payment. Nothing is open once event and date are known; the price answer
    // carries its own soft door line, the payment link comes when they ask.
    return ''
}

// How a free book is paid for: nothing until it is approved for print.
const FREE_TERMS = 'מתחילים בחינם, בלי כרטיס אשראי, ומשלמים רק כשהספר מוכן ואישרתם אותו להדפסה.'

function standsMessage({ parsed, lead, incomingText }) {
    const line = `יש ${STANDS.name}, בתוספת ${STANDS.price} ₪ על מחיר הספר (${price('printed')} ₪).`
    if (STANDS_TOTAL.test(normalizedText(incomingText))) {
        return `ביחד ${price('printed') + STANDS.price} ₪: ${price('printed')} ₪ לספר ו-${STANDS.price} ₪ ל-${STANDS.name}.\nכדי להוסיף אותם, כתבו לי.`
    }
    // A first message about them still gets the free book.
    if (lead?.isNew === true && startsFree(soldFor({ parsed, lead, incomingText }))) return `היי 😊 ${line}\n${freeStartDoor()}`
    return `${line}\nכדי להוסיף אותם, כתבו לי.`
}

function quotePriceMessage({ parsed, lead, incomingText }) {
    const deferred = isCustomerDeferral(incomingText) || lead.customerDeferred === true
    const type = knownEvent({ parsed, lead, incomingText })
    const free = startsFree(type)
    const door = free
        ? (asked(lead, FREE_LINK_SENT) ? '' : freeStartDoor())
        : (asked(lead, COVER_ASKED) ? '' : COVER_DOOR)
    return [
        `${price('printed')} ₪ כולל משלוח עד הבית.`,
        free ? FREE_TERMS : `היום משלמים ${DEPOSIT.amount} ₪, ו-${DEPOSIT.balance} ₪ רק כשהספר מוכן ואישרתם אותו להדפסה.`,
        deferred ? 'נוכל להמשיך בזמן שמתאים לכם.' : door,
        deferred ? '' : nextQuestion({ parsed, lead, incomingText }),
    ].filter(Boolean).join('\n')
}

function pagesMessage({ parsed, lead, incomingText, fact = PAGES_FACT }) {
    const cost = mentionsPrice(incomingText) ? `${price('printed')} ₪ כולל משלוח עד הבית.` : ''
    const free = startsFree(soldFor({ parsed, lead, incomingText }))
    const door = free && !asked(lead, FREE_LINK_SENT) ? freeStartDoor() : ''
    const first = lead?.isNew === true ? 'היי 😊' : ''
    return [[first, cost, fact].filter(Boolean).join(' '), door].filter(Boolean).join('\n')
}

// The date is in: a plain "noted" and what the customer will want next.
// No request to pay and no advice nobody asked for (owner, 3.12.2026).
function offerOpenMessage({ parsed, lead, incomingText }) {
    const type = knownEvent({ parsed, lead, incomingText })
    if (!startsFree(type)) return 'רשמתי. אחרי ההזמנה מקבלים במייל שלט QR להדפסה וקישור לאורחים.'
    const gets = type === 'birthday' ? 'קישור אחד ששולחים לכל המשפחה והחברים' : 'קישור לאורחים ושלט QR להדפסה'
    const door = asked(lead, FREE_LINK_SENT) ? '' : freeStartDoor()
    // Not "פותחים את הספר": a "yes" after those words reads as an order (nextAction).
    return [`רשמתי. בספר החינמי כבר יש ${gets}.`, door].filter(Boolean).join('\n')
}

// The event was just named: congratulate, show the demo if it was never sent,
// and move to the next thing not yet asked.
function eventAckMessage({ parsed, lead, incomingText }) {
    const type = knownEvent({ parsed, lead, incomingText })
    const hello = eventTypeOf(incomingText) ? 'מזל טוב! 🎉' : ''
    const link = demoLinkFor(type)
    const demo = asked(lead, new RegExp(link.replace(/[.\/]/g, '\\$&') + '(?![\\w/])')) ? '' : `אפשר לראות ספר לדוגמה כאן: ${link}`
    // Whoever has not had the free link yet (they opened with a question) gets it here, in the approved words.
    if (startsFree(type) && !asked(lead, FREE_LINK_SENT)) return [[hello, freeBody()].filter(Boolean).join(' '), demo].filter(Boolean).join('\n')
    // Date known: nothing more to ask, and no request to pay (3.12.2026).
    const question = !dateIsKnown({ parsed, lead, incomingText }) && !asked(lead, DATE_ASK)
        ? dateQuestion(knownEvent({ parsed, lead, incomingText }))
        : ''
    return demo
        ? [hello, demo, question].filter(Boolean).join('\n')
        : [hello, question].filter(Boolean).join(' ') || 'רשמתי 🙂'
}

// When there is nothing better to say. It used to promise to check and come
// back, which nothing did (30.11).
function lastResortMessage({ parsed, lead, incomingText }) {
    const ask = !knownEvent({ parsed, lead, incomingText }) && !asked(lead, EVENT_ASK) ? ' לאיזה אירוע זה?' : ''
    return `רשמתי 🙂 אפשר לשאול כאן כל דבר על הספר, על המחיר או על איך זה עובד.${ask}`
}

// 13.12: "will people write?" and "grandma lives far" are questions about the product, for the model
// to answer. Read as objections they got "that is something you decide together" or "there is time".
function isGuestWorry(text) {
    const value = normalizedText(text)
    return /יכתבו|ישתתפו|יסתדרו|יצליחו|(?<![א-ת])ו?לא\s+(?:יגיעו?|תגיע)(?![א-ת])|(?<![א-ת])גר(?:ה|ים)?\s+(?:רחוק|בחו)/.test(value) && !isPriceObjection(value)
}
function isPriceObjection(text) {
    return /יקר|מחיר|כסף|תקציב|הרבה|עולה/.test(normalizedText(text))
}
function isFarDateObjection(text) {
    return /רחוק|עוד\s+הרבה\s+זמן|יש\s+זמן|מוקדם\s+מדי|בינתיים/.test(normalizedText(text))
}

function objectionMessage({ decision, lead, incomingText, parsed }) {
    const today = decision.todayISO
    const offered = concessionOffered(lead)
    const type = soldFor({ parsed, lead, incomingText })
    const free = startsFree(type)
    const link = free && !asked(lead, FREE_LINK_SENT) ? `\n${FREE_START.link}` : ''
    if (isPriceObjection(incomingText)) {
        // First door: the deposit, nothing like the full price today and
        // the money back until the print approval. Last: the one
        // concession, with its date. There is no digital-only door any more.
        if (!(lead?.objectionCount > 0) && !offered) {
            if (free) return `מבינה. לא משלמים כלום עכשיו: פותחים את הספר בחינם, ומשלמים רק כשהוא מוכן ואישרתם אותו להדפסה. הנה עמוד מספר אמיתי שהדפסנו, ${proofLine(0)}.`
            return `מבינה. לא צריך לשלם הכול עכשיו: ${DEPOSIT.amount} ₪ היום, ואת ה-${DEPOSIT.balance} ₪ רק כשהספר מוכן ואישרתם אותו, ועד אז אפשר לקבל החזר מלא. הנה עמוד מספר אמיתי שהדפסנו, ${proofLine(0)}.`
        }
        // No request to order at the end (3.12.2026): the answer stands on its own.
        // A free book's chat promises no phone call: nobody is there to make it (8.12.2026).
        if (!offered) return [`אני יכולה לעשות דבר אחד: ${concessionLine(today)}. זה הכי רחוק שאני יכולה ללכת.`, free ? '' : CALL_LINE()].filter(Boolean).join(' ')
        if (free) return 'זה המחיר, בלי הפתעות: כריכה קשה ומשלוח בפנים, ופתיחת הספר בחינם.'
        return `זה המחיר, בלי הפתעות: כריכה קשה ומשלוח בפנים, ו-${DEPOSIT.amount} ₪ היום מספיקים כדי להתחיל.`
    }
    // The free book is the answer to waiting: nothing to pay, so no date to decide by.
    if (free && isFarDateObjection(incomingText)) {
        const gets = type === 'birthday' ? 'מקבלים קישור אחד, וכל אחד כותב מתי שנוח לו' : 'מקבלים קישור לאורחים ושלט QR, ומי שלא מגיע כותב לפני'
        return `דווקא כשיש זמן שווה לפתוח עכשיו, בחינם: ${gets}.${link}`
    }
    if (free) return `ברור, זה משהו שמחליטים ביחד. בינתיים אפשר לפתוח את הספר בחינם, ומשלמים רק אם מדפיסים.${link}`
    if (isFarDateObjection(incomingText)) {
        const extra = offered ? '' : ` ${concessionLine(today)}, אז שווה להחליט השבוע.`
        return `דווקא כשיש זמן שווה לפתוח עכשיו: אחרי התשלום מגיע קישור לאורחים ושלט QR, שולחים את הקישור עם ההזמנה, ומי שלא מגיע כותב לפני.${extra}`
    }
    // "אחשוב", "אתייעץ": a polite pause. A date on the offer and one
    // question, so the pause has an end.
    const extra = offered ? '' : ` שמרתי לכם ${concessionLine(today)}.`
    return `ברור, זה משהו שמחליטים ביחד.${extra} ${CALL_LINE()} מתי נוח שאחזור?`
}

const OWNER = () => BUSINESS.ownerName || 'מישהו מהצוות'
const CALL_LINE = () => `ואם נוח יותר בטלפון, ${OWNER()} יחזור אלייך בשעות הפעילות.`

// A payer is told where the deposit is paid. Replaying a real chat (1.12), one
// was told what book we sell.
function payStatementMessage(lead) {
    return assistantTexts(lead).some(hasCheckoutLink)
        ? `בטח. את ה-${DEPOSIT.amount} ₪ משלמים בקישור ההזמנה ששלחתי כאן.`
        : `בטח. את ה-${DEPOSIT.amount} ₪ משלמים בדף ההזמנה, עם החזר מלא עד אישור ההדפסה. לשלוח קישור לתשלום?`
}

// "לא מודפס", or only the digital one: there is nothing to pay for.
const refusesPrint = text => {
    const value = normalizedText(text)
    return /לא\s+(?:רוצ[הים]+\s+)?(?:להזמין\s+|להדפיס|(?:את\s+)?ה?מודפס)|בלי\s+הדפסה/.test(value)
        || (/דיגיטלי/.test(value) && !/מודפס|להדפיס|הדפסה/.test(value))
}
// "איך מתחילים?" and "שלח לי קישור" ask for the way in. With a word about money or print they ask to pay.
const START_ASK = /איך\s+מתחיל|איך\s+(?:ממשיכ|מתקדמ)|מה\s+עכשיו|(?:שלח|תשלח|שלחו|תשלחו)(?:\s+לי)?(?:\s+את)?(?:\s+ה)?\s*(?:קישור|לינק)/
const PAY_WORDS = /תשלום|לשלם|משלמ|אשלם|נשלם|אעביר|נעביר|להזמין|מזמינ|להדפיס|מדפיס|הדפסה|לסגור/

// What a turn about ordering is really about: the way in, a book still to open, or paying for one.
function freePrintKind({ decision, lead, incomingText }) {
    const value = normalizedText(incomingText)
    if (decision.intent === 'affirmative' && OPEN_ASK.test(lastAssistantRequest(lead))) return 'yes'
    if (refusesPrint(value)) return 'free'
    if (START_ASK.test(value) && !PAY_WORDS.test(value)) return 'start'
    if (SAYS_OPENED.test(value)) return 'opened'
    return asked(lead, FREE_LINK_SENT) ? 'sent' : 'unopened'
}

function freePrintMessage(turn) {
    const kind = freePrintKind(turn)
    if (kind === 'yes' || kind === 'start') return `בשמחה 😊 ${freeStartDoor()}`
    if (kind === 'opened') return PRINT_IN_BOOK_REPLY
    if (kind === 'unopened') {
        return `בשמחה 😊 קודם פותחים את הספר, בחינם:\n${FREE_START.link}\nכשהוא מוכן, מדפיסים אותו מתוך הספר עצמו: ${price('printed')} ₪, כריכה קשה ומשלוח עד הבית כלולים.`
    }
    const door = `עוד לא פתחתם ספר? פותחים בחינם:\n${FREE_START.link}`
    if (kind === 'free') return `הספר עצמו נפתח בחינם, ומשלמים רק אם מדפיסים אותו: ${price('printed')} ₪, כריכה קשה ומשלוח עד הבית.\n${door}`
    return `${PRINT_IN_BOOK_REPLY}\n${door}`
}

// Only whoever asks to pay for a book they have is a hot lead.
const readyToPay = turn => ['payment_intent', 'print_own_book'].includes(turn.decision.intent)
    && ['opened', 'sent'].includes(freePrintKind(turn))

function mitzvahOpening({ parsed, lead, incomingText }) {
    const size = /גודל|מידות/.test(normalizedText(incomingText)) ? 'הספר בגודל 22x22 ס״מ.' : ''
    const price_ = mentionsPrice(incomingText) ? `הספר עולה ${mz.PRICE_LINE}` : ''
    const date = dateIsKnown({ parsed, lead, incomingText }) ? '' : mz.DATE_LINE
    // Not of mitzvah age: the stands are a paid extra for them, so they are not named.
    if (mz.statesOtherAge(incomingText)) {
        return ['היי, מזל טוב! 🎉', mz.PRODUCT_LINE, price_, size, mz.DEMO_LINE, date].filter(Boolean).join('\n')
    }
    const event = soldFor({ parsed, lead, incomingText })
    const kind = mitzvahKind([incomingText]) || (event === 'bat_mitzvah' ? 'bat' : event === 'bar_mitzvah' ? 'bar' : 'both')
    return [
        [mz.HELLO, mz.introLine(kind)].join('\n'),
        [price_, size].filter(Boolean).join('\n'),
        mz.TWO_WAYS,
        mz.DEMO_LINE,
        date,
    ].filter(Boolean).join('\n\n')
}

// The mitzvah track's own words. Null where the words both tracks share already fit (a goodbye, a
// later, a call, a no): none of those names a price or a link.
function mitzvahMessage({ parsed, decision, lead, incomingText }) {
    const action = decision.nextBestAction
    const turn = { parsed, lead, incomingText }
    const value = normalizedText(incomingText)
    const askDate = !dateIsKnown(turn) && !asked(lead, DATE_ASK) ? mz.DATE_LINE : ''
    // The price, and once, what the book comes with: a lead who read the two ways after the name is not told again.
    const quote = () => [mz.PRICE_LINE, asked(lead, mz.SAID_WHAT) ? '' : mz.WHAT_YOU_GET, asked(lead, COVER_ASKED) ? '' : mz.DOOR_LINE, askDate].filter(Boolean).join('\n')
    if (action === 'explain_how') {
        if (decision.intent === 'timing') return [mz.TIMING_LINE, askDate].filter(Boolean).join('\n')
        return asked(lead, mz.SAID_WHAT) ? mz.HOW_AGAIN : [mz.WHAT_YOU_GET, askDate].filter(Boolean).join('\n')
    }
    if (action === 'mitzvah_order') return namesAnotherSum(incomingText) ? PRICE_TALK_LINE : mz.ORDER_LINE
    if (action === 'first_touch') return mitzvahOpening(turn)
    if (action === 'quote_price') return quote()
    if (action === 'answer_stands') return STANDS_ASK_COST.test(value) ? mz.STANDS_PRICE : mz.STANDS_IN
    if (['answer_pages', 'answer_blessing', 'answer_size'].includes(action)) {
        const fact = action === 'answer_pages' ? PAGES_FACT : action === 'answer_blessing' ? BLESSING_FACT : SIZE_FACT
        return [mentionsPrice(incomingText) ? mz.PRICE_LINE : '', fact].filter(Boolean).join(' ')
    }
    if (action === 'ack_value') return ACK_LINE
    if (action === 'offer_open') return 'רשמתי 🙂'
    if (action === 'show_workflow' || action === 'present_offer') {
        const demo = asked(lead, /app\.weddingtales\.co\.il\/demo/) ? '' : `אפשר לראות ספר לדוגמה כאן: ${DEMO.link}`
        return [eventTypeOf(incomingText) ? 'מזל טוב! 🎉' : '', demo, askDate].filter(Boolean).join('\n') || 'רשמתי 🙂'
    }
    if (action === 'send_demo') {
        return gotFirstCard(lead) ? `בשמחה 🙂\nספר לדוגמה לדפדוף:\n${DEMO.link}` : mitzvahOpening(turn)
    }
    if (action === 'handle_objection') {
        if (isPriceObjection(incomingText)) return mz.TOO_DEAR
        return isFarDateObjection(incomingText) ? mz.TIME_YET : mz.THINKING
    }
    if (['answer', 'answer_then_qualify', 'show_proof'].includes(action)) {
        if (decision.intent === 'price') return quote()
        if (decision.intent === 'demo') return `ספר לדוגמה לדפדוף:\n${DEMO.link}`
    }
    return null
}
const STANDS_ASK_COST = /כמה|עול|מחיר|עלות|תוספת|ביחד|סה["״']?כ/

function deterministicMessage({ parsed, decision, lead, incomingText }) {
    if (mz.isMitzvahLead(lead, incomingText)) {
        const own = mitzvahMessage({ parsed, decision, lead, incomingText })
        if (own) return own
    }
    if (decision.nextBestAction === 'answer_handwriting') return HAND_LINE
    if (decision.nextBestAction === 'free_print') return freePrintMessage({ decision, lead, incomingText })
    if (decision.nextBestAction === 'sign_off') return `בסדר גמור, ${greetingNow()} 😊`
    if (decision.nextBestAction === 'first_touch') return firstTouchMessage({ parsed, lead, incomingText })
    if (decision.nextBestAction === 'offer_open') return offerOpenMessage({ parsed, lead, incomingText })
    if (decision.nextBestAction === 'show_workflow') return eventAckMessage({ parsed, lead, incomingText })
    if (decision.nextBestAction === 'respect_timing') return customerWillReturn(incomingText)
        ? 'כמובן, נמתין שתפנו אלינו כשתרצו להמשיך.'
        : 'אין בעיה, נתקדם בזמן שמתאים לכם. מתי נוח שנחזור לזה?'
    if (['clarify_package', 'diagnose_checkout'].includes(decision.nextBestAction)
        && isPayStatement(incomingText) && !hasCheckoutFriction(incomingText)) return payStatementMessage(lead)
    if (decision.nextBestAction === 'clarify_quantity') return 'מדובר בשני עותקים של אותו ספר, או בספר נפרד לכל אירוע?'
    if (decision.nextBestAction === 'clarify_package') return `יש אצלנו ספר אחד: מודפס בכריכה קשה, ${price('printed')} ₪ (${DEPOSIT.amount} ₪ היום והשאר רק אחרי אישור), והוא כולל גם את הספר הדיגיטלי וקובץ PDF. לשלוח קישור לתשלום?`
    if (decision.nextBestAction === 'confirm_checkout') return 'תרצו שאשלח קישור לתשלום עבור הספר שבחרתם?'
    if (decision.nextBestAction === 'handoff_question') return 'השאלה הזו צריכה בדיקה של הצוות. אני מעבירה אותה עם פרטי השיחה כדי לקבל תשובה מדויקת.'
    if (decision.nextBestAction === 'offer_call') return `בטח. ${OWNER()} יחזור אלייך בשעות הפעילות. באיזו שעה נוח לך?`
    if (decision.intent === 'not_our_product') return 'הבנתי, ספר אורחים לכתיבה ביד זה לא מה שאנחנו עושים, אצלנו האורחים כותבים מהטלפון ומצרפים תמונה. בהצלחה באירוע, ואם תרצו בכל זאת, אני כאן.'
    if (decision.nextBestAction === 'close_lost') return 'תודה שעדכנת, שמחתי לעזור. אם זה יחזור להיות רלוונטי, אנחנו כאן.'
    if (decision.nextBestAction === 'diagnose_checkout') return 'איפה זה נתקע לך, בפתיחת הקישור או בשלב התשלום?'
    if (decision.nextBestAction === 'handoff_own_print') return PRINT_REQUEST_REPLY
    if (decision.nextBestAction === 'answer_stands') return standsMessage({ parsed, lead, incomingText })
    if (decision.nextBestAction === 'answer_pages') return pagesMessage({ parsed, lead, incomingText })
    if (decision.nextBestAction === 'answer_blessing') return pagesMessage({ parsed, lead, incomingText, fact: BLESSING_FACT })
    if (decision.nextBestAction === 'answer_size') return pagesMessage({ parsed, lead, incomingText, fact: SIZE_FACT })
    if (decision.nextBestAction === 'ack_value') {
        const free = startsFree(soldFor({ parsed, lead, incomingText }))
        const said = assistantTexts(lead).some(text => text === ACK_VALUE_STEP)
        return free && asked(lead, FREE_LINK_SENT) && !said ? ACK_VALUE_STEP : ACK_LINE
    }
    if (decision.nextBestAction === 'handoff_stands') return 'מעולה, אני מעבירה לצוות כדי לצרף את 12 המעמדים השולחניים.'
    if (decision.nextBestAction === 'send_payment_link') {
        const selected = packageFor({ parsed, lead, incomingText })
        const afterPayment = `אחרי התשלום מגיע מייל עם קישור לאורחים, שלט QR להדפסה וקישור לאזור האישי.`
        // The printed book: the sales page, where they type the name that
        // names the book, then pay the deposit.
        // A shop order opens a new book (api/createWedding): whoever got the free link is asked first.
        const tail = asked(lead, FREE_LINK_SENT) ? OPENED_LINE : afterPayment
        return `הספר המודפס, ${selected.price} ₪: מקדמה של ${DEPOSIT.amount} ₪ היום, ו-${DEPOSIT.balance} ₪ רק כשהספר מוכן ומאושר להדפסה. עד האישור אפשר לקבל החזר מלא. מתחילים כאן: ${selected.checkout}\n${tail}`
    }
    if (decision.nextBestAction === 'present_offer') return presentOfferMessage({ parsed, lead, incomingText })
    if (decision.nextBestAction === 'quote_price') return quotePriceMessage({ parsed, lead, incomingText })
    if (decision.nextBestAction === 'handle_objection') return objectionMessage({ decision, lead, incomingText, parsed })
    if (decision.nextBestAction === 'send_demo') return tapAgainMessage({ parsed, lead, incomingText })
    if (decision.nextBestAction === 'handoff_print') return 'הדפסה של קובץ מוכן זה משהו שמישהו מהצוות מתמחר בנפרד. אני מעבירה אליו, והוא יחזור אלייך כאן בשעות הפעילות.'
    if (decision.intent === 'price') return quotePriceMessage({ parsed, lead, incomingText })
    if (decision.nextBestAction === 'show_proof') return 'זו דוגמה למבנה הספר, עם ברכה ותמונה בעמוד.'
    if (decision.intent === 'process') return 'האורחים סורקים QR, כותבים ברכה ומעלים תמונה בלי אפליקציה. בסוף מאשרים הכול ומקבלים ספר.'
    return lastResortMessage({ parsed, lead, incomingText })
}

export function buildDeterministicSalesReply({ decision, lead = {}, incomingText = '' } = {}) {
    return enforceSalesReply({
        parsed: {
            malformed: false,
            messages: [],
            stage: lead.stage || 'engaged',
            handoff: false,
            handoffReason: null,
            image: null,
            openingMediaKeys: [],
            eventType: lead.eventType || null,
            callbackPromised: null,
            followUpAt: null,
        },
        decision,
        lead,
        incomingText,
    })
}

// "[image: book_open_spread]" inside the words is the model narrating the
// picture instead of attaching it. Lift the marker out; the first key
// found becomes the image when the model left that field empty.
const INLINE_IMAGE = /\[\s*(?:image|img|תמונה)\s*:\s*([\w-]+)\s*\]/gi
export function liftInlineImageMarkers(messages) {
    let image = null
    const out = (Array.isArray(messages) ? messages : []).map(m => {
        const text = String(m || '').replace(INLINE_IMAGE, (_, key) => {
            if (!image) image = key
            return ''
        })
        return text.replace(/[ \t]*\n[ \t]*\n[ \t]*$/, '').replace(/\s*:\s*$/, '.').replace(/[ \t]{2,}/g, ' ').trim()
    }).filter(Boolean)
    return { messages: out, image }
}

function seenImages(lead) {
    return new Set([...(lead?.imagesSent || []), ...(lead?.mediaSent || []), ...(lead?.mediaRequested || [])].map(String))
}
function pickUnseen(keys, lead) {
    const seen = seenImages(lead)
    return keys.find(k => !seen.has(k)) || null
}
const EVENT_IMAGES = Object.freeze({
    bar_mitzvah: ['book_bar_mitzvah', 'pages_bar_mitzvah', 'cover_personalised', 'book_open_spread'],
    bat_mitzvah: ['book_bar_mitzvah', 'pages_bar_mitzvah', 'cover_personalised', 'book_open_spread'],
    wedding: ['book_wedding', 'pages_wedding', 'book_open_spread', 'cover_personalised'],
    birthday: ['book_birthday', 'pages_birthday', 'book_open_spread', 'cover_personalised'],
    brit: ['cover_personalised', 'book_open_spread'],
    other: ['cover_personalised', 'book_open_spread'],
})
export function pickEventImage(eventType, lead) {
    return pickUnseen(EVENT_IMAGES[eventType] || EVENT_IMAGES.other, lead)
}

// "רוצה שאשלח לך דוגמה?" adds a whole round trip for nothing: the answer
// is always yes. The sentence is dropped and the thing it offered is
// sent - a real spread when it offered a picture, the demo link when it
// offered the demo. The payment link keeps its own deterministic path.
const OFFER_TO_SEND = /(?:^|[.!?]\s*|\n)\s*(?:אז\s+)?(?:רוצה|תרצי|תרצה|אפשר)\s+ש?אשלח\s+(?:לך\s+)?(?:כבר\s+)?(?:את\s+)?(?:ה)?(דוגמה|דוגמא|תמונה|תמונות|דמו|קישור\s+לדמו)[^.!?\n]*[?]/u
export function resolveOfferToSend(message, { lead = {}, hasImage = false } = {}) {
    const m = String(message || '')
    const match = OFFER_TO_SEND.exec(m)
    if (!match) return { message: m, image: null, append: null }
    const what = match[1]
    const stripped = m.replace(match[0], match[0].match(/^[.!?]\s*/)?.[0] || '').replace(/[ \t]{2,}/g, ' ').trim()
    // "רוצה שאשלח את הדמו?" - the offer goes, and nothing replaces it. The
    // demo is sent only when the customer asks to try it (24.9).
    if (/דמו/.test(what)) return { message: stripped || m, image: null, append: null }
    if (hasImage) return { message: stripped || m, image: null, append: null }
    const shown = new Set([...(lead?.imagesSent || []), ...(lead?.mediaSent || []), ...(lead?.mediaRequested || [])])
    const pick = ['book_open_spread', 'cover_personalised', 'upload_screen'].find(k => !shown.has(k)) || null
    return { message: stripped || m, image: pick, append: pick ? null : null }
}

function containsRepeatedKnownQuestion(message, decision) {
    return (decision.forbiddenRepeats || []).some(field => KNOWN_QUESTION_PATTERNS[field]?.test(normalizedText(message)))
}

export function repeatsKnownSalesQuestion(message, lead = {}) {
    return containsRepeatedKnownQuestion(message, { forbiddenRepeats: knownFacts(lead) })
}

// Question marks inside URLs are not questions. Until 21.9 this turned
// "checkout/?add-to-cart=6271" into "checkout/.add-to-cart=6271" - a dead
// payment link, sent to a customer who had just said yes.
function keepOneQuestion(message, maxQuestions) {
    const urls = []
    const masked = String(message).replace(/https?:\/\/\S+/g, u => {
        urls.push(u)
        return `\u0000${urls.length - 1}\u0000`
    })
    let seen = 0
    const limited = maxQuestions < 1
        ? masked.replace(/\?/g, '.')
        : masked.replace(/\?/g, () => (++seen <= maxQuestions ? '?' : '.'))
    return limited.replace(/\u0000(\d+)\u0000/g, (_, i) => urls[Number(i)])
}

function compactMessage(message) {
    return String(message || '').replace(/\s*\n+\s*/g, ' ').replace(/\s{2,}/g, ' ').trim()
}

const SCRIPTED_ACTIONS = new Set(['first_touch', 'offer_open', 'show_workflow', 'quote_price', 'answer_stands', 'explain_how', 'answer_pages', 'answer_blessing', 'answer_size', 'ack_value', 'free_print', 'send_demo'])

// Drops a question the bot already put from a free answer.
function withoutRepeatedAsks(message, lead) {
    const repeats = [EVENT_ASK, DATE_ASK, PAY_ASK].filter(pattern => asked(lead, pattern))
    if (!repeats.length) return message
    return message.split(/(?<=[.!?])\s+/)
        .filter(sentence => !(sentence.trim().endsWith('?') && repeats.some(pattern => pattern.test(sentence))))
        .join(' ')
}

// Silk-finish or thick paper, and a designer laying out the pages, are not
// things the shop promises (removed 30.11 on the owner's word). The model said
// them anyway and can repeat them from the chat history, so a sentence that
// does is dropped and the plain facts of the book take its place.
// "משי" only as a word of its own: it also sits inside "נמשיך".
const UNBACKED_CLAIM = /גימור\s+משי|נייר[^.!?]{0,40}(?<![א-ת])משי(?![א-ת])|נייר\s+(?:פרימיום|עבה)|דפים\s+עבים|ידי\s+ה?מעצב|מעצבת?\s+(?:אצלנו|שלנו)/
// Stands (the owner, 8.12.2026): the model may have read an older chat that promised them.
const STANDS_CLAIM = /מעמדים\s+מוכנים|(?:כולל(?:ת|ים)?|מקבלים|שולחים|מגיעים)[^.!?]{0,40}מעמד|מעמדים[^.!?]{0,30}(?:כלולים|מגיעים)/
const falseStandsClaim = sentence => STANDS_CLAIM.test(sentence) && !/תוספת/.test(sentence)
const withoutStandsClaim = message => (STANDS_CLAIM.test(message)
    ? message.split(/(?<=[.!?])\s+/).filter(sentence => !falseStandsClaim(sentence)).join(' ')
    : message)
const BOOK_FACT = 'הספר בכריכה קשה, בגודל 22x22 ס״מ.'
function withoutUnbackedClaims(message) {
    if (!UNBACKED_CLAIM.test(message)) return message
    const kept = message.split(/(?<=[.!?])\s+/).filter(sentence => !UNBACKED_CLAIM.test(sentence)).join(' ')
    return kept.includes('כריכה קשה') ? kept : `${BOOK_FACT} ${kept}`.trim()
}

// Every figure the bot may state: the two packages, the add-ons, and a
// package plus up to three of one add-on ("שני ספרים מודפסים" is 990 +
// 290). Until 21.9 only the bare package prices passed, so a customer who
// asked twice what two books cost got the price list twice.
function allowedPrices() {
    const out = new Set()
    for (const p of PACKAGES) {
        out.add(p.price)
        if (p.wasPrice) out.add(p.wasPrice)
        for (const a of ADDONS) for (let n = 1; n <= 3; n += 1) out.add(p.price + n * a.price)
    }
    for (const a of ADDONS) out.add(a.price)
    out.add(STANDS.price)
    out.add(SIZE_UPGRADE.price)
    // The deposit funnel: 90 today, 600 at print approval (690 in total).
    out.add(DEPOSIT.amount)
    out.add(DEPOSIT.balance)
    return out
}
function hasOnlyCurrentCatalogPrices(message) {
    const prices = [...String(message || '').replace(/,/g, '').matchAll(/(?:^|\D)(\d{3,4})(?=\D|$)/g)]
        .map(match => Number(match[1]))
    const current = allowedPrices()
    return prices.length > 0 && prices.every(price => current.has(price))
}

// A model sentence that may precede the deterministic payment line. It
// must add warmth and nothing else: no figure (a wrong price next to the
// right one is worse than no sentence), no link (two links is two ways to
// get it wrong), no question (the customer is paying, not deciding), and
// short enough to read as a remark rather than a pitch.
const WARM_MAX_CHARS = 140
export function warmPaymentOpener(message, decision) {
    const m = compactMessage(message)
    if (!m || m.length > WARM_MAX_CHARS) return null
    if (/https?:\/\/|www\./i.test(m)) return null
    if (/\d{3,}|₪|ש"ח|ש״ח|שקל/.test(m)) return null
    if (m.includes('?')) return null
    if (CALL_LANGUAGE.test(normalizedText(m))) return null
    if (decision && containsRepeatedKnownQuestion(m, decision)) return null
    return m
}

// Over the limit, cut at the end of a sentence rather than mid-word:
// the customer sees a shorter message, not a broken one. A URL that
// straddles the limit means the whole message is unsafe to cut.
function clipMessage(message, maxChars, fallback) {
    if (message.length <= maxChars) return message
    const url = /https?:\/\/\S+/g
    for (const match of message.matchAll(url)) {
        const start = match.index || 0
        const end = start + match[0].length
        if (start < maxChars && end > maxChars) return fallback
    }
    const clipped = message.slice(0, maxChars + 1)
    const sentenceEnd = Math.max(clipped.lastIndexOf('. '), clipped.lastIndexOf('? '), clipped.lastIndexOf('! '), clipped.lastIndexOf('.\n'), clipped.lastIndexOf('?\n'))
    if (sentenceEnd >= Math.floor(maxChars * 0.4)) return clipped.slice(0, sentenceEnd + 1).trim()
    const boundary = clipped.lastIndexOf(' ')
    return clipped.slice(0, boundary >= Math.floor(maxChars * 0.65) ? boundary : maxChars).replace(/[,:;\s]+$/, '').trim()
}

/**
 * Enforce the customer-visible contract after the model has returned.
 * The result is the only object the route may persist or deliver.
 */
// The last look on the mitzvah track, at what is about to be sent, whatever wrote it: a standard
// line (690, the free link, a deposit, the shop) goes to the owner instead of to the lead.
// A short answer to "when do you want the book in your hands" is acknowledged once, then the name or the date.
function choiceAnswer(result, { lead = {}, incomingText = '' }) {
    const way = mz.chosenWay(incomingText)
    if (!way || result.noReply || !mz.isMitzvahLead(lead, incomingText)) return result
    // Only as an answer to the message that asked: the same short words answer other questions too.
    if (!mz.CHOICE_ASKED.test(assistantTexts(lead).at(-1) || '')) return result
    if (lead.eventType && !/mitzvah/.test(lead.eventType)) return result
    const text = mz.chosenReply(way, {
        eventType: lead.eventType,
        needName: lead.designSample?.status === 'offered',
        askDate: !dateIsKnown({ parsed: result, lead, incomingText }) && !asked(lead, DATE_ASK),
        // Printing and delivery take up to 14 working days: an event inside three weeks is not promised.
        tooClose: !!lead.eventDate && Date.parse(lead.eventDate) - Date.now() < 21 * 86_400_000,
    })
    return {
        ...result, messages: [text], handoff: false, handoffReason: null, image: null, openingMediaKeys: [],
        stage: ['offer_sent', 'objection', 'commit_later'].includes(lead.stage) ? lead.stage : 'engaged',
    }
}

export function enforceSalesReply(args = {}) {
    const result = choiceAnswer(enforceReply(args), args)
    const { lead = {}, incomingText = '' } = args
    if (!mz.isMitzvahLead(lead, incomingText) || !mz.NOT_THIS_TRACK.test((result.messages || []).join('\n'))) return result
    return { ...result, messages: [mz.ASK_TEAM], handoff: true, handoffReason: mz.GUARD_REASON, stage: 'handoff', image: null, openingMediaKeys: [] }
}

function enforceReply({ parsed = {}, decision, lead = {}, incomingText = '' } = {}) {
    if (!decision) return parsed
    const mitzvah = mz.isMitzvahLead(lead, incomingText)
    if (decision.nextBestAction === 'silence'
        || decision.conversationKind === 'paused'
        || decision.conversationKind === 'customer') {
        return {
            ...parsed,
            messages: [],
            stage: lead.stage || 'handoff',
            handoff: false,
            handoffReason: null,
            noReply: true,
        }
    }

    // The model can discover an unknown fact after the initial decision.
    // Sales copy must never erase that handoff or append a checkout to it.
    const unresolvedCheckoutQuestion = decision.intent === 'question_before_checkout'
        && (!(parsed.messages || []).length || hasCheckoutLink((parsed.messages || []).join(' ')))
    if ((parsed.handoff === true || decision.nextBestAction === 'handoff_question' || unresolvedCheckoutQuestion)
        && !['close_lost', 'handoff_own_print', 'free_print', 'answer_stands', 'answer_pages', 'answer_blessing', 'answer_size', 'ack_value', 'handoff_stands', 'send_demo', 'mitzvah_order', 'answer_handwriting', 'explain_how'].includes(decision.nextBestAction)) {
        return applyCustomerTiming({ result: {
            ...parsed,
            messages: ['השאלה הזו צריכה בדיקה של הצוות. אני מעבירה אותה עם פרטי השיחה כדי לקבל תשובה מדויקת.'],
            stage: 'handoff', handoff: true,
            handoffReason: parsed.handoffReason || 'נדרשת תשובה מאומתת לשאלה האחרונה של הלקוח',
            image: null, openingMediaKeys: [], noReply: false,
        }, decision, lead, incomingText })
    }
    if (decision.nextBestAction === 'send_payment_link' && !confirmedPackageId(lead, incomingText)) {
        decision = { ...decision, nextBestAction: 'clarify_package' }
    }

    const fallback = deterministicMessage({ parsed, decision, lead, incomingText })
    // The route lifts inline image markers before calling here; doing it
    // again costs nothing and protects any other caller.
    const inline = liftInlineImageMarkers(parsed.messages)
    let liftedImage = !parsed.image && inline.image ? inline.image : null
    const candidates = inline.messages
        .map(compactMessage)
        .map(withoutUnbackedClaims)
        .map(mitzvah ? message => message : withoutStandsClaim)
        .map(message => withoutRepeatedAsks(message, lead))
        .filter(Boolean)
        .slice(0, Math.max(1, decision.maxMessages || 1))

    // The first message carries the reply; if it is unusable the whole
    // turn falls back to the deterministic line, exactly as before.
    // A later message that misbehaves is merely dropped — no reason to
    // throw away a good answer over a bad postscript.
    const mustUseDeterministic = (
        decision.nextBestAction === 'close_lost'
        || decision.nextBestAction === 'offer_call'
        || decision.nextBestAction === 'answer_handwriting'
        || decision.nextBestAction === 'diagnose_checkout'
        || decision.nextBestAction === 'send_payment_link'
        || decision.nextBestAction === 'send_demo'
        || decision.nextBestAction === 'handoff_print'
        || decision.nextBestAction === 'handoff_own_print'
        || decision.nextBestAction === 'handoff_stands'
        || decision.nextBestAction === 'mitzvah_order'
        || (mitzvah && mz.NOT_THIS_TRACK.test(candidates.join('\n')))
        || decision.nextBestAction === 'present_offer'
        || SCRIPTED_ACTIONS.has(decision.nextBestAction)
        || decision.nextBestAction === 'quote_price'
        || decision.nextBestAction === 'handle_objection'
        || ['clarify_package', 'confirm_checkout', 'clarify_quantity', 'respect_timing', 'sign_off'].includes(decision.nextBestAction)
        || (decision.nextBestAction !== 'send_payment_link' && hasCheckoutLink(candidates.join(' ')))
        || (decision.intent === 'price' && !hasOnlyCurrentCatalogPrices(candidates.join('\n')))
        || candidates.length === 0
        || CALL_LANGUAGE.test(normalizedText(candidates[0]))
        || hasMixedScript(candidates[0])
        || containsRepeatedKnownQuestion(candidates[0], decision)
    )
    // A model answer thrown away is invisible in the chat; say which rule did it.
    if (mustUseDeterministic && !SCRIPTED_ACTIONS.has(decision.nextBestAction) && (parsed.messages || []).length) {
        const rule = !candidates.length ? 'empty'
            : CALL_LANGUAGE.test(normalizedText(candidates[0])) ? 'call-language'
                : hasMixedScript(candidates[0]) ? 'mixed-script'
                    : containsRepeatedKnownQuestion(candidates[0], decision) ? 'repeated-question'
                        : hasCheckoutLink(candidates.join(' ')) ? 'checkout-link' : 'policy'
        if (rule !== 'policy') console.warn('[sales-agent] model answer replaced', rule)
    }
    // The payment line itself stays deterministic (right price, right
    // link, always), but "ספר מודפס עולה ₪990… לתשלום מאובטח:" on its own
    // is a vending machine. If the model wrote a short human sentence with
    // no numbers, no link and no question in it, it goes out first and the
    // link follows as its own bubble.
    const warmLead = decision.nextBestAction === 'send_payment_link'
        ? warmPaymentOpener(candidates[0], decision)
        : null
    let messages = mustUseDeterministic
        ? (warmLead ? [warmLead, fallback] : [fallback])
        : [
            candidates[0],
            ...candidates.slice(1).filter(m =>
                !CALL_LANGUAGE.test(normalizedText(m))
                && !hasMixedScript(m)
                && !containsRepeatedKnownQuestion(m, decision)),
        ]

    // An offer to send something becomes the thing itself.
    let appended = null
    if (!mustUseDeterministic) {
        messages = messages.map(m => {
            const r = resolveOfferToSend(m, { lead, hasImage: !!parsed.image || !!liftedImage })
            if (r.image && !liftedImage) liftedImage = r.image
            if (r.append && !appended) appended = r.append
            return r.message
        }).filter(Boolean)
        if (appended && messages.length < Math.max(1, decision.maxMessages || 1)) messages.push(appended)
        else if (appended) messages[messages.length - 1] = `${messages[messages.length - 1]} ${appended}`.trim()
        if (!messages.length) messages = [fallback]
    }

    // One question budget for the whole reply, not per bubble.
    let questionBudget = decision.maxQuestions
    messages = messages.map(m => {
        const kept = keepOneQuestion(compactMessage(m), questionBudget)
        questionBudget = Math.max(0, questionBudget - (kept.match(/\?/g) || []).length)
        return kept
    })

    const hadQuestion = messages.some(m => m.includes('?'))
    const first = clipMessage(messages[0], decision.maxChars, compactMessage(fallback))
    const rest = messages.slice(1)
        .map(m => clipMessage(m, decision.maxChars, ''))
        .filter(Boolean)
    let out = [first, ...rest]
    // A clipped answer without its question still beats the last-resort line.
    if (hadQuestion && !out.some(m => m.includes('?')) && fallback.includes('?')
        && !(out[0] && fallback === lastResortMessage({ parsed, lead, incomingText }))) {
        out = [compactMessage(fallback)]
    }
    if (!out[0]) out = [clipMessage(compactMessage(fallback), decision.maxChars, '')].filter(Boolean)

    const result = {
        ...parsed,
        messages: out,
        image: parsed.image || liftedImage || null,
        noReply: false,
    }
    if (result.stage === 'ready_to_pay' && lead.stage !== 'ready_to_pay'
        && !['send_payment_link', 'diagnose_checkout'].includes(decision.nextBestAction)) {
        result.stage = lead.stage || 'engaged'
    }
    if (['clarify_package', 'confirm_checkout', 'clarify_quantity'].includes(decision.nextBestAction)) {
        result.stage = lead.stage || 'engaged'
        result.packageInterest = lead.packageInterest || null
        result.image = null
        result.openingMediaKeys = []
    }
    if (decision.nextBestAction === 'respect_timing') {
        result.image = null
        result.openingMediaKeys = []
        result.objectionRaised = false
    }
    if (decision.nextBestAction === 'show_workflow') {
        result.stage = ['offer_sent', 'objection', 'commit_later'].includes(lead.stage) ? lead.stage : 'engaged'
        result.image = null
        result.openingMediaKeys = []
    }
    if (SCRIPTED_ACTIONS.has(decision.nextBestAction)) {
        // Written line by line: the line breaks survive, and the only picture
        // of a first reply is the one the opening plan adds.
        result.messages = [deterministicMessage({ parsed: result, decision, lead, incomingText })]
        // One picture in a chat: with the first reply (the opening plan adds it), or here when the event is named.
        const named = decision.nextBestAction === 'show_workflow' && eventTypeOf(incomingText)
        result.image = named && !seenImages(lead).size ? pickEventImage(named, lead) : null
        result.openingMediaKeys = []
        result.handoff = false
        result.handoffReason = null
        if (decision.nextBestAction === 'first_touch') result.stage = mentionsPrice(incomingText) ? 'offer_sent' : 'engaged'
        // A model that asked for a person must not pause the chat over a question already answered.
        if (['answer_stands', 'answer_pages', 'answer_blessing', 'answer_size', 'ack_value', 'send_demo', 'explain_how'].includes(decision.nextBestAction)) result.stage = !lead.stage || lead.stage === 'new' ? 'engaged' : lead.stage
        if (decision.nextBestAction === 'free_print') result.stage = readyToPay({ decision, lead, incomingText }) ? 'ready_to_pay' : lead.stage || 'engaged'
        // No offer goes out with the date any more (3.12.2026), so it is not an "offer_sent" chat.
        if (decision.nextBestAction === 'offer_open') result.stage = ['offer_sent', 'objection', 'commit_later'].includes(lead.stage) ? lead.stage : 'engaged'
        if (['first_touch', 'offer_open'].includes(decision.nextBestAction) && !isCustomerDeferral(incomingText)) {
            result.customerDeferred = false
            result.callbackPromised = null
        }
    }
    if (['affirmative', 'positive_signal'].includes(decision.intent) && decision.nextBestAction !== 'send_payment_link') {
        if (decision.nextBestAction !== 'show_proof') result.stage = lead.stage || 'engaged'
        result.packageInterest = lead.packageInterest || null
    }
    // The event named in this message is a fact whether or not the model
    // wrote it into event_type.
    const namedEvent = eventTypeOf(incomingText)
    if (namedEvent && !result.eventType) result.eventType = namedEvent

    // The offer and the price answer go out with the picture of a book
    // from their kind of event; the price objection with an open spread.
    // Never a picture they already got.
    if (['present_offer', 'quote_price'].includes(decision.nextBestAction)) {
        result.image = decision.nextBestAction === 'present_offer' ? pickEventImage(result.eventType || lead.eventType, lead) : null
        result.stage = 'offer_sent'
        result.handoff = false
        result.handoffReason = null
    }
    // On the mitzvah track an offer that hands over the sample link goes with that book's own picture.
    if (mitzvah && ['show_workflow', 'present_offer'].includes(decision.nextBestAction)
        && result.messages.join(' ').includes(DEMO.link)) result.image = null
    if (decision.nextBestAction === 'handle_objection') {
        // The page goes with the first price objection only; the
        // concession and the plain price stand on their own.
        const firstPriceObjection = isPriceObjection(incomingText) && !(lead?.objectionCount > 0) && !concessionOffered(lead)
        result.image = firstPriceObjection ? pickUnseen(['book_open_spread', ...(EVENT_IMAGES[result.eventType || lead.eventType] || []).filter(k => /^pages_/.test(k)), 'cover_personalised'], lead) : null
        result.stage = 'objection'
        result.objectionRaised = true
        result.handoff = false
        result.handoffReason = null
    }
    if (decision.nextBestAction === 'offer_call') {
        result.handoff = true
        result.handoffReason = 'הלקוח ביקש שיחת טלפון. תתקשר היום.'
        result.image = null
        result.openingMediaKeys = []
        result.stage = 'handoff'
    }
    if (decision.nextBestAction === 'handoff_print') {
        result.handoff = true
        result.handoffReason = result.handoffReason || 'הלקוח רוצה להדפיס קובץ מוכן - צריך תמחור ידני'
        result.image = null
        result.openingMediaKeys = []
    }
    if (decision.nextBestAction === 'handoff_own_print') {
        result.handoff = true
        result.handoffReason = 'מבקשים להדפיס ספר שנפתח בחינם: לשלוח קישור לתשלום, לא את עמוד המכירה'
        result.stage = 'handoff'
        result.image = null
        result.openingMediaKeys = []
    }
    if (decision.nextBestAction === 'mitzvah_order') {
        result.handoff = true
        result.handoffReason = namesAnotherSum(incomingText) ? `נקבו בסכום אחר («${incomingText}»): להחליט על המחיר ולחזור אליהם` : mz.ORDER_REASON
        result.stage = 'handoff'
        result.image = null
        result.openingMediaKeys = []
    }
    if (decision.nextBestAction === 'handoff_stands') {
        result.handoff = true
        result.handoffReason = `רוצים להוסיף ${STANDS.name} (${STANDS.price} ₪): לגבות ולתאם`
        result.stage = 'handoff'
        result.image = null
        result.openingMediaKeys = []
    }
    if (decision.nextBestAction === 'send_demo') {
        result.image = null
        result.openingMediaKeys = []
        if (['opening_completed', 'new'].includes(result.stage)) result.stage = 'engaged'
    }
    // The model can recognize buying intent; it cannot observe money.
    // Only the paid WooCommerce boundary may persist closed_won.
    if (result.stage === 'closed_won' && lead.paymentVerified !== true) {
        result.stage = decision.intent === 'payment_intent' ? 'ready_to_pay' : (lead.stage || 'engaged')
    }
    // "הבנתי, תודה" is not a no. On 20.9 the model closed a February bar
    // mitzvah as closed_lost after exactly that line, which is terminal:
    // no follow-up ever goes out again. Only the customer can close a lead
    // (negative_exit) - a polite pause keeps its stage and gets chased.
    if (result.stage === 'closed_lost' && decision.intent !== 'negative_exit') {
        result.stage = decision.intent === 'objection' ? 'objection' : (lead.stage || 'engaged')
        if (result.stage === 'opening_completed' || result.stage === 'new') result.stage = 'engaged'
    }
    if (decision.nextBestAction === 'close_lost') {
        result.stage = 'closed_lost'
        result.handoff = false
        result.handoffReason = null
        result.image = null
        result.openingMediaKeys = []
        delete result.notifyOwner
    } else if (decision.nextBestAction === 'send_payment_link') {
        result.stage = 'ready_to_pay'
        result.handoff = false
        result.handoffReason = null
        result.image = null
        result.openingMediaKeys = []
        result.packageInterest = packageFor({ parsed, lead, incomingText }).id
    } else if (decision.nextBestAction === 'diagnose_checkout') {
        result.image = null
        result.openingMediaKeys = []
    }
    const demoLink = demoLinkFor(knownEvent({ parsed, lead, incomingText }))
    if (owesDemoLink({ result, decision, incomingText, demoLink })) {
        const last = result.messages.length - 1
        result.messages = result.messages.map((m, i) => i === last ? `${m} לדפדוף בספר לדוגמה: ${demoLink}` : m)
    }
    return applyCustomerTiming({ result, decision, lead, incomingText })
}

// Someone who asks to see the book gets the demo link whether or not the model
// remembered it (30.11: "יש סרטון של הספר מבפנים?" was answered with "אין").
// A question about the sign sample is not about the book.
const ASKS_TO_SEE = /דוגמ|סרטון|וידאו|מבפנים|לדפדף/
function owesDemoLink({ result, decision, incomingText, demoLink = DEMO.link }) {
    const asked = normalizedText(incomingText)
    if (!ASKS_TO_SEE.test(asked) || /שלט/.test(asked)) return false
    if (result.handoff || !result.messages?.length) return false
    if (['close_lost', 'send_payment_link', 'diagnose_checkout', 'free_print'].includes(decision.nextBestAction)) return false
    return !result.messages.some(m => m.includes(demoLink))
}

export default decideSalesTurn
