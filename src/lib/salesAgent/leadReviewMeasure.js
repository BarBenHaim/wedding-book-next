// Did the proactive messages work? Pure measurement over the lead documents, no reads and no writes.
//
// For each message the review release sent (`lead.reviewSends [{ atMs, kind }]`):
//   answered3d  the lead wrote to us within 3 days after it,
//   paid30d     the lead's payment was verified within 30 days after it,
//   optedOut    the lead asked us to stop after it (credited to the last message before the refusal, so a
//               lead who got three messages and then said stop is one refusal, not three).
// The weekly summary counts those over the last 7 days and carries the old message's result as the line
// to beat: 21 of 120 leads wrote after it, none paid (spec, "מדידה"). No promise of a percentage.
//
// Where the reply times come from: the lead's `turns` (role 'user', `at`). A read that left the turns out
// still has `lastInboundAt`, which proves an answer when it falls inside the window and says nothing
// otherwise, so it never counts an answer that cannot be shown.

import { msOf } from './leadNudgeCore'
import { isHardOptOut } from './leadReviewCore'
import { isTestPhone } from './leadsCore'

const DAY_MS = 24 * 3600 * 1000
export const ANSWER_WINDOW_MS = 3 * DAY_MS
export const PAID_WINDOW_MS = 30 * DAY_MS
export const WEEK_MS = 7 * DAY_MS

// 21 of 120 answered after the old message (17.5%), none of them paid.
export const BASELINE = Object.freeze({ answeredPct: 17.5, paid: 0 })

const finite = value => (Number.isFinite(value) ? value : null)

function sendsOf(lead) {
    return (Array.isArray(lead?.reviewSends) ? lead.reviewSends : [])
        .filter(send => Number.isFinite(send?.atMs))
        .map(send => ({ atMs: send.atMs, kind: typeof send.kind === 'string' ? send.kind : '' }))
        .sort((a, b) => a.atMs - b.atMs)
}

// What the lead wrote to us, with the time. Only entries that carry both.
function inboundsOf(lead) {
    return (Array.isArray(lead?.turns) ? lead.turns : [])
        .filter(turn => turn?.role === 'user')
        .map(turn => ({ atMs: finite(msOf(turn.at)), text: typeof turn.text === 'string' ? turn.text : '' }))
        .filter(turn => turn.atMs != null)
}

// When the payment was verified, or null when it was not (or the time was never written).
function paidAtOf(lead) {
    if (lead?.paymentVerified !== true) return null
    return finite(msOf(lead.paymentVerifiedAt)) ?? finite(msOf(lead.closedAt))
}

/**
 * @param {object} lead  a sales_leads document (turns optional)
 * @returns {{ answered3d: boolean, paid30d: boolean, optedOut: boolean, sends: Array }}
 *   The three flags say whether ANY message of this lead got that outcome; `sends` has them per message.
 */
export function outcomeOf(lead) {
    const sends = sendsOf(lead)
    const inbound = inboundsOf(lead)
    const lastInboundMs = finite(msOf(lead?.lastInboundAt))
    const paidAtMs = paidAtOf(lead)
    const refusals = inbound.filter(turn => isHardOptOut(turn.text)).map(turn => turn.atMs)
    const recordedAtMs = finite(msOf(lead?.reviewOptedOutAtMs))
    if (recordedAtMs != null) refusals.push(recordedAtMs)

    const rows = sends.map((send, index) => {
        const answered3d = inbound.some(turn => turn.atMs > send.atMs && turn.atMs - send.atMs <= ANSWER_WINDOW_MS)
            || (lastInboundMs != null && lastInboundMs > send.atMs && lastInboundMs - send.atMs <= ANSWER_WINDOW_MS)
        const paid30d = paidAtMs != null && paidAtMs > send.atMs && paidAtMs - send.atMs <= PAID_WINDOW_MS
        // The refusal belongs to this message when it came after it and before the next one.
        const nextAtMs = index + 1 < sends.length ? sends[index + 1].atMs : Infinity
        const optedOut = refusals.some(at => at >= send.atMs && at < nextAtMs)
        return { atMs: send.atMs, kind: send.kind, answered3d, paid30d, optedOut }
    })

    return {
        answered3d: rows.some(row => row.answered3d),
        paid30d: rows.some(row => row.paid30d),
        optedOut: rows.some(row => row.optedOut),
        sends: rows,
    }
}

/**
 * The weekly summary for the screen: every message sent in the last 7 days, and what came of each.
 * A message sent yesterday has not had its 3 days yet, so the week's answer rate is a floor that rises.
 */
export function weeklySummary(leads, nowMs = Date.now()) {
    let sends = 0
    let answered3d = 0
    let paid30d = 0
    let optedOut = 0
    for (const lead of Array.isArray(leads) ? leads : []) {
        if (!lead || isTestPhone(lead.phone)) continue
        for (const send of outcomeOf(lead).sends) {
            if (!(send.atMs > nowMs - WEEK_MS && send.atMs <= nowMs)) continue
            sends++
            if (send.answered3d) answered3d++
            if (send.paid30d) paid30d++
            if (send.optedOut) optedOut++
        }
    }
    return {
        days: 7,
        sends,
        answered3d,
        paid30d,
        optedOut,
        answeredPct: sends > 0 ? Math.round((answered3d / sends) * 1000) / 10 : null,
        baseline: { ...BASELINE },
    }
}
