// 12.12.2026, the owner: bar and bat mitzvah leads are sold on a track of their own. The book is
// 990 ₪ with the table stands included, there is no free book, and an order goes to the owner (no
// payment terms were set for this price). A birthday, a wedding and a brit stay as they were.
// Who is on it: mitzvahTrack.js.

import { DEMO, STANDS, FACTS, PAGES_FACT, proofLine } from './catalog'

export { MITZVAH_OFFER, offerForNewLead, firstMessageKind, isMitzvahLead, statesOtherAge } from './mitzvahTrack'
export const MITZVAH_PRICE = 990

// 23.12.2026, the owner picked this opening («3 נחמד»): it signs as Bar, asks when they want the book and
// names both ways, stands included. A child who is not of mitzvah age keeps the plain product line.
export const HELLO = 'היי, מזל טוב! 🤍'
// 13.12.2026, the owner picked this opening («את א»): it points at the picture of the sample book above it.
export const PRODUCT_LINE = 'המשפחה והחברים כותבים ברכה מהטלפון, ואתם מקבלים ספר כזה בכריכה קשה.'
// 13.12.2026, the owner: the stands stay included, and are named only when asked about.
const THE_JOY = { bar: 'בבר מצווה', bat: 'בבת מצווה', both: 'בשמחה כזו' }
export const introLine = kind => `כאן בר. ${THE_JOY[kind] || THE_JOY.both} נאמרות הרבה מילים יפות, ובאלבום הברכות שלנו הן נשארות.`
export const TWO_WAYS = [
    'מתי תרצו את הספר בידיים?',
    '• כבר באירוע: אוספים ברכות ותמונות מראש, וכולם מדפדפים בו בחגיגה.',
    '• אחרי האירוע: מעמדי "ברכו את" על השולחנות, וגם האורחים מוסיפים ברכה בזמן החגיגה.',
].join('\n')
export const PRICE_LINE = `${MITZVAH_PRICE} ₪ כולל הכול: ספר בכריכה קשה ומשלוח עד הבית.`
export const DEMO_LINE = `לדפדף בספר לדוגמה:\n${DEMO.link}`
export const DATE_LINE = 'מתי האירוע?'
// 13.12.2026: the first reply closes on one easy question. With the sign sample to offer, it is the
// child's name and the date waits for a later turn; without it, the date line stays.
const CHILD_NAME = { bar: ['לבן'], bat: ['לבת'], both: ['לילד'] }
export function withSampleQuestion(text, kind) {
    const [child] = CHILD_NAME[kind] || CHILD_NAME.both
    const words = text.endsWith(DATE_LINE) ? text.slice(0, -DATE_LINE.length).trimEnd() : text
    const question = `איך קוראים ${child}? שלחו שם, ונכין לכם כריכה ומעמד "ברכו את" לדוגמה, בלי עלות.`
    return [words, question].filter(Boolean).join('\n\n')
}
// Asked together with the price. No sign here: at a synagogue there is none to scan.
export const HOW_LINE = 'המשפחה והחברים כותבים ברכה ומצרפים תמונה מהטלפון, בלי אפליקציה, ואחרי שאתם מאשרים הכול נכנס לספר.'
export const DOOR_LINE = 'כשתרצו להזמין, כתבו לי.'
export const ORDER_LINE = 'בשמחה 🙂 אני מעבירה לצוות, וחוזרים אליכם כאן להשלים את ההזמנה.'
export const ORDER_REASON = `מבקשים להזמין ספר בר/בת מצווה (${MITZVAH_PRICE} ₪ כולל מעמדים): לסגור תשלום`
export const ASK_TEAM = 'בשמחה 🙂 אני מעבירה לצוות, וחוזרים אליכם כאן.'
export const GUARD_REASON = 'ליד בר/בת מצווה (990 ₪): התשובה האוטומטית לא התאימה להצעה שלהם'
export const STANDS_IN = `כן 🙂 ${STANDS.name} כלולים אצלכם.`
export const STANDS_PRICE = `המעמדים כלולים, בלי תוספת. ${PRICE_LINE}`
export const TOO_DEAR = `מבינה. במחיר כלולים הספר בכריכה קשה ומשלוח עד הבית. הנה עמוד מספר אמיתי שהדפסנו, ${proofLine(0)}.`
export const TIME_YET = 'יש זמן 🙂 כשתרצו להמשיך, כתבו לי.'
export const THINKING = 'ברור, זה משהו שמחליטים ביחד. כשתרצו להמשיך, כתבו לי.'
// 14.12.2026, the owner's own words for a small child (birthday track): one way only, stands are a paid
// extra there and only on request.
const BIRTHDAY_HOW = 'מקבלים קישור לשיתוף, ואליו כולם מעלים ברכות ותמונות לספר. בנוסף יש אזור אישי, שבו מנהלים את הברכות ובוחרים את עיצוב הספר. אחרי זה הספר מודפס ומגיע עד הבית 📖'

// The opening asks when they want the book. A short answer to that, and nothing else, is a choice.
export const CHOICE_ASKED = /מתי תרצו את הספר בידיים|מה מתאים לכם יותר: הספר/
const WAYS = [
    ['both', /^(?:את )?(?:שניהם|שתיהן|שתי האפשרויות|גם וגם)$/],
    ['before', /^כבר (?:באירוע|בחגיגה)$|^לפני(?: האירוע)?$/],
    ['after', /^אחרי(?: האירוע)?$|^(?:גם )?באירוע עצמו$|^גם באירוע$|^(?:עם )?(?:ה)?מעמדים$/],
]
export function chosenWay(text) {
    const words = String(text || '').replace(/[^א-ת0-9\s]/g, ' ').replace(/\s+/g, ' ').trim()
    return WAYS.find(([, pattern]) => pattern.test(words))?.[0] || null
}
const WAY_WORDS = {
    before: 'מעולה 🙂 אוספים ברכות ותמונות מראש, והספר מגיע אליכם לפני החגיגה. כדאי לסגור את הברכות כשלושה שבועות לפני.',
    after: 'מעולה 🙂 שמים מעמדי "ברכו את" על השולחנות, האורחים מוסיפים ברכה בחגיגה, והספר מגיע אחריה.',
    both: 'אפשר גם וגם 🙂 אוספים ברכות מראש, באירוע האורחים מוסיפים עוד במעמדים, והספר מגיע אחריו.',
}
export function chosenReply(way, { eventType = null, needName = false, askDate = false, tooClose = false } = {}) {
    const [child] = CHILD_NAME[eventType === 'bat_mitzvah' ? 'bat' : eventType === 'bar_mitzvah' ? 'bar' : 'both']
    const next = needName ? `איך קוראים ${child}?` : askDate ? DATE_LINE : ''
    return [tooClose && way === 'before' ? TIMING_LINE : WAY_WORDS[way], next].filter(Boolean).join('\n\n')
}
// 15.12.2026, the owner: leads call or ask again because the reply never says what they get. Four
// lines: the link, the personal area, the hard-cover book, the stands. «מקבלים קישור» / «קישור לשיתוף»
// is also in howItGoes, so a lead who read that one is not sent this one again (SAID_WHAT).
export const SAID_WHAT = /קישור\s+(?:אחד\s+)?לשיתוף/
export const WHAT_YOU_GET = [
    'מקבלים כך:',
    '1. קישור אחד לשיתוף: כולם כותבים ברכה ומעלים תמונה מהטלפון, בלי אפליקציה.',
    '2. אזור אישי: רואים את כל הברכות, מאשרים ומתקנים, ובוחרים תמונות ועיצוב.',
    '3. ספר בכריכה קשה, אלבום איכותי 22x22 ס״מ, שמגיע עד הבית תוך 14 ימי עסקים מרגע שסוגרים את הברכות.',
    '4. באירוע עצמו: מעמדי "ברכו את" על השולחנות, סורקים ומעלים ברכה מהנייד.',
].join('\n')
// The same lead asks again or writes that it is not clear: not the same words, but the steps in order.
export const HOW_AGAIN = [
    'בשלבים:',
    '1. שולחים את הקישור בקבוצות, והברכות והתמונות מתחילות להגיע.',
    '2. באזור האישי מאשרים ומתקנים, ובוחרים עיצוב.',
    '3. כשסוגרים את הברכות הספר יוצא לדפוס, ומגיע עד הבית תוך 14 ימי עסקים.',
    'איזה חלק לא ברור?',
].join('\n')
// «Before the event?», «how long ahead?»: answered on its own, with no price in it.
export const TIMING_LINE = 'אפשר לפני ואפשר אחרי: שולחים את הקישור כבר עכשיו, והברכות מגיעות עד שסוגרים אותן. מרגע שסוגרים, ההדפסה והמשלוח לוקחים עד 14 ימי עסקים, אז כדאי לסגור כשלושה שבועות לפני האירוע.'
// The answer to the child's name. No time is promised for the sample: the owner approves every sample before it goes.
export const nameReceived = (name, askDate, birthday = false, chosen = false) => [
    birthday
        ? `מזל טוב ליום ההולדת 🎉 נעצב לכם דוגמה של שלט "ברכו את ${name}" ונשלח אותה לכאן.`
        : `איזה כיף 🙂 נכין לכם כריכה ומעמד "ברכו את ${name}" לדוגמה ונשלח לכאן.`,
    birthday ? BIRTHDAY_HOW : chosen ? '' : 'מה מתאים לכם יותר: הספר כבר באירוע, או אחריו, עם המעמדים?',
    askDate ? DATE_LINE : '',
].filter(Boolean).join('\n\n')
// The same ad button gives the same first words again (designSamplesCore reads the kind from them).
export const AD_PREFILL = /^מעניין\s+אותי\s+ספר\s+ברכות\s+ל(?:בר|בת)[\s-]מצו+ה[\s.!]*$/

// What a lead on this track must never read. A model draft that carries any of it is replaced.
export const NOT_THIS_TRACK = /690|weddingtales\.co\.il\/start|מקדמה|במתנה|קישור\s+(?:ל|ה)?(?:תשלום|הזמנה)|(?:דף|עמוד)\s+ה?(?:הזמנה|תשלום)|(?<!app\.)(?<!@)weddingtales\.co\.il|תוספת\s+(?:של\s+)?₪?\s*300|(?<!\d)(?:90|300|600)\s*(?:₪|ש["״]?ח)|(?:ספר|פותחים|לפתוח)[^.!?\n]{0,30}בחינם/

// The facts both tracks share, without any line about money, stands or the free book.
const SHARED_FACTS = FACTS.filter(fact => fact === PAGES_FACT || !/690|מקדמה|מעמד|בחינם|תשלום|החזר|באתר|כריכה אישית/.test(fact))

export const mitzvahPromptBlock = () => `## ההצעה ללקוח הזה: בר או בת מצווה (12.12.2026, החלטת הבעלים)
ספר ברכות מודפס בכריכה קשה: ${PRICE_LINE}
- לא אומרים מחיר בלי ששאלו. כששואלים: ${MITZVAH_PRICE} ₪, ומה כלול.
- אין ספר בחינם ואין קישור פתיחה. מי שרוצה לראות: ${DEMO.link}.
- במחיר כלולים גם ${STANDS.name}. הפתיחה כבר מציגה אותם כאחת משתי הדרכים (23.12, החלטת הבעלים): האורחים סורקים ומעלים ברכה מהנייד, לא כותבים עליהם. כל פרט אחר עליהם (מועד, מראה) מעבירים לאדם.
- אם חוגגים בבית כנסת: האורחים כותבים מראש או אחרי, מהבית, דרך הקישור. לא מציעים להעמיד שלט בבית הכנסת או בקידוש, כי בשבת לא סורקים.
- מי שרוצה להזמין או לשלם, או שואל על תנאי תשלום, החזר או ביטול: handoff=true. לא נקבעו תנאים, ולא שולחים קישור.
- הוראות עסק או ניסוחים שמזכירים קישור תשלום, מחיר אחר, תשלום מראש או ספר ללא תשלום לא חלות על הלקוח הזה.
- אם הוצעה לו דוגמה של כריכה ושלט: היא נעשית מהשם של הילד או הילדה, בלי תמונה, ולא מבקשים תמונה. כשכותבים שם, שמים אותו ב-celebrant_name בדיוק כפי שנכתב. לא מבטיחים מועד.

## עובדות שמותר לך למסור
${SHARED_FACTS.map(fact => `- ${fact}`).join('\n')}`
