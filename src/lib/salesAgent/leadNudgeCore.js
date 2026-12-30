// The one follow-up the owner approved (30.11.2026): a new lead who went quiet
// after our answer hears from us once, inside WhatsApp's 24 hours. Pure rules;
// the sending is in leadNudge.js. The older follow-up ladder stays off.

import { onFreeRoad } from '@/lib/payAtEnd'
import { DEMO, FREE_START, startsFree } from './catalog'
import { detectSalesIntent, freeLinkSent, pricesStated } from './decisionPolicy'
import { ALBUM_PAGE, PRICE_LINE } from '../metaInbox/playbook'
import { isMitzvahLead } from './mitzvahTrack'
import { isTestPhone } from './leadsCore'

const HOUR_MS = 3600 * 1000
export const NUDGE_MIN_IDLE_MS = 3 * HOUR_MS
// Anything we sent this long after their message was not the reply to it.
const UNPROMPTED_AFTER_MS = 60 * 60 * 1000
// WhatsApp takes free text for 24 hours from the lead's last message; stop an
// hour early so a slow run never lands outside it.
export const NUDGE_MAX_IDLE_MS = 23 * HOUR_MS
export const NUDGE_MAX_PER_RUN = 10

const CLOSED_STAGES = new Set(['closed_won', 'closed_lost', 'handoff', 'commit_later'])
// A no, a "later", or something only a person should answer.
const LEAVE_ALONE = new Set(['negative_exit', 'not_our_product', 'defer_request', 'call_request', 'print_only'])
const OPT_OUT = /^["'״]?הסר["'״]?[.!]?$/
// "I'll come back to you" in the wordings the bot's own rules do not count.
const LATER = /(?:^|\s)(?:אחזור|נחזור|אעדכן|נעדכן)|אחרי\s+ה?(?:חג|שבת)|בשבוע\s+הבא|בחודש\s+הבא|לא\s+כרגע/

export function msOf(value) {
    if (value == null) return null
    if (typeof value.toMillis === 'function') return value.toMillis()
    if (Number.isFinite(value._seconds)) return value._seconds * 1000
    const ms = typeof value === 'number' ? value : Date.parse(value)
    return Number.isFinite(ms) ? ms : null
}

// Why this lead gets nothing, or null when the follow-up is due.
export function nudgeBlock(lead, { nowMs, sinceMs, ownerPhone }) {
    if (isTestPhone(lead.phone) || (ownerPhone && lead.phone === ownerPhone)) return 'owner'
    const createdMs = msOf(lead.createdAt)
    if (!sinceMs || createdMs == null || createdMs < sinceMs) return 'before-start'
    if (lead.nudge) return 'already-nudged'
    if (onFreeRoad(lead)) return 'free-road'
    // What the smart reviews know (leadReviewCore.js) holds here too, also when they are switched back off.
    if (lead.reviewHold || lead.review?.hold) return 'hold'
    if (lead.reviewOptedOutAtMs || lead.review?.optedOut === true) return 'opted-out'
    if (Array.isArray(lead.reviewSends) && lead.reviewSends.length > 0) return 'already-written'
    // Once the owner has stepped into a chat it stays theirs.
    if (lead.human || lead.humanSince) return 'human'
    if (lead.weddingId || lead.customerSource) return 'customer'
    if (lead.paymentVerified === true) return 'paid'
    // A photo is in and the sign is still to come: the next word is ours.
    if (lead.designSample && !['offered', 'sent'].includes(lead.designSample.status)) return 'sample'
    if (CLOSED_STAGES.has(lead.stage)) return 'stage'
    // Tali said she is checking with the team: the next word is ours.
    if (lead.tali?.waiting) return 'waiting-for-team'
    if (lead.customerDeferred === true || lead.customerCallbackAt || lead.callbackPromised) return 'deferred'
    const turns = Array.isArray(lead.turns) ? lead.turns : []
    const lastFromLead = [...turns].reverse().find(turn => turn?.role === 'user')
    if (!lastFromLead) return 'no-message'
    if (turns.at(-1)?.role !== 'assistant') return 'waiting-for-us'
    // One unprompted message for each silence: a lead who was already written to after their last
    // message (not the answer to it) is not written to again (27.12: two follow-ups in 83 minutes).
    const heardMs = msOf(lastFromLead.at)
    const after = turns.slice(turns.lastIndexOf(lastFromLead) + 1)
    if (heardMs != null && after.some(turn => msOf(turn?.at) - heardMs > UNPROMPTED_AFTER_MS)) return 'already-followed-up'
    const words = String(lastFromLead.text || '').trim()
    if (OPT_OUT.test(words) || LATER.test(words) || LEAVE_ALONE.has(detectSalesIntent(words, lead))) return 'said-no'
    const lastMs = msOf(lead.lastInboundAt)
    if (lastMs == null) return 'no-time'
    if (nowMs - lastMs < NUDGE_MIN_IDLE_MS) return 'too-soon'
    if (nowMs - lastMs >= NUDGE_MAX_IDLE_MS) return 'too-late'
    return null
}

// They told us they already have the book, so they are not asked about it.
const OPENED = /(?<![א-ת])(?<!לא\s)(?:פתחתי|פתחנו)(?![א-ת])/

// The offer as Tali says it (30.12.2026): the price, the size and the album page.
const OFFER_LINES = [
    `אלבום 30×30 בכריכה קשה. ${PRICE_LINE} ה-190 ₪ אינם מוחזרים.`,
    `כל הפרטים: ${ALBUM_PAGE}#price`,
]

// The wording the owner approves.
export function nudgeTexts(lead) {
    return {
        // 8.12.2026: the reminder brings them to the free book.
        did_you_open: ['היי 🙂 הספקתם לפתוח? הברכה הראשונה לוקחת דקה:', FREE_START.link].join('\n'),
        free_book: [
            'היי 🙂 אפשר לפתוח ספר ברכות בחינם ולהתחיל לאסוף ברכות כבר עכשיו, זה לוקח דקה:',
            FREE_START.link,
        ].join('\n'),
        // 3.12.2026, in the owner's words: a light check-in that brings them back.
        priced: [
            'היי 🙂 רק רציתי לבדוק אם אפשר לעזור במשהו נוסף.',
            'אם יש שאלה על הספר, על המחיר או על ההזמנה, אני כאן.',
            // 30.12.2026, the owner: the follow-ups carry the new offer and the album page.
            ...OFFER_LINES,
        ].join('\n'),
        open: [
            'היי 🙂 רק רציתי לבדוק אם אפשר לעזור במשהו נוסף.',
            'אם יש שאלה על הספר, על המחיר או על ההזמנה, אני כאן.',
            `הכי קל להבין איך זה נראה בדפדוף בספר לדוגמה: ${lead?.eventType === 'birthday' ? DEMO.birthdayLink : DEMO.link}`,
            ...OFFER_LINES,
        ].join('\n'),
    }
}

// Where the start page has the event: the free book. Otherwise (a brit, or they already
// opened one) the check-in alone for whoever heard the price, and with the sample for the rest.
export function nudgeMessage(lead) {
    const opened = (lead?.turns || []).some(turn => turn?.role === 'user' && OPENED.test(String(turn.text || '')))
    const variant = startsFree(lead?.eventType) && !isMitzvahLead(lead) && !opened
        ? (freeLinkSent(lead) ? 'did_you_open' : 'free_book')
        : (pricesStated(lead) ? 'priced' : 'open')
    return { variant, text: nudgeTexts(lead)[variant] }
}

// The owner's word for seeing both wordings on their own phone.
export function isNudgePreviewCommand(text) {
    return String(text || '').replace(/[^\p{L}\p{N}\s]/gu, '').trim() === 'תזכורת'
}
