// The run that reads the leads and writes a review on each lead that is due. Server only.
//
// This file only WRITES reviews. It has no send dependency at all: with `admin_settings/leadReview.mode`
// `off` it does nothing, with `shadow` and with `send` it writes reviews. The release of planned reviews
// in `send` mode is leadReviewSend.js. Nobody is messaged from here.
//
// Reads:  admin_settings/leadReview { mode, sinceMs, dailyUsdCap, templateTested, allowFallback }, sales_leads (two range queries),
//         admin_settings/leadReviewGuidance (the owner's answers, once per run, handed to every review),
//         sales_usage/{israel day}.leadReviewUsd (the reviews' own share of the ledger recordSpend
//         writes; no second ledger).
// Writes: sales_leads/{phone}.review (dotted-path update, so no other lead field is touched and a lead
//         that was deleted meanwhile is not recreated), sales_leads/{phone}.reviewFailedAtMs when the
//         model failed on that lead, sales_leads/{phone}.reviewOptedOutAtMs for a refusal that was not
//         recorded yet, and sales_runtime/lead_review (one stamp per run).
// No phone number goes to a log, the stamp or the result.
//
// The review lives on the lead, never on a wedding document.

import { adminDb } from '@/lib/firebaseAdmin'
import { callClaude, normalizePhone, providerDeadlineAt } from './agent'
import { noteClaudeOutcome } from './claudeHealth'
import { isoInIsrael } from './leadsView'
import { msOf } from './leadNudgeCore'
import { readBookPhones, requireBookPhones } from './bookPhones'
import { MAX_WHEN_AHEAD_MS, REVIEW_LIMITS, WHATSAPP_WINDOW_MS, hasUnrecordedOptOut, reviewBlock, reviewNeeded } from './leadReviewCore'
import { parseReviewSettings } from './leadReviewSettings'
import { planIsLive, planIsTooOld, recordOptOut } from './leadReviewPlan'
import { recordSpend } from './leads'
import { reviewLead } from './leadReviewModel'
import { readGuidance } from './leadReviewOwner'
import { isPausedForHuman } from './leadsCore'

// The reader lives in its own small file; it stays importable from here.
export { readBookPhones }

const DAY_MS = 24 * 3600 * 1000

// A first shadow run must be bounded even when the owner has set nothing.
export const DEFAULT_DAILY_USD_CAP = 2
// The furthest date a review may carry; the lead is looked at again by then anyway. The screen reads it too.
export { MAX_WHEN_AHEAD_MS }
// A wait with no date gets one, so a silent lead does not drop out.
const WAIT_DEFAULT_MS = 3 * DAY_MS
// Six calls of up to 16 s each do not fit a 60 s function: no new review starts after this much of the
// run has passed, and a call never outlives the run's own deadline.
export const RUN_START_BUDGET_MS = 40_000
export const RUN_DEADLINE_MS = 55_000
// A lead whose review just failed stands behind the others for this long, so it cannot block the queue.
const FAILED_BACKOFF_MS = 6 * 3600 * 1000

const FETCH_LIMIT = 500

// ── What gets stored ────────────────────────────────────────────────

const text = value => (typeof value === 'string' ? value : '')

// An owner (or a person) answering the lead's chat: the chat is theirs, whatever the 48 h pause says.
export const handedToPerson = (lead, nowMs) => lead?.stage === 'handoff' || !!lead?.human || !!lead?.humanSince
    || isPausedForHuman(lead, nowMs)

// What goes on `sales_leads/{phone}.review`. Pure; the Firestore store and the fake store both use it.
//
// EVERY key is written on EVERY save: the write merges field by field, so a key left out would keep
// the value of an earlier review (a cleared `whenMs`, an old `blockedMessage`, a stale flag). Never
// written here: `optedOut` and `leadDateMs`, which belong to other writers and survive the merge (an
// opted-out lead is blocked before it is ever reviewed).
//
// `blockedMessage` is quarantined text. It is NEVER to be sent or shown as the message: it is what the
// model wanted to write and was not allowed to (failed the checks, or the lead is with a person, or
// the lead wrote while the model was thinking).
export function buildStoredReview({ review, lead, basedOnInboundMs, nowMs, runId }) {
    const based = Number.isFinite(basedOnInboundMs) ? basedOnInboundMs : null
    const stale = msOf(lead?.lastInboundAt) !== based
    const handoff = handedToPerson(lead, nowMs)

    let decision = review.decision
    let message = text(review.message)
    let blockedMessage = text(review.blockedMessage)
    // Whatever the model drafted that may not go out is kept in quarantine, never as `message`.
    if (handoff) decision = 'owner'
    if ((handoff || stale) && message) {
        blockedMessage = blockedMessage || message
        message = ''
    }

    // A message meant for a day further away than that is never pulled in and sent early: it becomes a wait,
    // and the capped date is only when the lead is looked at again.
    if (decision === 'send' && review.whenMs > nowMs + MAX_WHEN_AHEAD_MS) {
        decision = 'wait'
        blockedMessage = blockedMessage || message
        message = ''
    }

    // Bounded and whole: far-future guesses are pulled in, a date sooner than the idle time is lifted to
    // it (the lead is not looked at again within three hours anyway), and a stale or handed-off review
    // has no date.
    const asked = Number.isFinite(review.whenMs) ? review.whenMs : (decision === 'wait' ? nowMs + WAIT_DEFAULT_MS : null)
    const whenMs = !handoff && !stale && asked != null
        ? Math.min(Math.max(Math.ceil(asked), nowMs + REVIEW_LIMITS.reviewIdleMs), nowMs + MAX_WHEN_AHEAD_MS)
        : null

    const planned = decision === 'send' && !!message && !stale && !handoff
    return {
        standing: text(review.standing),
        matters: text(review.matters),
        blocker: text(review.blocker),
        decision,
        whenMs,
        why: text(review.why),
        message,
        ownerQuestion: text(review.ownerQuestion),
        blockedMessage,
        status: planned ? 'planned' : 'none',
        stale,
        handoff,
        // Written by a provider other than the first choice: later steps may decide not to plan it.
        fallback: review.fallback === true,
        // The run's own clock for all three: a stale save stamped later than the lead's new message
        // would hide the lead from the next review.
        plannedAtMs: nowMs,
        createdAtMs: nowMs,
        runId,
        basedOnInboundMs: based,
        // What the release step leaves on a review; a new review starts clean.
        heldReason: '',
        sendError: null,
        sendRunId: null,
        sentAtMs: null,
        cancelledBy: null,
        cancelledAtMs: null,
        // The owner's yes and his answer were about the review before this one.
        approvedAtMs: null,
        answeredAtMs: null,
    }
}

// ── The Firestore store ─────────────────────────────────────────────

export function createReviewStore(db) {
    const leadRef = phone => db.collection('sales_leads').doc(phone)
    return {
        async readSettings() {
            const data = (await db.collection('admin_settings').doc('leadReview').get()).data() || {}
            const cap = data.dailyUsdCap == null || data.dailyUsdCap === '' ? NaN : Number(data.dailyUsdCap)
            return {
                // sinceMs, templateTested and allowFallback are for the release step (leadReviewSend.js).
                ...parseReviewSettings(data),
                // An explicit 0 stays 0 (no model calls); only a missing or unreadable cap gets the default.
                dailyUsdCap: Number.isFinite(cap) && cap >= 0 ? cap : DEFAULT_DAILY_USD_CAP,
            }
        },

        // Leads that wrote in the last 30 days, plus leads whose event is still ahead. Two single-field
        // queries (no composite index), merged by phone. Whole documents: the rules read `turns`.
        async listActive(nowMs) {
            const from = new Date(nowMs - REVIEW_LIMITS.activeDays * DAY_MS)
            const [recent, ahead] = await Promise.all([
                // Newest first, so the limit never drops the leads who wrote last; the soonest events first
                // for the same reason. Range and order on one field need no composite index.
                db.collection('sales_leads').where('lastInboundAt', '>=', from).orderBy('lastInboundAt', 'desc').limit(FETCH_LIMIT).get(),
                db.collection('sales_leads').where('eventDate', '>=', isoInIsrael(nowMs)).orderBy('eventDate', 'asc').limit(FETCH_LIMIT).get(),
            ])
            const byPhone = new Map()
            for (const doc of [...recent.docs, ...ahead.docs]) byPhone.set(doc.id, { ...doc.data(), phone: doc.id })
            return [...byPhone.values()]
        },

        // The lead is read inside the transaction: if it wrote since the model started, the review is
        // saved but stale and not planned. The release step re-checks the same fields before any send.
        async saveReview(phone, review, basedOnInboundMs, { nowMs, runId }) {
            const ref = leadRef(phone)
            return db.runTransaction(async tx => {
                const snap = await tx.get(ref)
                // A plan that became live while the model was working (the owner's yes) is not written over.
                if (!snap.exists || planIsLive(snap.data(), nowMs)) return { saved: false }
                const stored = buildStoredReview({ review, lead: snap.data(), basedOnInboundMs, nowMs, runId })
                const patch = {}
                for (const [key, value] of Object.entries(stored)) patch[`review.${key}`] = value
                tx.update(ref, patch)
                return { saved: true, status: stored.status, stale: stored.stale }
            })
        },

        // The owner's answers to the reviewer's questions, newest first (leadReviewOwner.js writes them).
        readGuidance: () => readGuidance(db),

        recordOptOut: (phone, nowMs) => recordOptOut(phone, { db, nowMs }),

        async markReviewFailed(phone, nowMs) {
            await leadRef(phone).update({ reviewFailedAtMs: nowMs })
        },

        // What the reviews themselves spent today (Israel day): the `leadReviewUsd` field of the document
        // recordSpend increments. The bot's replies are in `usd` and do not count against the cap.
        async spentToday(nowMs) {
            const snap = await db.collection('sales_usage').doc(isoInIsrael(nowMs)).get()
            return Number(snap.data()?.leadReviewUsd) || 0
        },

        async stamp(result) {
            await db.collection('sales_runtime').doc('lead_review').set(result)
        },
    }
}

// The model call as production makes it: it may never outlive the run, its cost is booked with the
// reviews' own tag (their cap counts only that), and every answer or error is noted for the Claude
// health alert the way the reply route does, so a low-credit Claude that a fallback provider covered is
// noticed too. An answer from a fallback provider marks the review `fallback: true`.
export const productionDeps = () => ({
    ...createReviewStore(adminDb),
    readBookPhones: nowMs => readBookPhones(adminDb, { nowMs }),
    ownerPhone: normalizePhone(process.env.SALES_AGENT_OWNER_PHONE || ''),
    clock: () => Date.now(),
    review: async (lead, { nowMs, deadlineAtMs, guidance, openBook }) => {
        let fallback = false
        const review = await reviewLead(lead, {
            nowMs,
            guidance,
            openBook,
            record: entry => recordSpend({ ...entry, purpose: 'leadReview' }),
            call: async input => {
                const answer = await callClaude({ ...input, deadlineAtMs: Math.min(providerDeadlineAt(), deadlineAtMs) })
                noteClaudeOutcome(answer)
                if (answer?.fallbackFrom || answer?.fallbackError) fallback = true
                return answer
            },
        })
        return fallback ? { ...review, fallback: true } : review
    },
    // A provider that threw: the original error is the cause of the review error.
    noteFailure: error => noteClaudeOutcome(error?.cause),
})

// ── The run ─────────────────────────────────────────────────────────

const LOW_CREDIT = 'low_credit'

// The account is out of credit: the wrapper's own code, the provider error under it, or the fallback
// code recorded when another provider answered instead (claudeHealth.js reads the same field).
const isLowCredit = error => [error?.errorCode, error?.cause?.errorCode, error?.cause?.fallbackError, error?.fallbackError]
    .includes(LOW_CREDIT)

const note = async write => {
    try {
        await write()
    } catch {
        console.warn('[lead-review] record failed')
    }
}

// The stamp holds counts and codes only, and no `undefined` (Firestore refuses it, and a swallowed
// refusal would read as "never ran").
const stampOf = (result, { mode, nowMs }) => {
    const { status, reviewed, skipped, failed, unreadable, stoppedBy, reason } = result
    return { atMs: nowMs, mode, status, reviewed, skipped, failed, unreadable, stoppedBy: stoppedBy ?? null, ...(reason ? { reason } : {}) }
}

// Every run is stamped, whatever came of it, so "it ran and did nothing" can be told from "it never ran".
export async function runLeadReviews({ nowMs = Date.now(), deps = productionDeps() } = {}) {
    let mode = 'off'
    const result = { status: 'ran', reviewed: 0, skipped: 0, failed: 0, unreadable: 0, stoppedBy: null }
    try {
        const settings = await deps.readSettings()
        mode = parseReviewSettings(settings).mode
        if (mode === 'off') {
            result.status = 'off'
        } else {
            await reviewDue({ nowMs, deps, settings, result })
            if (result.stoppedBy) result.status = 'stopped'
        }
    } catch (error) {
        result.status = 'failed'
        result.stoppedBy = 'error'
        console.warn('[lead-review] run failed', error?.code || 'UNKNOWN')
        await note(() => deps.stamp(stampOf(result, { mode, nowMs })))
        throw error
    }
    await note(() => deps.stamp(stampOf(result, { mode, nowMs })))
    return { mode, ...result }
}

const failedLately = (lead, nowMs) => Number(nowMs - (msOf(lead.reviewFailedAtMs) ?? -Infinity) < FAILED_BACKOFF_MS)

const windowClosed = (lead, nowMs) => Number(!(nowMs - (msOf(lead.lastInboundAt) ?? -Infinity) < WHATSAPP_WINDOW_MS))

async function reviewDue({ nowMs, deps, settings, result }) {
    const clock = deps.clock || (() => Date.now())
    const startedAt = clock()
    const runId = `lr-${nowMs}`

    // The owner's answers go into every review. Without them a review could contradict what he said, so
    // a read that fails stops the run (the same as an unreadable spend), and no model call is made.
    let guidance = []
    try {
        guidance = (await deps.readGuidance?.()) ?? []
    } catch {
        result.stoppedBy = 'error'
        result.reason = 'guidance_unreadable'
        return
    }

    // Without the book owners' phones a customer cannot be told from a lead, so the run stops like an unread spend.
    let bookPhones = null
    try {
        bookPhones = await requireBookPhones(deps, nowMs)
    } catch {
        result.stoppedBy = 'error'
        result.reason = 'books_unreadable'
        return
    }

    const listed = await deps.listActive(nowMs)
    await Promise.all(listed.filter(hasUnrecordedOptOut)
        .map(lead => note(async () => deps.recordOptOut?.(lead.phone, nowMs))))
    const due = listed
        .filter(lead => reviewBlock(lead, { nowMs, ownerPhone: deps.ownerPhone, bookPhones }) === null
            && !planIsLive(lead, nowMs) && (planIsTooOld(lead, nowMs) || reviewNeeded(lead, { nowMs })))
        // The leads whose review did not just fail; then those who can still be answered in plain text (24 hours
        // from their last message); in each, whoever has waited longest for us.
        .sort((a, b) => failedLately(a, nowMs) - failedLately(b, nowMs) || windowClosed(a, nowMs) - windowClosed(b, nowMs)
            || (msOf(a.lastInboundAt) ?? 0) - (msOf(b.lastInboundAt) ?? 0))
    result.eligible = due.length
    result.skipped = listed.length - due.length

    for (const lead of due) {
        if (result.reviewed + result.failed >= REVIEW_LIMITS.reviewsPerRun) break
        if (clock() - startedAt >= RUN_START_BUDGET_MS) {
            result.stoppedBy = 'time'
            break
        }

        // Before every call, not once per run: the ledger moves with each one. A spend that cannot be
        // read is not "nothing spent".
        let spent
        try {
            spent = await deps.spentToday(nowMs)
        } catch {
            result.stoppedBy = 'cap'
            result.reason = 'spend_unreadable'
            break
        }
        if (!Number.isFinite(spent) || spent >= settings.dailyUsdCap) {
            result.stoppedBy = 'cap'
            break
        }

        const basedOnInboundMs = msOf(lead.lastInboundAt)
        let review
        try {
            review = await deps.review(lead, {
                nowMs, deadlineAtMs: startedAt + RUN_DEADLINE_MS, guidance,
                // Yes or no only: the phones stay here.
                openBook: bookPhones.open?.has(normalizePhone(lead.phone)) === true,
            })
        } catch (error) {
            // A provider failure stops the run: the next lead would fail the same way and spend the same.
            // No review is written for this lead.
            result.failed++
            result.stoppedBy = error?.reviewFailed ? 'model' : 'error'
            result.reason = isLowCredit(error) ? LOW_CREDIT : (typeof error?.errorCode === 'string' ? error.errorCode : 'provider_error')
            console.warn('[lead-review] model call failed', result.reason)
            if (error?.reviewFailed) await note(async () => deps.noteFailure?.(error))
            // An empty account says nothing about this lead.
            if (result.reason !== LOW_CREDIT) await note(async () => deps.markReviewFailed?.(lead.phone, nowMs))
            break
        }

        try {
            const saved = await deps.saveReview(lead.phone, review, basedOnInboundMs, { nowMs, runId })
            if (saved?.saved === false) {
                result.skipped++
            } else {
                result.reviewed++
                if (review?.why === 'unreadable') result.unreadable++
                if (saved?.stale) result.stale = (result.stale || 0) + 1
            }
        } catch {
            // This lead's write failed; the others are independent.
            result.failed++
            console.warn('[lead-review] save failed')
        }
    }
}
