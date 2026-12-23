// The words and small helpers the lead-review screen shares between the server (which fills `row.review`)
// and the browser (the person window). No imports on purpose: a client file imports this one, and it
// must never pull the bot's runtime (Firestore, models) into the bundle.

const TIME_ZONE = 'Asia/Jerusalem'

// ── Israel clock ────────────────────────────────────────────────────

const DAY_PARTS = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' })
const CLOCK = new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

// 'YYYY-MM-DD' of the Israel calendar day.
export const israelDay = ms => DAY_PARTS.format(new Date(ms))
// 'HH:MM' on the Israel clock.
export const israelTime = ms => CLOCK.format(new Date(ms))
// '28.12' (no zero padding, the way the rest of the screen writes dates).
export const dayMonth = iso => `${Number(String(iso).slice(8, 10))}.${Number(String(iso).slice(5, 7))}`
// '28.12 ב-17:30'
export const israelStamp = ms => `${dayMonth(israelDay(ms))} ב-${israelTime(ms)}`

// ── The state labels (the contract: exactly these four, plus the quiet ones) ──

export const LABELS = Object.freeze({
    today: time => `תצא היום ב-${time}`,
    waiting: 'מחכה לך',
    until: day => `מחכה עד ${day}`,
    closed: 'נסגר',
    held: 'אני מטפל',
    unreviewed: 'עוד לא נסקר',
    sent: 'נשלחה, מחכים לתשובה',
    cancelled: 'ההודעה בוטלה',
    next: 'ממתין לסקירה הבאה',
    stale: 'הליד כתב אחרי הסקירה, ממתין לסקירה חדשה',
    tooOld: 'ההודעה התיישנה, ממתין לסקירה חדשה',
    willCancel: 'ההודעה תבוטל: נשלחה הודעה אחרי שנכתבה',
    sample: 'ההודעה תבוטל: מחכים לדוגמה שלנו',
})

export const DECISION_WORDS = Object.freeze({
    send: 'לשלוח הודעה', wait: 'לחכות', owner: 'להביא אותך', close: 'לסגור',
})

// What the reviewer wrote as `why` when it could not decide. Anything else is the reviewer's own sentence.
const WHY_CODES = Object.freeze({
    unreadable: 'הסקירה לא נקראה כמו שצריך, ולכן ההחלטה אצלך.',
})
export const whyText = why => {
    const text = typeof why === 'string' ? why.trim() : ''
    return WHY_CODES[text] || text
}

// Why a plan that is written does not go out, from `review.heldReason`.
export const heldText = reason => {
    const text = String(reason || '')
    if (text === 'fallback') return 'הטיוטה נכתבה במודל הגיבוי ולכן לא תצא בלי אישור מהמערכת.'
    if (text === 'template-not-tested') return 'ההודעה מחוץ ל-24 שעות, והתבנית עוד לא נבדקה בהודעת ניסוי, ולכן לא תצא.'
    if (text === 'plan-too-old') return 'התוכנית ישנה מדי ולא תצא.'
    if (text.startsWith('template')) return 'תבנית ההודעה מחוץ ל-24 שעות עוד לא מוכנה לשליחה.'
    if (text.startsWith('checks:')) return 'ההודעה לא עברה את בדיקות הבטיחות ולכן לא תישלח.'
    return 'ההודעה מחכה ולא תישלח כרגע.'
}

export const NOTES = Object.freeze({
    notSending: 'מצב צל: שום הודעה לא נשלחת בינתיים. כך נראית ההודעה שהייתה יוצאת.',
    noStart: 'השליחה עוד לא הופעלה עד הסוף (אין תאריך התחלה), ולכן ההודעה לא תצא.',
    oldLead: 'ליד ישן: ההודעה לא תצא בלי אישור שלך.',
    released: 'ההודעה הראשונה אחרי ששחררת את הליד לא תצא בלי אישור שלך.',
    laterNoDay: 'הליד ביקש שנחזור אליו מאוחר יותר, בלי תאריך ברור, ולכן ההודעה לא תצא מעצמה.',
    sample: 'הליד מחכה לדוגמה שלנו, ולכן ההודעה הזאת תבוטל בריצה הבאה.',
    failed: 'השליחה לא אושרה, ייתכן שההודעה כבר הגיעה לליד. כדאי לבדוק בוואטסאפ לפני שמנסים שוב.',
    blocked: 'ההודעה שנכתבה לא עברה את הבדיקות ולכן לא תישלח.',
    noSlot: 'אין כרגע מועד שבו ההודעה יכולה לצאת (מגבלת הודעות ברצף או ימי חופשה).',
    stale: 'הליד כתב אחרי הסקירה. תיכתב סקירה חדשה.',
    tooOld: 'ההודעה חיכתה יותר מדי זמן ולכן לא תצא. תיכתב סקירה חדשה.',
    botOff: 'הבוט כבוי: ההודעה לא תצא.',
    noMessage: 'בתוכנית הזאת אין הודעה לשלוח, ולכן שום דבר לא יצא.',
    willCancel: 'נשלחה הודעה לליד אחרי שההודעה הזאת נכתבה (למשל מהטלפון או דוגמה), והיא תבוטל בריצה הבאה.',
    fallback: 'הטיוטה נכתבה במודל הגיבוי.',
    due: 'הגיע המועד שנקבע לחזור לליד.',
})

// ── The window ──────────────────────────────────────────────────────

export const BY_HAND_WARNING = 'לפני שעונים לליד הזה ידנית מהטלפון של העסק, צריך ללחוץ על "אני מטפל". '
    + 'תשובות שנכתבות מהטלפון לא מגיעות למערכת, ובלי זה עלולה לצאת הודעה אוטומטית על שיחה שכבר נענתה.'

export const QUESTIONS = Object.freeze({
    cancel: 'לא לשלוח את ההודעה הזאת? היא לא תצא.',
    approve: 'לאשר ולשלוח את ההודעה? היא תצא בריצת השליחה הקרובה.',
    approveOn: day => `לאשר ולשלוח את ההודעה? היא לא תצא לפני ${day}.`,
    // The hold may arrive a moment after a message was already on its way: it is not promised away.
    hold: 'לקחת את הליד אליך? המערכת לא תתחיל הודעה חדשה אליו עד שתשחרר. אם הודעה כבר יצאה לדרך ברגע הזה, ייתכן שהיא תגיע.',
    release: 'לשחרר את הליד? המערכת תחזור לטפל בו ותכתוב לו סקירה חדשה.',
})

// The server's answers on the owner actions, in words.
export const REVIEW_REFUSALS = Object.freeze({
    'not-held': 'הליד כבר לא מוחזק.',
    'no-live-plan': 'אין הודעה מתוכננת לעצור. ייתכן שכבר יצאה.',
    'not-awaiting-approval': 'ההודעה לא מחכה לאישור.',
    'plan-too-old': 'ההודעה חיכתה יותר מדי זמן. תיכתב סקירה חדשה.',
    'plan-changed': 'ההודעה התחלפה בינתיים. כדאי לרענן ולקרוא אותה שוב.',
    'no-guidance': 'ההנחיה הזאת כבר לא שמורה.',
    'no-lead': 'הליד לא נמצא.',
    'bad-text': 'צריך לכתוב תשובה.',
    'write-failed': 'השמירה נכשלה. אפשר לנסות שוב.',
})

// What the review card of a row offers. `review` is `row.review`; null means the row has none.
export function panelModel(review) {
    if (!review) return null
    return {
        cancel: Boolean(review.planWaiting),
        // A held lead gets nothing from the system, so there is nothing to approve into a send.
        approve: Boolean(review.needsApproval) && !review.held,
        hold: !review.held,
        release: Boolean(review.held),
        answer: Boolean(review.question),
        warning: BY_HAND_WARNING,
    }
}

export const sendsLine = sends => {
    if (!sends?.count) return 'עוד לא נשלחה אליו הודעה יזומה.'
    const many = sends.count === 1 ? 'נשלחה הודעה יזומה אחת' : `נשלחו ${sends.count} הודעות יזומות`
    return `${many}${sends.lastAtMs ? `, האחרונה ב-${israelStamp(sends.lastAtMs)}` : ''}.`
}
