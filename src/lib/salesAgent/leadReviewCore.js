// Rules for the smart lead reviews: who may be reviewed at all, when a review
// is due, and whether the next message may go out right now. Pure functions;
// the reading and the sending live elsewhere. All limits sit in REVIEW_LIMITS.
//
// Lead fields relied on (all already in sales_leads): phone, stage,
// paymentVerified, weddingId, customerSource, eventDate (YYYY-MM-DD),
// lastInboundAt, turns [{ role, text }]. Fields this feature adds:
// reviewSends [{ atMs, kind }], reviewOptedOutAtMs, and review { status, sentAtMs, optedOut, whenMs,
// leadDateMs, createdAtMs }.

import { normalizePhone } from './agent'
import { sendableNow } from './followupPolicy'
import { isHoliday } from './israelHolidays'
import { msOf } from './leadNudgeCore'
import { isTestPhone } from './leadsCore'

const HOUR_MS = 3600 * 1000
const DAY_MS = 24 * HOUR_MS
const WHATSAPP_WINDOW_MS = 24 * HOUR_MS

export const REVIEW_LIMITS = Object.freeze({
    maxInRow: 3,
    minGapMs: 2 * DAY_MS,
    perRun: 10,
    activeDays: 30,
    reviewIdleMs: 3 * HOUR_MS,
    reviewsPerRun: 6,
})

const CLOSED_STAGES = new Set(['closed_won', 'closed_lost'])

// ── A refusal ───────────────────────────────────────────────────────

// Longer than this is a conversation that mentions the words, not a refusal.
const OPT_OUT_MAX_CHARS = 80

// Every pattern is anchored to the whole message: a refusal is the message, it
// is not a phrase inside one. That keeps a pause ("not relevant now, we will
// come back in a month"), a declined add-on ("not interested in the stands")
// and a question ("can I remove the cover?") out. Words that soften a no into a
// "later" (כרגע, עכשיו, בינתיים, a date) are deliberately not in the allowed tails.
const FILLER = '(?:\\s+(?:לי|לנו|אלי|אלינו|הודעות|יותר|עוד|שוב|כבר|בבקשה|תודה|רבה))*'

// They ask us to stop, or say it is not for them at all: kept for good.
const HARD_OPT_OUT_PATTERNS = [
    // "הסר", "הסירו אותי מהרשימה".
    /^(?:אנא\s+)?(?:הסר|הסרה|הסירו|תסיר|תסירו|תסירי)(?:\s+(?:אותי|אותנו))?(?:\s+מ(?:ה)?(?:רשימה|תפוצה))?(?:\s+בבקשה)?$/,
    // "תפסיקו לכתוב לי", "אל תשלחו לי הודעות".
    new RegExp(`^(?:תפסיק|תפסיקו|תפסיקי|הפסיקו)(?:\\s+(?:לכתוב|לשלוח|להציק|להטריד))?${FILLER}$`),
    new RegExp(`^אל\\s+ת(?:כתוב|כתבו|כתבי|שלח|שלחו|שלחי|חזור|חזרו|חזרי|פנה|פנו|פני)${FILLER}$`),
    // "לא רלוונטי, תודה", "אני לא מעוניין".
    new RegExp(`^(?:אני\\s+|אנחנו\\s+)?לא\\s+(?:רלוונטי|רלבנטי|מעוניין|מעוניינת|מעוניינים|מעוניינות|מעונין|מעונינת|מתעניין|מתעניינת)(?:\\s+יותר)?(?:\\s+(?:תודה|רבה))*$`),
    /^תודה(?:\s+רבה)?\s+אבל\s+(?:אני\s+|אנחנו\s+)?לא\s+(?:מעוניין|מעוניינת|מעוניינים|מעוניינות|מעונין|מעונינת)$/,
    // "Leave me alone".
    /^(?:(?:תעזבו|תעזוב|תעזבי|עזבו|עזוב|עזבי)\s+אותי(?:\s+בשקט)?(?:\s+(?:בבקשה|כבר))?)$/,
    // The same in English. "don't" loses its apostrophe in normalize().
    /^(?:(?:please\s+)?stop(?:\s+it)?|unsubscribe(?:\s+me)?|remove\s+me(?:\s+from\s+(?:the\s+|your\s+)?(?:mailing\s+)?list)?)$/,
    /^(?:please\s+)?stop\s+(?:messaging|texting|contacting|writing\s+to|sending)(?:\s+(?:me|us))?(?:\s+(?:messages|anything))?$/,
    /^(?:please\s+)?(?:dont|do\s+not)\s+(?:contact|message|text)\s+(?:me|us)(?:\s+again)?$/,
]

// A no that may only answer a question of ours ("do you have a date?" "no"): it holds while it is the
// lead's last message, and whatever they write next lifts it.
const SOFT_OPT_OUT_PATTERNS = [
    /^(?:אני\s+)?לא\s+רוצה(?:\s+(?:תודה|רבה))*$/,
    /^לא\s+מתאים\s+(?:לי|לנו)(?:\s+(?:תודה|רבה))*$/,
    /^(?:לא|לא\s+תודה(?:\s+רבה)?)$/,
    /^(?:די|מספיק)(?:\s+(?:כבר|מספיק))?$/,
    /^(?:no|no\s+thanks|no\s+thank\s+you)$/,
]

const normalize = text => String(text ?? '')
    .toLowerCase()
    .replace(/[\u0591-\u05C7]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()

function matchesAny(text, patterns) {
    const words = normalize(text)
    if (!words || words.length > OPT_OUT_MAX_CHARS) return false
    return patterns.some(pattern => pattern.test(words))
}

// An explicit request to stop.
export const isHardOptOut = text => matchesAny(text, HARD_OPT_OUT_PATTERNS)

// Any no, a hard one included. A hedge such as "I don't know, I need to think" is not one.
export const isOptOut = text => isHardOptOut(text) || matchesAny(text, SOFT_OPT_OUT_PATTERNS)

// ── Who is left alone ───────────────────────────────────────────────

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

// Today as an Israel calendar date, so a late-evening UTC time is the next day.
const israelToday = nowMs => new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date(nowMs))

const turnsOf = lead => (Array.isArray(lead?.turns) ? lead.turns : [])

const lastUserText = lead => [...turnsOf(lead)].reverse().find(turn => turn?.role === 'user')?.text

// A hard refusal is for good: whoever sees one that is not on the lead yet writes it there, because
// the lead's next message ("thanks") would hide it.
export const hasUnrecordedOptOut = lead => !lead.reviewOptedOutAtMs && isHardOptOut(lastUserText(lead))

// Why this lead gets no review, or null when a review may be written.
export function reviewBlock(lead, { nowMs, ownerPhone } = {}) {
    if (isTestPhone(lead.phone) || (ownerPhone && normalizePhone(lead.phone) === normalizePhone(ownerPhone))) return 'owner'
    if (lead.paymentVerified === true) return 'paid'
    if (lead.weddingId || lead.customerSource) return 'customer'
    if (CLOSED_STAGES.has(lead.stage)) return 'closed'

    const today = israelToday(nowMs)
    const eventDay = ISO_DAY.test(String(lead.eventDate || '')) ? String(lead.eventDate) : null
    if (eventDay && eventDay < today) return 'event-past'

    if (lead.reviewOptedOutAtMs || lead.review?.optedOut === true || isOptOut(lastUserText(lead))) return 'opted-out'

    // Active: wrote in the last thirty days, or an event still ahead. A lead
    // who never wrote has shown no activity.
    const lastMs = msOf(lead.lastInboundAt)
    const recent = lastMs != null && nowMs - lastMs <= REVIEW_LIMITS.activeDays * DAY_MS
    if (!recent && !eventDay) return 'inactive'
    return null
}

// ── When a review is due ────────────────────────────────────────────

// Our message is the last one and the lead has been quiet for three hours with
// no review newer than what they wrote, or a date the review set has arrived.
export function reviewNeeded(lead, { nowMs }) {
    const review = lead.review || {}
    // The date set after a send is for a lead who stayed silent; one who answered is judged below.
    const answered = review.status === 'sent' && msOf(lead.lastInboundAt) > review.sentAtMs
    if (!answered && Number.isFinite(review.whenMs) && review.whenMs <= nowMs) return true

    const turns = turnsOf(lead)
    if (turns.at(-1)?.role !== 'assistant') return false
    const lastMs = msOf(lead.lastInboundAt)
    if (lastMs == null) return false
    if (nowMs - lastMs < REVIEW_LIMITS.reviewIdleMs) return false
    return !(Number.isFinite(review.createdAtMs) && review.createdAtMs > lastMs)
}

// ── Whether the next message may go out now ─────────────────────────

const wait = reason => ({ kind: 'wait', reason })

const sendsOf = lead => (Array.isArray(lead.reviewSends) ? lead.reviewSends : [])
    .filter(send => Number.isFinite(send?.atMs))

// How many of our messages went out since the lead last wrote.
export function unansweredSends(lead) {
    const lastInboundMs = msOf(lead.lastInboundAt)
    return sendsOf(lead).filter(send => lastInboundMs == null || send.atMs > lastInboundMs).length
}

export function sendDecision(lead, { nowMs }) {
    const hours = sendableNow(nowMs)
    if (!hours.ok) return wait(hours.reason)
    if (isHoliday(nowMs)) return wait('holiday')

    const lastInboundMs = msOf(lead.lastInboundAt)
    const sends = sendsOf(lead)
    if (unansweredSends(lead) >= REVIEW_LIMITS.maxInRow) return wait('max-in-row')

    const lastSendMs = sends.reduce((latest, send) => Math.max(latest, send.atMs), -Infinity)
    if (nowMs - lastSendMs < REVIEW_LIMITS.minGapMs) {
        // A date the lead named, once it has arrived, lets the next message out
        // early, but only the first one after it.
        const leadDateMs = lead.review?.leadDateMs
        const dateDue = Number.isFinite(leadDateMs) && leadDateMs <= nowMs && lastSendMs < leadDateMs
        if (!dateDue) return wait('too-soon')
    }

    const inside = lastInboundMs != null && nowMs - lastInboundMs >= 0 && nowMs - lastInboundMs < WHATSAPP_WINDOW_MS
    return inside ? { kind: 'text', reason: 'in-window' } : { kind: 'template', reason: 'window-closed' }
}

// ── Old leads wait for the owner ────────────────────────────────────

// A lead whose last message is from before the cut-off is reviewed only after
// the owner approves. No cut-off means nothing needs approval.
export function needsApproval(lead, { sinceMs } = {}) {
    if (sinceMs == null) return false
    const lastMs = msOf(lead.lastInboundAt)
    return lastMs == null || lastMs < sinceMs
}
