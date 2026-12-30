// Rules for the smart lead reviews: who may be reviewed at all, when a review
// is due, and whether the next message may go out right now. Pure functions;
// the reading and the sending live elsewhere. All limits sit in REVIEW_LIMITS.
//
// Lead fields relied on (all already in sales_leads): phone, stage,
// paymentVerified, weddingId, customerSource, eventDate (YYYY-MM-DD),
// lastInboundAt, turns [{ role, text }]. Fields this feature adds:
// reviewSends [{ atMs, kind }], reviewOptedOutAtMs, reviewHold, reviewReleasedAtMs, and review { status, sentAtMs,
// optedOut, whenMs, leadDateMs, createdAtMs, plannedAtMs, approvedAtMs, answeredAtMs, cancelledAtMs, hold }.

import { onFreeRoad } from '@/lib/payAtEnd'
import { eventDay } from '../journeyStage'
import { normalizePhone } from './agent'
import { sendableNow } from './followupPolicy'
import { isHoliday } from './israelHolidays'
import { msOf } from './leadNudgeCore'
import { isTestPhone } from './leadsCore'

const HOUR_MS = 3600 * 1000
const DAY_MS = 24 * HOUR_MS
export const WHATSAPP_WINDOW_MS = 24 * HOUR_MS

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

// Every pattern is anchored to a whole clause: a refusal is what the clause says, it is not a phrase
// inside one. That keeps a pause ("not relevant now, we will come back in a month"), a declined add-on
// ("not interested in the stands") and a question ("can I remove the cover?") out. Words that soften a
// no into a "later" (כרגע, עכשיו, בינתיים, a date) are deliberately not in the allowed tails.
const FILLER = '(?:\\s+(?:לי|לנו|אלי|אליי|אלינו|את|ההודעות|הודעות|יותר|עוד|שוב|כבר|בבקשה|תודה|רבה))*'
const TAIL = '(?:\\s+(?:לי|לנו|עבורי|עבורנו|בשבילי|בשבילנו|יותר|בבקשה|תודה|רבה))*'
const FROM_LIST = '(?:\\s+מ(?:ה)?(?:רשימה|תפוצה|רשימת\\s+(?:ה)?תפוצה))?'

// They ask us to stop, or say it is not for them at all: kept for good.
const HARD_OPT_OUT_PATTERNS = [
    // "הסר", "הסירו אותי מהרשימה", "הסר אותי בבקשה מהרשימה", "להסיר".
    new RegExp(`^(?:הסר|הסרה|הסירו|תסיר|תסירו|תסירי|להסיר)(?:\\s+(?:אותי|אותנו))?(?:\\s+בבקשה)?${FROM_LIST}${TAIL}$`),
    // These need "me": "take down" alone may be about the price, "can you remove" about the cover.
    new RegExp(`^(?:אפשר\\s+להסיר|(?:אפשר\\s+)?להוריד|תוריד|תורידו|תורידי|הורידו)\\s+(?:אותי|אותנו)(?:\\s+בבקשה)?${FROM_LIST}${TAIL}$`),
    // "תפסיקו לכתוב לי", "להפסיק לשלוח הודעות", "אל תשלחו לי הודעות".
    new RegExp(`^(?:תפסיק|תפסיקו|תפסיקי|הפסיקו|להפסיק)(?:\\s+(?:לכתוב|לשלוח|להציק|להטריד))?${FILLER}$`),
    new RegExp(`^אל\\s+ת(?:כתוב|כתבו|כתבי|שלח|שלחו|שלחי|חזור|חזרו|חזרי|פנה|פנו|פני)${FILLER}$`),
    // "לא רלוונטי, תודה", "זה כבר לא רלוונטי", "אנחנו כבר לא מעוניינים".
    new RegExp(`^(?:(?:אני|אנחנו|זה)\\s+)?(?:כבר\\s+)?לא\\s+(?:רלוונטי|רלבנטי|מעוניין|מעוניינת|מעוניינים|מעוניינות|מעונין|מעונינת|מתעניין|מתעניינת)${TAIL}$`),
    // "Leave me alone".
    /^(?:(?:תעזבו|תעזוב|תעזבי|עזבו|עזוב|עזבי)\s+אותי(?:\s+בשקט)?(?:\s+(?:בבקשה|כבר))?)$/,
    // The same in English. "don't" loses its apostrophe in normalize().
    /^(?:stop(?:\s+it)?|unsubscribe(?:\s+me)?|remove\s+me(?:\s+from\s+(?:the\s+|your\s+)?(?:mailing\s+)?list)?)$/,
    /^stop\s+(?:messaging|texting|contacting|writing\s+to|sending)(?:\s+(?:me|us))?(?:\s+(?:messages|anything))?$/,
    /^(?:dont|do\s+not)\s+(?:contact|message|text)\s+(?:me|us)(?:\s+again)?$/,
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

const isAny = (words, patterns) => patterns.some(pattern => pattern.test(words))

// What people put before the point: a greeting, a thank you, a please, "enough".
const OPENERS = /^(?:(?:היי|הי|שלום|hi|hello|די|אנא|נא|בבקשה|תודה(?:\s+רבה)?|thanks|thank\s+you|please)(?:\s+|$))+/
const CLAUSE_BREAKS = /[.,;:!?\n]+|(?<!\p{L})(?:אבל|אז|וגם|but|and)(?!\p{L})/u

// The words of a message short enough to be a refusal, or ''.
const shortWords = text => {
    const words = normalize(text)
    return words.length > OPT_OUT_MAX_CHARS ? '' : words
}

// An explicit request to stop. Clause by clause: at least one asks to stop, and every other one is a
// greeting, a thank you or another no. A clause about anything else means the lead is still talking.
export function isHardOptOut(text) {
    if (!shortWords(text)) return false
    let asked = false
    for (const clause of String(text).toLowerCase().split(CLAUSE_BREAKS).map(normalize)) {
        const point = clause.replace(OPENERS, '')
        if (!point || isAny(clause, SOFT_OPT_OUT_PATTERNS)) continue
        if (!isAny(point, HARD_OPT_OUT_PATTERNS)) return false
        asked = true
    }
    return asked
}

// Any no, a hard one included. A hedge such as "I don't know, I need to think" is not one.
export const isOptOut = text => isHardOptOut(text) || isAny(shortWords(text), SOFT_OPT_OUT_PATTERNS)

// ── Who is left alone ───────────────────────────────────────────────

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

// Today as an Israel calendar date, so a late-evening UTC time is the next day.
export const israelToday = nowMs => new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date(nowMs))

const turnsOf = lead => (Array.isArray(lead?.turns) ? lead.turns : [])

const lastUserText = lead => [...turnsOf(lead)].reverse().find(turn => turn?.role === 'user')?.text

// A hard refusal is for good: whoever sees one that is not on the lead yet writes it there, because
// the lead's next message ("thanks") would hide it.
export const hasUnrecordedOptOut = lead => !lead.reviewOptedOutAtMs && isHardOptOut(lastUserText(lead))

// Everything isOpenBook reads. The reader of the books selects exactly these (bookPhones.js): a sign that was
// not read would make a customer look like a lead.
export const OPEN_BOOK_FIELDS = Object.freeze([
    'amountPaid', 'paymentStage', 'orderId', 'createdVia', 'isDemo', 'lifecycleOff', 'weddingDate',
    'printOrder', 'printApprovedAt', 'printOrderedAt', 'shippedAt', 'deliveredAt', 'closedAt', 'handledAt', 'demoMarkedAt',
])

// How a book opened for nothing says so, since the first one (lib/onboarding.js). A shop order was once known
// only by having no origin, and a copy of such a book has none either, so no origin means a customer.
const OPENED_FREE = new Set(['self_serve', 'app'])

// A book somebody opened and did not pay for: its owner is still a lead. True only when nothing on the book
// says it is a customer's, a demo, or one the owner silenced. What cannot be read counts as a customer.
// `todayIso` is the Israel calendar day.
export function isOpenBook(wedding, todayIso) {
    if (!wedding || !ISO_DAY.test(String(todayIso))) return false
    const { amountPaid, weddingDate } = wedding
    if (amountPaid && !(Number(amountPaid) <= 0)) return false
    // An order may carry no amount: it stayed on the raw order (api/admin/weddings).
    if (wedding.orderId || !OPENED_FREE.has(wedding.createdVia)) return false
    if (wedding.paymentStage || wedding.printOrder || wedding.printApprovedAt || wedding.printOrderedAt || wedding.shippedAt || wedding.deliveredAt || wedding.closedAt) return false
    // Bar marked it finished in the admin: nothing more goes to it as a lead either.
    if (wedding.handledAt || wedding.demoMarkedAt) return false
    if (wedding.isDemo === true || wedding.lifecycleOff === true) return false
    if (!weddingDate) return true
    const day = eventDay(weddingDate)
    return Boolean(day) && day >= todayIso
}

// The phones of the books' owners (normalised), told apart: the Set itself holds the customers, and `.open` on
// it the phones that have only open books. One customer book is enough to make the phone a customer's.
export function splitBookPhones(books, todayIso) {
    const customers = new Set()
    const open = new Set()
    for (const book of books) {
        const phone = normalizePhone(book?.ownerPhone)
        if (phone) (isOpenBook(book, todayIso) ? open : customers).add(phone)
    }
    customers.open = new Set([...open].filter(phone => !customers.has(phone)))
    return customers
}

// Why this lead gets no review, or null when a review may be written.
// `bookPhones`: the phones of customers' books (splitBookPhones). A lead on one of them is a customer of the
// books side, who gets one login line and then silence, even with no `weddingId` on the lead. Someone who
// opened a book and did not pay is not in it, and is reviewed like any lead.
export function reviewBlock(lead, { nowMs, ownerPhone, bookPhones } = {}) {
    if (isTestPhone(lead.phone) || (ownerPhone && normalizePhone(lead.phone) === normalizePhone(ownerPhone))) return 'owner'
    if (lead.paymentVerified === true) return 'paid'
    if (lead.weddingId || lead.customerSource) return 'customer'
    if (onFreeRoad(lead)) return 'free-road'
    if (bookPhones?.has(normalizePhone(lead.phone))) return 'customer-linked'
    if (CLOSED_STAGES.has(lead.stage)) return 'closed'

    const today = israelToday(nowMs)
    const eventDay = ISO_DAY.test(String(lead.eventDate || '')) ? String(lead.eventDate) : null
    if (eventDay && eventDay < today) return 'event-past'

    if (lead.reviewOptedOutAtMs || lead.review?.optedOut === true || isOptOut(lastUserText(lead))) return 'opted-out'

    // The owner took the lead: nothing is written for them until he lets go.
    if (lead.reviewHold || lead.review?.hold) return 'hold'
    // A photo is in and the sign is still to come: the next word is that sample, not a check-in.
    if (lead.designSample && !['offered', 'sent'].includes(lead.designSample.status)) return 'sample'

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
    // A date is for a lead who stayed silent since it was set; one who wrote after that is judged below.
    const setAtMs = Math.max(...[review.createdAtMs, review.sentAtMs, review.cancelledAtMs, review.answeredAtMs, lead.reviewReleasedAtMs]
        .filter(Number.isFinite), -Infinity)
    const wroteSince = Number.isFinite(setAtMs) && msOf(lead.lastInboundAt) > setAtMs
    if (!wroteSince && Number.isFinite(review.whenMs) && review.whenMs <= nowMs) return true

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

// ── The plan on a review ─────────────────────────────────────────────

// Written and not yet released, refused or cancelled.
const LIVE_STATUSES = new Set(['planned', 'approved', 'needs_approval'])

export const isWaiting = lead => LIVE_STATUSES.has(lead?.review?.status)

// Nothing the lead wrote since the plan was made. A plan with no such time on it was not made by us.
export const inboundUnchanged = lead => {
    const based = lead?.review?.basedOnInboundMs
    return based !== undefined && msOf(lead.lastInboundAt) === based
}

// A real calendar day as milliseconds, or null. Date.parse alone turns the 31st of February into March.
function dayMs(day) {
    if (!ISO_DAY.test(String(day))) return null
    const ms = Date.parse(`${day}T00:00:00Z`)
    return Number.isFinite(ms) && new Date(ms).toISOString().startsWith(String(day)) ? ms : null
}

const callbackDays = lead => [lead.customerCallbackAt, lead.callbackPromised].filter(Boolean).map(String)

// A date on a plan further away than this is the model guessing (leadReviewRun.js).
export const MAX_WHEN_AHEAD_MS = 21 * DAY_MS

// A plan nobody approved is good for this long after it was written, or after its date when it has one.
// Then it is neither sent nor kept: the lead is reviewed again. The owner's yes is good for as long after
// he gave it, and a plan that waits for him for a week; both count from the plan's date, or from the day the
// lead is to be written to, when that is later, so a yes does not die before its message may go out.
// A time nobody wrote down counts as too old, whatever the dates; a date that cannot be read adds nothing.
export const PLAN_MAX_AGE_MS = 3 * DAY_MS
export const APPROVAL_MAX_AGE_MS = 7 * DAY_MS
export function planIsTooOld(lead, nowMs) {
    const { status, plannedAtMs, approvedAtMs, whenMs } = lead?.review || {}
    const olderThan = (sinceMs, maxMs) => !Number.isFinite(sinceMs) || nowMs - sinceMs > maxMs
    if (status === 'planned') return olderThan(Math.max(plannedAtMs, whenMs ?? 0), PLAN_MAX_AGE_MS)
    const fromDate = sinceMs => (Number.isFinite(sinceMs)
        ? Math.max(sinceMs, ...[whenMs, ...callbackDays(lead).map(dayMs)].filter(Number.isFinite))
        : null)
    if (status === 'approved') return olderThan(fromDate(approvedAtMs), PLAN_MAX_AGE_MS)
    return status === 'needs_approval' && olderThan(fromDate(plannedAtMs), APPROVAL_MAX_AGE_MS)
}

// Something of ours reached the lead after the plan was written (the owner, a sample), so the plan
// answers a conversation that has moved on. For an approved plan, after the owner's yes: he had seen the rest.
export function weWroteSince(lead) {
    const { status, plannedAtMs, approvedAtMs } = lead.review
    if (status !== 'planned' && status !== 'approved') return false
    const sinceMs = status === 'approved' && Number.isFinite(approvedAtMs) ? approvedAtMs : plannedAtMs
    return turnsOf(lead).some(turn => turn?.role === 'assistant' && msOf(turn.at) > sinceMs)
}

// ── A lead who asked for later ──────────────────────────────────────

export const UNREADABLE_DAY = 'unreadable'

// The day the lead is to be written to, while it is still ahead (Israel calendar): 'YYYY-MM-DD', UNREADABLE_DAY
// for something that is not a day, or null when there is none or it has come.
export function callbackAheadDay(lead, nowMs) {
    const days = callbackDays(lead)
    if (days.some(day => dayMs(day) == null)) return UNREADABLE_DAY
    const last = days.sort().at(-1)
    return last && last > israelToday(nowMs) ? last : null
}

// "Later", and no day with it: only the owner can say when that is.
export const deferredWithNoDay = lead => lead.customerDeferred === true && !lead.customerCallbackAt && !lead.callbackPromised

// Plain text this close to the end of the 24 hours could land outside them.
export const WINDOW_MARGIN_MS = 20 * 60 * 1000

// ── The next release slot ───────────────────────────────────────────

const MINUTE_MS = 60 * 1000

// When the followups route runs (vercel.json; a test holds the two together).
export const RELEASE_SLOTS_UTC = Object.freeze([{ hour: 7, minute: 30 }, { hour: 15, minute: 30 }])
// The scheduler may start a run up to an hour after its minute.
const SLOT_DRIFT_MS = HOUR_MS

const slotOpen = ms => sendableNow(ms).ok && !isHoliday(ms)

// The next run at which anything may be sent.
export function nextReleaseSlotMs(nowMs) {
    const midnight = Math.floor(nowMs / DAY_MS) * DAY_MS
    // Two weeks is far beyond the longest closed stretch.
    for (let day = 0; day < 14; day++) {
        for (const { hour, minute } of RELEASE_SLOTS_UTC) {
            const slot = midnight + day * DAY_MS + hour * HOUR_MS + minute * MINUTE_MS
            if (slot > nowMs && slotOpen(slot)) return slot
        }
    }
    return nowMs + 14 * DAY_MS
}

// The owner has reviewIdleMs to stop a message after it was written. The one exception: its 24 hours
// close before the next slot. (A date on the plan is a separate wait, with no exception.)
export function ownerHadTime(lead, nowMs) {
    const plannedAtMs = lead.review.plannedAtMs
    if (!Number.isFinite(plannedAtMs)) return false
    if (nowMs >= plannedAtMs + REVIEW_LIMITS.reviewIdleMs) return true
    const lastMs = msOf(lead.lastInboundAt)
    return lastMs != null && nowMs < lastMs + WHATSAPP_WINDOW_MS && lastMs + WHATSAPP_WINDOW_MS <= nextReleaseSlotMs(nowMs) + SLOT_DRIFT_MS
}

// ── Old leads wait for the owner ────────────────────────────────────

// A lead whose last message is from before the cut-off is reviewed only after
// the owner approves. So is the first message after he let a held lead go: he may have settled something
// with them by hand. No cut-off means nothing needs approval (and nothing is sent).
export const releasedAndSilent = lead => Number.isFinite(lead.reviewReleasedAtMs)
    && !sendsOf(lead).some(send => send.atMs > lead.reviewReleasedAtMs)

export function needsApproval(lead, { sinceMs } = {}) {
    if (sinceMs == null) return false
    if (releasedAndSilent(lead)) return true
    const lastMs = msOf(lead.lastInboundAt)
    return lastMs == null || lastMs < sinceMs
}
