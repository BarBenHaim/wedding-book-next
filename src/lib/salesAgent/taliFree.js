// טלי's second road (the owner, 27.12.2026), for bar and bat mitzvah leads while TALI_PAY_AT_END is on:
// she asks the name, shows the cover with it, asks the date and opens the book free. Money is spoken
// of only when asked, in the owner's words. Link only: no printed code and nothing for the tables.
// Pure: taliFreeRun.js opens the book, the reply route sends and saves.
import { PRINT_LAUNCH_ENDS_MS, PRINT_LAUNCH_PRICE, PRINT_LIST_PRICE } from '@/lib/onboarding'
import { DEMO } from './catalog'
import { firstMessageKind } from './mitzvahTrack'
import {
    AGREED, CALL, DATED, DISCOUNT, EXPENSIVE, GREETING, HOW, IS_BOT, LATER_PAY, NOT_SET, PAID, PAY_MEANS, PREFILL, PRICE,
    QUESTION, REFUSAL, SEE, SHORT_REFUSAL, THINKING, TIME_OR_NAME, TIME_PHRASE, UPFRONT, bare, childNameIn, onlyAck,
} from './tali'

const INTRO = 'כאן טלי, העוזרת הדיגיטלית של Wedding Tales'
const OWNER = 'בר מהצוות'
const EVENT = { bar: 'הבר מצווה', bat: 'הבת מצווה' }
const NAME_QUESTION = { bar: 'איך קוראים לבן?', bat: 'איך קוראים לבת?' }
const dateQuestion = kind => `מתי ${EVENT[kind]}? אם עוד לא סגרתם, אפשר לכתוב "עוד לא סגרנו".`
const HOW_IT_WORKS = 'איך זה עובד: שולחים לאורחים קישור, כל אחד כותב ברכה ומעלה תמונה מהטלפון, והכל נאסף לספר מודפס בכריכה קשה.'

/** The price, as the owner worded it. A book already open keeps its own. */
export const freePriceLine = ({ locked = null, nowMs = Date.now() } = {}) => {
    const later = !locked && nowMs < PRINT_LAUNCH_ENDS_MS
    const amount = locked || (later ? PRINT_LAUNCH_PRICE : PRINT_LIST_PRICE)
    return `פותחים בחינם, ומשלמים רק כשהספר מלא וראית אותו: ${amount} ₪${later ? ` עד 31.1 (אחר כך ${PRINT_LIST_PRICE} ₪)` : ''}. כריכה קשה ומשלוח עד הבית.`
}

const kindOf = eventType => (eventType === 'bar_mitzvah' ? 'bar' : eventType === 'bat_mitzvah' ? 'bat' : null)

/** A lead who starts on this road: a first message that says bar or bat mitzvah. */
export function startsFree({ lead = {}, text = '', adHeadline = '' }) {
    if (lead.tali || lead.isNew !== true || lead.hasPriorConversation === true) return false
    return ['bar', 'bat'].includes(firstMessageKind(text, adHeadline))
}

/** A day written in figures, as YYYY-MM-DD, or null. Without a year: the next such day. */
export function eventDateIn(text, nowMs = Date.now()) {
    const found = String(text || '').match(/(?<!\d)(\d{1,2})\s*[./]\s*(\d{1,2})(?:\s*[./]\s*(\d{4}|\d{2}))?(?!\d)/)
    if (!found) return null
    const day = Number(found[1])
    const month = Number(found[2])
    const today = new Date(nowMs).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' })
    const thisYear = Number(today.slice(0, 4))
    const iso = year => `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    let year = found[3] ? Number(found[3].length === 2 ? `20${found[3]}` : found[3]) : thisYear
    if (!found[3] && iso(year) < today) year += 1
    const made = new Date(`${iso(year)}T12:00:00Z`)
    return made.getUTCMonth() === month - 1 && made.getUTCDate() === day && year >= thisYear && year <= thisYear + 3 ? iso(year) : null
}

// One message: { message, stage, tali, photo?, open?, teamNote?, handoff, ... }. `open` asks for the
// book to be opened; the words with its links are written once it exists.
export function taliFreeTurn({ lead = {}, text = '', adHeadline = '', nowMs = Date.now() }) {
    const state = lead.tali || {}
    const isNew = !lead.tali
    const kind = state.kind || kindOf(lead.eventType) || firstMessageKind(text, adHeadline)
    const eventType = `${kind}_mitzvah`
    const words = bare(text)
    const asked = state.asked || null
    const name = state.name || null
    const open = state.bookId || null
    // What she is waiting for, said again after an answer to something else.
    const again = open ? '' : asked === 'date' ? `\n\n${dateQuestion(kind)}` : `\n\n${NAME_QUESTION[kind]}`

    const reply = (message, { stage = 'engaged', next = asked, named = name, pause = false, toTeam = null, waiting = false, photo = null, opens = null } = {}) => ({
        message,
        miss: false,
        picture: false,
        photo,
        open: opens,
        stage: pause ? 'handoff' : stage,
        handoff: pause,
        handoffReason: pause ? toTeam : null,
        teamNote: toTeam,
        opening: null,
        eventType,
        celebrantName: named,
        tali: { flow: 'free', kind, seen: true, asked: next, name: named, bookId: open, priceLocked: state.priceLocked || null, waiting, priced: state.priced === true, shown: state.shown === true },
    })
    const team = (message, reason, pause = false) => reply(
        !pause && state.waiting ? '' : message,
        { toTeam: `טלי: ${reason}`, pause, waiting: true },
    )
    const checking = `אני בודקת את זה עם ${OWNER}, ונחזור אליכם כאן.`
    const price = lead_ => ({ ...reply(`${lead_}${freePriceLine({ locked: state.priceLocked, nowMs })}${again}`), tali: { ...reply('').tali, priced: true } })

    if (isNew) {
        const greeting = `היי, מזל טוב! 🤍\n${INTRO}. כל הברכות והתמונות מ${EVENT[kind]} נכנסות לספר מודפס, ופותחים אותו בחינם.`
        const body = PRICE.test(text) ? `${greeting}\n\n${freePriceLine({ nowMs })}` : greeting
        return reply(`${body}\n\n${NAME_QUESTION[kind]}`, { next: 'name' })
    }

    if (IS_BOT.test(text)) return reply(`כן, אני טלי, העוזרת הדיגיטלית של Wedding Tales 🤍 ואם תעדיפו לדבר עם ${OWNER}, אעביר את השיחה.${again}`)
    if (PAID.test(text)) return team(`תודה שכתבתם! אני מעבירה את זה עכשיו ל${OWNER}, ונחזור אליכם עם הסטטוס של הספר.`, 'כתבו ששילמו, לבדוק', true)
    if (AGREED.test(text)) return team(checking, 'מזכירים מחיר או סיכום קודם', true)
    if (REFUSAL.test(text) || (SHORT_REFUSAL.test(text) && words.split(' ').length <= 3)) return reply('תודה שעניתם, ומזל טוב על האירוע! 🤍', { stage: 'closed_lost', next: null })
    if (CALL.test(text)) return team(`בשמחה. אני מעבירה את השיחה ל${OWNER}, ונחזור אליכם בהקדם. מתי נוח לכם, בבוקר או אחר הצהריים?`, 'מבקשים שיחה', true)
    if (DISCOUNT.test(text)) return team('אבדוק את זה עם הצוות ונחזור אליכם כאן.', 'שואלים על הנחה')
    if (PAY_MEANS.test(text)) return team('אבדוק את זה עם הצוות ונחזור אליכם כאן.', 'שואלים על אמצעי תשלום או חשבונית')
    if (EXPENSIVE.test(text)) return price('מבינה לגמרי 🤍\n')
    if (PRICE.test(text) || UPFRONT.test(text) || LATER_PAY.test(text)) return price('')
    if (SEE.test(text)) return reply(`לדפדף בספר לדוגמה:\n${DEMO.link}${again}`)
    if (HOW.test(text)) return reply(`${HOW_IT_WORKS}${again}`)
    if (THINKING.test(text)) return reply(`בטח, קחו את הזמן 🤍${open ? ' הספר שלכם פתוח ומחכה.' : ` לדפדוף בינתיים:\n${DEMO.link}`}`)

    if (!open && asked === 'name') {
        const given = GREETING.test(words) || onlyAck(words) || PREFILL.test(text) ? null : childNameIn(text)
        if (given) {
            return reply(`איזה שם יפה 🤍 ככה הכריכה תיראה.\n\n${dateQuestion(kind)}`, { next: 'date', named: given, photo: { name: given, eventType } })
        }
        if (!QUESTION.test(text)) return reply(NAME_QUESTION[kind])
    }
    if (!open && asked === 'date') {
        const unset = NOT_SET.test(text)
        if (unset || TIME_PHRASE.test(text) || DATED.test(text) || TIME_OR_NAME.test(words)) {
            return reply('', { next: null, opens: { name, eventType, weddingDate: unset ? null : eventDateIn(text, nowMs) } })
        }
    }

    if (GREETING.test(words) || onlyAck(words)) return reply(`${open ? 'בשמחה 🤍 אם תרצו לשאול משהו, אני כאן.' : `היי 🤍${again}`}`)
    return team(QUESTION.test(text) ? checking : `תודה 🤍 העברתי את זה ל${OWNER}.`, 'הודעה שאין לה תשובה מוכנה')
}
