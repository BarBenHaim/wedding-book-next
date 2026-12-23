// What one lead row of the customers screen says about the lead's review: where he stands, the one
// state (today / waiting / until / closed), the planned message, and what the owner can do with it.
// Pure, and built field by field: nothing of the raw review travels to the screen except what is
// named here, and never the quarantined `blockedMessage`. Server only (the screen gets the result).
//
// Spec: the screen ("המסך") in lead-management-design-2026-12-22.md. The rules about WHEN a message
// goes out are the release's own (leadReviewCore: nextReleaseSlotMs, ownerHadTime, sendDecision), so
// "תצא היום ב-17:30" is only said for a plan that run would really send.

import { msOf } from './leadNudgeCore'
import {
    MAX_WHEN_AHEAD_MS, UNREADABLE_DAY, WHATSAPP_WINDOW_MS, WINDOW_MARGIN_MS, callbackAheadDay, deferredWithNoDay, inboundUnchanged, isWaiting, needsApproval,
    nextReleaseSlotMs, ownerHadTime, planIsTooOld, releasedAndSilent, reviewBlock,
    sendDecision, weWroteSince,
} from './leadReviewCore'
import {
    DECISION_WORDS, LABELS, NOTES, dayMonth, heldText, israelDay, israelTime, whyText,
} from './leadReviewText'

const DAY_MS = 24 * 3600 * 1000
// How far ahead a run is looked for: the furthest date a plan may have, and two weeks for a closed stretch after it.
const SEARCH_AHEAD_MS = MAX_WHEN_AHEAD_MS + 14 * DAY_MS
// More than two runs a day over that range; the search always ends, whatever it was given.
const SLOT_SEARCH = 100

const text = value => (typeof value === 'string' ? value.trim() : '')
const finite = value => (Number.isFinite(value) ? value : null)

// The first release run at which this plan would really go, with how it would go (text or template), or null
// when no run in the search range would send it.
function sendMoment(lead, nowMs) {
    const { whenMs } = lead.review
    let cursor = nowMs
    for (let i = 0; i < SLOT_SEARCH; i++) {
        const slot = nextReleaseSlotMs(cursor)
        // Too far, or the finder's answer when nothing opens in the two weeks after the last one.
        if (slot > nowMs + SEARCH_AHEAD_MS || slot > cursor + 13 * DAY_MS) return null
        cursor = slot
        // By then it would be reviewed again, not sent.
        if (planIsTooOld(lead, slot)) return null
        if (Number.isFinite(whenMs) && whenMs > slot) continue
        if (!ownerHadTime(lead, slot)) continue
        const timing = sendDecision(lead, { nowMs: slot })
        if (timing.kind === 'wait') continue
        // The release waits (window-closing) rather than send plain text in the last minutes of the 24 hours.
        if (timing.kind === 'text' && msOf(lead.lastInboundAt) + WHATSAPP_WINDOW_MS - slot < WINDOW_MARGIN_MS) continue
        return { slot, kind: timing.kind }
    }
    return null
}

// The day before which a plan does not go, whoever approves it: its own date or the day the lead named,
// whichever is later. null when neither is ahead.
function dayAhead(lead, nowMs) {
    const { whenMs } = lead.review
    const callback = callbackAheadDay(lead, nowMs)
    const days = [
        Number.isFinite(whenMs) && whenMs > nowMs ? israelDay(whenMs) : null,
        callback === UNREADABLE_DAY ? null : callback,
    ].filter(Boolean)
    return days.sort().at(-1) || null
}

const sendsOf = raw => {
    const list = (Array.isArray(raw.reviewSends) ? raw.reviewSends : []).filter(send => Number.isFinite(send?.atMs))
    return { count: list.length, lastAtMs: list.length ? Math.max(...list.map(send => send.atMs)) : null }
}

/**
 * The review block of a lead row, or null when the row has none (a lead who paid, a customer's book, the
 * owner's own number, a lead nobody reviews while the feature is off).
 *
 * `raw` is the lead document; `mode`, `sinceMs`, `allowFallback`, `templateTested` are admin_settings/leadReview's, and
 * `agentEnabled` is the bot's own switch (a bot that is off writes to nobody; an unread switch counts as off);
 * `attention` is deriveLead's bucket for the lead.
 */
export function reviewOf(raw, {
    nowMs, mode = 'off', sinceMs = null, allowFallback = false, templateTested = false, agentEnabled = true, ownerPhone = '', attention = null,
} = {}) {
    const block = reviewBlock(raw, { nowMs, ownerPhone })
    if (['paid', 'customer', 'owner'].includes(block) || raw.stage === 'closed_won') return null

    const r = raw.review && typeof raw.review === 'object' ? raw.review : null
    const held = Boolean(raw.reviewHold || r?.hold)
    if (!r && !held && (mode === 'off' || block === 'inactive')) return null

    const lastInboundMs = msOf(raw.lastInboundAt)
    // The shape the release rules read: plain milliseconds, so a Firestore timestamp is no problem.
    const lead = { ...raw, lastInboundAt: lastInboundMs, review: r || {}, reviewSends: Array.isArray(raw.reviewSends) ? raw.reviewSends : [] }
    const status = text(r?.status)
    const live = isWaiting(lead)
    // The lead wrote since the plan, or the plan is simply too old: two reasons, worded apart.
    const leadWrote = r != null && (r.stale === true || (live && status !== 'needs_approval' && !inboundUnchanged(lead)))
    const tooOld = r != null && !leadWrote && planIsTooOld(lead, nowMs)
    const stale = leadWrote || tooOld
    const planLive = live && !stale
    const waitingForApproval = status === 'needs_approval' && !tooOld
    // He answered after this review was written: it asks nothing more until the next one.
    const answered = r != null && r.answeredAtMs > (r.createdAtMs || 0)
    const decision = text(r?.decision)
    const reviewWhy = text(r?.why)
    const draft = planLive || waitingForApproval ? text(r?.message) : ''
    const question = r && !stale ? text(r.ownerQuestion) : ''
    const heldReason = text(r?.heldReason)
    const blockedDraft = r != null && !stale && decision === 'send' && status === 'none' && !text(r.message) && Boolean(text(r.blockedMessage))
    const failed = status === 'failed'
    const autopilot = mode === 'send' && Boolean(sinceMs) && agentEnabled === true
    // A plan that has nothing to send (never written by the reviewer, but the release would cancel it).
    const noMessage = planLive && !waitingForApproval && (decision !== 'send' || !draft)

    const notes = []
    const owner = r != null && (waitingForApproval || failed || (!stale && !answered && (
        decision === 'owner' || r.handoff === true || reviewWhy === 'unreadable' || Boolean(question) || (planLive && Boolean(heldReason)) || blockedDraft || noMessage
    )))

    const callbackDay = planLive ? callbackAheadDay(lead, nowMs) : null

    let state = 'none'
    let label = LABELS.unreviewed
    let asks = false
    let notSending = false
    let whenDay = null
    let when = ''
    let due = false

    if (['closed', 'opted-out', 'event-past'].includes(block) || (r && !stale && decision === 'close')) {
        state = 'closed'
        label = LABELS.closed
    } else if (held) {
        state = 'waiting'
        label = LABELS.held
    } else if (owner) {
        state = 'waiting'
        label = LABELS.waiting
        asks = true
        // The date is said before he approves: the yes does not send the message sooner.
        if (waitingForApproval) whenDay = dayAhead(lead, nowMs)
        if (failed) notes.push(NOTES.failed)
        if (blockedDraft) notes.push(NOTES.blocked)
        if (noMessage) notes.push(NOTES.noMessage)
        if (planLive && heldReason) notes.push(heldText(heldReason))
    } else if (attention === 'handoff') {
        state = 'waiting'
        label = LABELS.waiting
    } else if (planLive) {
        if (!autopilot) {
            state = 'waiting'
            label = LABELS.waiting
            notSending = true
            notes.push(agentEnabled !== true && mode === 'send' ? NOTES.botOff : mode === 'send' ? NOTES.noStart : NOTES.notSending)
        } else if (block === 'sample') {
            label = LABELS.sample
            notes.push(NOTES.sample)
        } else if (weWroteSince(lead)) {
            // The release cancels it at its next run: something of ours reached the lead after the plan.
            label = LABELS.willCancel
            notes.push(NOTES.willCancel)
        } else if (callbackDay === UNREADABLE_DAY || (status === 'planned' && !callbackDay && deferredWithNoDay(lead))) {
            state = 'waiting'
            label = LABELS.waiting
            asks = true
            notes.push(NOTES.laterNoDay)
        } else if (callbackDay) {
            state = 'until'
            whenDay = callbackDay
            label = LABELS.until(dayMonth(whenDay))
            when = dayMonth(whenDay)
        } else if (status === 'planned' && needsApproval(lead, { sinceMs })) {
            state = 'waiting'
            label = LABELS.waiting
            whenDay = dayAhead(lead, nowMs)
            notes.push(releasedAndSilent(lead) ? NOTES.released : NOTES.oldLead)
        } else if (status === 'planned' && r.fallback === true && !allowFallback) {
            state = 'waiting'
            label = LABELS.waiting
            asks = true
            notes.push(heldText('fallback'))
        } else {
            const moment = sendMoment(lead, nowMs)
            if (moment == null) {
                state = 'waiting'
                label = LABELS.waiting
                asks = true
                notes.push(NOTES.noSlot)
            } else if (moment.kind === 'template' && !templateTested) {
                // Outside the 24 hours it goes by template, and the template has not been tried on the owner's own phone.
                state = 'waiting'
                label = LABELS.waiting
                asks = true
                notes.push(heldText('template-not-tested'))
            } else if (israelDay(moment.slot) === israelDay(nowMs)) {
                state = 'today'
                label = LABELS.today(israelTime(moment.slot))
                whenDay = israelDay(moment.slot)
                when = `היום ב-${israelTime(moment.slot)}`
            } else {
                state = 'until'
                whenDay = israelDay(moment.slot)
                label = LABELS.until(dayMonth(whenDay))
                when = dayMonth(whenDay)
            }
        }
    } else if (r && !stale && Number.isFinite(r.whenMs) && r.whenMs > nowMs) {
        // A date ahead: for a wait, or the next look after a message that went out.
        state = 'until'
        whenDay = israelDay(r.whenMs)
        label = LABELS.until(dayMonth(whenDay))
        when = dayMonth(whenDay)
    } else if (r) {
        if (stale) {
            label = tooOld ? LABELS.tooOld : LABELS.stale
            notes.push(tooOld ? NOTES.tooOld : NOTES.stale)
        } else if (Number.isFinite(r.whenMs)) {
            // The date has come and nobody has written the next review yet. With the switch on, the next run does;
            // otherwise nothing will, and the step is his.
            label = LABELS.next
            whenDay = israelDay(r.whenMs)
            // Only while the reviewer does not run at all; in shadow and send it writes the next review within the hour.
            due = mode === 'off'
            if (due) notes.push(NOTES.due)
        } else if (status === 'sent') label = LABELS.sent
        else if (status === 'cancelled') label = LABELS.cancelled
        else label = LABELS.next
    }

    if (state === 'waiting' && whenDay) when = dayMonth(whenDay)

    return {
        standing: text(r?.standing),
        matters: text(r?.matters),
        blocker: text(r?.blocker),
        decision: DECISION_WORDS[decision] || '',
        why: whyText(reviewWhy),
        state,
        label,
        when,
        whenDay,
        message: !held && draft ? draft : null,
        question,
        // Exactly what PATCH `approve` accepts.
        needsApproval: waitingForApproval,
        // Which plan that is, sent back with the approval.
        plannedAtMs: finite(r?.plannedAtMs),
        // Exactly the statuses `cancel` and `hold` treat as a plan that waits.
        planWaiting: live,
        held,
        heldSinceMs: finite(raw.reviewHold?.sinceMs),
        fallback: r?.fallback === true,
        notSending,
        // The review itself asks something of him: this wakes a lead who would otherwise rest.
        asks,
        due,
        stale,
        notes,
        sends: sendsOf(raw),
    }
}
