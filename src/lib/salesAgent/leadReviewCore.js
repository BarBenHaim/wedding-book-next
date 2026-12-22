// Rules for the smart lead reviews: who may be reviewed at all, when a review
// is due, and whether the next message may go out right now. Pure functions;
// the reading and the sending live elsewhere. All limits sit in REVIEW_LIMITS.
//
// Lead fields relied on (all already in sales_leads): phone, stage,
// paymentVerified, weddingId, customerSource, eventDate (YYYY-MM-DD),
// lastInboundAt, turns [{ role, text }]. Fields this feature adds:
// reviewSends [{ atMs, kind }] and review { optedOut, whenMs, leadDateMs, createdAtMs }.

import { detectSalesIntent } from './decisionPolicy'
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

// Hebrew letters on both sides keep a word from matching inside a longer one.
const WORD_START = '(?<![א-ת])'
const WORD_END = '(?![א-ת])'
// Longer than this is a conversation that mentions the words, not a refusal.
const OPT_OUT_MAX_CHARS = 80

const OPT_OUT_PATTERNS = [
    // "הסר", "הסירו אותי מהרשימה": only as the whole message, since "can I remove the cover?" is a question.
    /^(?:הסר|הסרה|הסירו|תסיר|תסירו|תסירי)(?:\s+(?:אותי|אותנו))?(?:\s+מ(?:ה)?(?:רשימה|תפוצה))?$/,
    new RegExp(`${WORD_START}(?:תפסיק|תפסיקו|תפסיקי|הפסיקו)${WORD_END}`),
    // A plain "no thanks" as the whole message.
    /^לא תודה$/,
    new RegExp(`${WORD_START}אל\\s+ת(?:כתוב|כתבו|כתבי|שלח|שלחו|שלחי|חזור|חזרו|חזרי)${WORD_END}`),
    new RegExp(`${WORD_START}לא\\s+(?:רלוונטי|רלבנטי|מעוניין|מעוניינת|מעוניינים|מעוניינות|מעונין|מעונינת|מתעניין|מתעניינת)${WORD_END}`),
]

const normalize = text => String(text ?? '')
    .replace(/[\u0591-\u05C7]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()

// A no. A hedge such as "I don't know, I need to think" is not one.
export function isOptOut(text) {
    const words = normalize(text)
    if (!words || words.length > OPT_OUT_MAX_CHARS) return false
    return OPT_OUT_PATTERNS.some(pattern => pattern.test(words))
}

// ── Who is left alone ───────────────────────────────────────────────

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

// Today as an Israel calendar date, so a late-evening UTC time is the next day.
const israelToday = nowMs => new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date(nowMs))

const turnsOf = lead => (Array.isArray(lead?.turns) ? lead.turns : [])

// Why this lead gets no review, or null when a review may be written.
export function reviewBlock(lead, { nowMs, ownerPhone } = {}) {
    if (isTestPhone(lead.phone) || (ownerPhone && lead.phone === ownerPhone)) return 'owner'
    if (lead.paymentVerified === true) return 'paid'
    if (lead.weddingId || lead.customerSource) return 'customer'
    if (CLOSED_STAGES.has(lead.stage)) return 'closed'

    const today = israelToday(nowMs)
    const eventDay = ISO_DAY.test(String(lead.eventDate || '')) ? String(lead.eventDate) : null
    if (eventDay && eventDay < today) return 'event-past'

    const lastFromLead = [...turnsOf(lead)].reverse().find(turn => turn?.role === 'user')
    // The bot's own reading of a polite no ("negative_exit") counts as well as the wider word list.
    const refused = lastFromLead && (isOptOut(lastFromLead.text) || detectSalesIntent(lastFromLead.text, lead) === 'negative_exit')
    if (lead.review?.optedOut === true || refused) return 'opted-out'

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
    if (Number.isFinite(review.whenMs) && review.whenMs <= nowMs) return true

    const turns = turnsOf(lead)
    if (turns.at(-1)?.role !== 'assistant') return false
    const lastMs = msOf(lead.lastInboundAt)
    if (lastMs == null) return false
    if (nowMs - lastMs < REVIEW_LIMITS.reviewIdleMs) return false
    return !(Number.isFinite(review.createdAtMs) && review.createdAtMs > lastMs)
}

// ── Whether the next message may go out now ─────────────────────────

const wait = reason => ({ kind: 'wait', reason })

export function sendDecision(lead, { nowMs }) {
    const hours = sendableNow(nowMs)
    if (!hours.ok) return wait(hours.reason)
    if (isHoliday(nowMs)) return wait('holiday')

    const lastInboundMs = msOf(lead.lastInboundAt)
    const sends = (Array.isArray(lead.reviewSends) ? lead.reviewSends : [])
        .filter(send => Number.isFinite(send?.atMs))
    const unanswered = sends.filter(send => lastInboundMs == null || send.atMs > lastInboundMs)
    if (unanswered.length >= REVIEW_LIMITS.maxInRow) return wait('max-in-row')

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
