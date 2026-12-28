// The five messages of a book opened in the chat (the owner, 27.12.2026). Pure: which one is due.
// NOTHING SENDS THESE YET. Outside WhatsApp's 24 hours each needs its own template approved by Meta;
// a sender must take the template names from TALI_TEMPLATES and stay quiet while one is empty.
import { PRINT_MIN_BLESSINGS } from '@/lib/payAtEnd'

export const TALI_TEMPLATES = Object.freeze({ m1: '', m2: '', m3: '', m4: '', m5: '' })

export const MILESTONE_TEXT = Object.freeze({
    m1: ({ name, link }) => `הגיעה הברכה הראשונה לספר של ${name} 🎉\nלראות אותה:\n${link}`,
    m2: ({ name, link }) => `כבר ${PRINT_MIN_BLESSINGS} ברכות בספר של ${name} 🤍\nלדפדף:\n${link}`,
    m3: ({ name, link }) => `עוד שלושה ימים! כדאי לשלוח שוב לאורחים את הקישור לספר של ${name}:\n${link}`,
    m4: ({ name, link }) => `מזל טוב! הספר של ${name} מלא ומחכה לכם. לדפדף, להסתיר מה שלא רוצים ולאשר להדפסה:\n${link}`,
    m5: ({ name, link }) => `הספר של ${name} עדיין מחכה להדפסה 🤍\n${link}`,
    empty: ({ name, link }) => `הספר של ${name} פתוח ומחכה לברכה הראשונה. הקישור לאורחים:\n${link}`,
})

const dayOf = ms => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' })
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86400000)

/**
 * The one message due now, or null. `sent` = { key: ms }. A book with no blessing gets a single
 * message, ever: two days after it was opened.
 */
export function dueMilestone({ blessings = 0, eventDate = null, createdMs, sent = {}, paid = false, nowMs = Date.now() }) {
    if (paid) return null
    const today = dayOf(nowMs)
    const untilEvent = eventDate ? daysBetween(today, eventDate) : null
    if (!blessings) return !Object.keys(sent).length && nowMs - createdMs >= 2 * 86400000 ? 'empty' : null
    // after the event, the full book; a week after that, one reminder
    if (untilEvent !== null && untilEvent < 0) {
        if (!sent.m4) return blessings >= PRINT_MIN_BLESSINGS ? 'm4' : null
        return !sent.m5 && daysBetween(dayOf(sent.m4), today) >= 7 ? 'm5' : null
    }
    if (untilEvent !== null && untilEvent <= 3 && untilEvent > 0 && !sent.m3) return 'm3'
    if (blessings >= PRINT_MIN_BLESSINGS && !sent.m2) return 'm2'
    return !sent.m1 && !sent.m2 ? 'm1' : null
}
