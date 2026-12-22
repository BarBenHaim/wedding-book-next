// The release of planned lead messages: the only place in the lead reviews that can write to a lead.
// Server only. It does nothing unless `admin_settings/leadReview.mode` is exactly `send`, and it never
// writes that document: the owner turns the switch.
//
// One pure function, decideRelease, holds every reason not to send. It runs inside the claim
// transaction, on the lead as it is stored at that moment, so whatever changed since the message was
// written (an answer, a payment, a hold, a refusal) is seen before anything leaves.
//
// The claim marks the plan `failed` / UNCONFIRMED and counts the message BEFORE the send. A run that
// dies half way therefore leaves a message that can never go out twice and that still counts for the
// two days and the three in a row. Success turns the mark into `sent`; a refusal by the account (the
// template, the token, the limits) gives the plan back and stops the run, the way leadNudge does.
//
// Reads:  admin_settings/leadReview, sales_leads (by review.status), sales_leads/{phone}.
// Writes: sales_leads/{phone} review.*, reviewSends, reviewOptedOutAtMs, turns, lastMessageAt,
//         updatedAt;
//         sales_runtime/lead_review_send (one stamp per run in send mode).
// No phone number goes to a log, the stamp or the result.

import { FieldValue } from 'firebase-admin/firestore'
import { ACCOUNT_REFUSALS } from '@/lib/customerFollowups'
import { adminDb } from '@/lib/firebaseAdmin'
import { normalizePhone } from './agent'
import { MEDIA } from './catalog'
import { sendableNow } from './followupPolicy'
import { isHoliday } from './israelHolidays'
import { msOf } from './leadNudgeCore'
import { OPT_OUT_LINE, checkReviewMessage } from './leadReviewChecks'
import { REVIEW_LIMITS, hasUnrecordedOptOut, needsApproval, reviewBlock, sendDecision, unansweredSends } from './leadReviewCore'
import { cancelPatch, inboundUnchanged, planIsTooOld } from './leadReviewPlan'
import { createReviewStore, handedToPerson } from './leadReviewRun'
import { listMedia } from './leads'
import { mergeMedia } from './mediaLibrary'
import { readSalesSettings } from './settingsStore'
import { FOLLOWUP_TEMPLATE, activeFollowupTemplate, readTemplateStatus, sendFollowupTemplate, sendWhatsAppText } from './whatsapp'

const MINUTE_MS = 60 * 1000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS
const WINDOW_MS = 24 * HOUR_MS

export { OPT_OUT_LINE }

// How long the owner has to stop a message after it was written.
export const PLAN_LEAD_MS = REVIEW_LIMITS.reviewIdleMs

// When the followups route runs (vercel.json; a test holds the two together).
export const RELEASE_SLOTS_UTC = Object.freeze([{ hour: 7, minute: 30 }, { hour: 15, minute: 30 }])
// The scheduler may start a run up to an hour after its minute.
const SLOT_DRIFT_MS = HOUR_MS
// Plain text this close to the end of the 24 hours could land outside them.
const WINDOW_MARGIN_MS = 20 * MINUTE_MS
// The route has 60 s and one send may hang for 12: nothing new starts after this.
const RUN_BUDGET_MS = 35_000
const LIST_LIMIT = 500

// ── The next slot ───────────────────────────────────────────────────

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

// ── The decision ────────────────────────────────────────────────────

const RELEASABLE = new Set(['planned', 'approved'])

// The owner has PLAN_LEAD_MS to stop a message. The one exception: its 24 hours close before the next
// slot. (A date on the plan is a separate wait, with no exception.)
function ownerHadTime(lead, nowMs) {
    const plannedAtMs = lead.review.plannedAtMs
    if (!Number.isFinite(plannedAtMs)) return false
    if (nowMs >= plannedAtMs + PLAN_LEAD_MS) return true
    const lastMs = msOf(lead.lastInboundAt)
    return lastMs != null && nowMs < lastMs + WINDOW_MS && lastMs + WINDOW_MS <= nextReleaseSlotMs(nowMs) + SLOT_DRIFT_MS
}

// Something of ours reached the lead after the plan was written (the owner, a sample), so the plan
// answers a conversation that has moved on. An approved plan is not judged: the owner's yes came later.
const weWroteSince = lead => lead.review.status === 'planned'
    && (Array.isArray(lead.turns) ? lead.turns : []).some(turn => turn?.role === 'assistant' && msOf(turn.at) > lead.review.plannedAtMs)

// Why this plan is over, whatever the hour.
function cancelReason(lead, { nowMs, ownerPhone }) {
    const { review } = lead
    if (!inboundUnchanged(lead)) return 'inbound'
    if (lead.reviewHold || review.hold) return 'hold'
    if (handedToPerson(lead, nowMs)) return 'human'
    const block = reviewBlock(lead, { nowMs, ownerPhone })
    if (block) return `blocked:${block}`
    // `blockedMessage` is quarantined and is never looked at.
    if (review.decision !== 'send' || review.stale || typeof review.message !== 'string' || !review.message.trim()) return 'no-message'
    if (weWroteSince(lead)) return 'we-wrote'
    return null
}

const hold = reason => ({ action: 'hold', reason })
const wait = reason => ({ action: 'wait', reason })

// The exact line for the template, or why there is none. What is checked here is what is sent and what
// joins the conversation.
function templateVerdict(lead, { settings, templateName, templateStatus }) {
    if (templateName !== FOLLOWUP_TEMPLATE) return hold('template-not-free-text')
    if (!settings.templateTested) return hold('template-not-tested')
    if (templateStatus !== 'APPROVED') return hold(`template-${String(templateStatus || 'UNKNOWN').toLowerCase()}`)

    const { message } = lead.review
    const isFirst = !(Array.isArray(lead.reviewSends) ? lead.reviewSends : []).some(send => send?.kind === 'template')
    const line = (isFirst ? `${message.trim()} ${OPT_OUT_LINE}` : message.trim()).replace(/ {2,}/g, ' ')
    // The message alone as well: with the last line on it, a repeat of a longer text would not be seen.
    const checks = [message, line].map(text => checkReviewMessage(text, lead, { asTemplate: true }))
    const failed = [...new Set(checks.flatMap(check => check.failed))]
    if (failed.length) return hold(`checks:${failed.join(',')}`)
    return { action: 'send', kind: 'template', text: line }
}

function textVerdict(lead, nowMs) {
    if (msOf(lead.lastInboundAt) + WINDOW_MS - nowMs < WINDOW_MARGIN_MS) return wait('window-closing')
    const text = lead.review.message.trim()
    const check = checkReviewMessage(text, lead)
    return check.ok ? { action: 'send', kind: 'text', text } : hold(`checks:${check.failed.join(',')}`)
}

// What to do with this lead's plan right now: { action, reason } with
//   skip      there is no plan to release
//   cancel    the plan is over
//   approval  an old lead: the owner decides
//   hold      something of ours is missing; the plan stays and the reason is recorded
//   wait      not yet
//   send      { kind: 'text' | 'template', text }
export function decideRelease(lead, { nowMs, settings, ownerPhone, templateName, templateStatus }) {
    if (!RELEASABLE.has(lead.review?.status)) return { action: 'skip' }

    const over = cancelReason(lead, { nowMs, ownerPhone })
    if (over) return { action: 'cancel', reason: over }
    if (lead.review.status === 'planned' && needsApproval(lead, settings)) return { action: 'approval' }
    if (lead.review.fallback === true && !settings.allowFallback) return hold('fallback')
    if (planIsTooOld(lead, nowMs)) return hold('plan-too-old')

    if (Number.isFinite(lead.review.whenMs) && lead.review.whenMs > nowMs) return wait('date')
    if (!ownerHadTime(lead, nowMs)) return wait('owner-time')
    const timing = sendDecision(lead, { nowMs })
    if (timing.kind === 'wait') return wait(timing.reason)
    return timing.kind === 'text' ? textVerdict(lead, nowMs) : templateVerdict(lead, { settings, templateName, templateStatus })
}

// What the claim writes: what the decision asks for, and a refusal nobody has recorded yet.
function claimPatch(lead, verdict, context) {
    const patch = {
        ...decisionPatch(lead, verdict, context),
        ...(hasUnrecordedOptOut(lead) ? { reviewOptedOutAtMs: context.nowMs } : {}),
    }
    return Object.keys(patch).length ? patch : null
}

// A plan that waits is left untouched.
function decisionPatch(lead, verdict, { nowMs, runId }) {
    switch (verdict.action) {
        case 'cancel': return cancelPatch(verdict.reason, nowMs)
        case 'approval': return { 'review.status': 'needs_approval' }
        case 'hold': return { 'review.heldReason': verdict.reason }
        case 'send': return {
            'review.status': 'failed',
            'review.sendError': 'UNCONFIRMED',
            'review.sendRunId': runId,
            'review.heldReason': '',
            // A date that has passed would have the reviewer write a second message on top of this one.
            'review.whenMs': null,
            reviewSends: [...(Array.isArray(lead.reviewSends) ? lead.reviewSends : []), { atMs: nowMs, kind: verdict.kind }],
        }
        default: return {}
    }
}

// ── The Firestore store ─────────────────────────────────────────────

export function createReleaseStore(db) {
    const leadRef = phone => db.collection('sales_leads').doc(phone)

    // Undoes this run's own claim, and nothing anybody else wrote in the meantime.
    const settleClaim = (phone, { nowMs, runId, kind }, patch, { keepSend }) => db.runTransaction(async tx => {
        const ref = leadRef(phone)
        const snap = await tx.get(ref)
        if (!snap.exists) return
        const lead = snap.data()
        const mine = lead.review?.status === 'failed' && lead.review.sendRunId === runId
        const sends = keepSend ? {} : {
            reviewSends: (lead.reviewSends || []).filter(send => !(send?.atMs === nowMs && send.kind === kind)),
        }
        const all = { ...(mine ? patch : {}), ...sends }
        if (Object.keys(all).length) tx.update(ref, all)
    })

    return {
        readSettings: () => createReviewStore(db).readSettings(),

        // Single-field query, no composite index.
        async listPlans() {
            const snap = await db.collection('sales_leads').where('review.status', 'in', [...RELEASABLE]).limit(LIST_LIMIT).get()
            return snap.docs.map(doc => ({ ...doc.data(), phone: doc.id }))
        },

        // Decides on the lead as it is stored now, and marks it, in one transaction. What comes back with
        // a send is also what is needed to give the plan back.
        async claim(phone, decide, { nowMs, runId }) {
            const ref = leadRef(phone)
            return db.runTransaction(async tx => {
                const snap = await tx.get(ref)
                if (!snap.exists) return { action: 'skip' }
                const lead = { ...snap.data(), phone }
                const verdict = decide(lead)
                const patch = claimPatch(lead, verdict, { nowMs, runId })
                if (patch) tx.update(ref, patch)
                return { ...verdict, before: { status: lead.review?.status, whenMs: lead.review?.whenMs ?? null } }
            })
        },

        // The account refused: nothing left, so the plan is as it was.
        release: (phone, mark, before) => settleClaim(phone, mark, {
            'review.status': before.status, 'review.whenMs': before.whenMs, 'review.sendError': null, 'review.sendRunId': null,
        }, { keepSend: false }),

        // `mayHaveArrived`: the message keeps counting for the gap and the three in a row.
        recordFailed: (phone, mark, { errorCode, mayHaveArrived }) => settleClaim(phone, mark, {
            'review.sendError': errorCode,
        }, { keepSend: mayHaveArrived }),

        // The line joins the conversation, so the bot knows what the lead is answering. The lead is
        // reviewed again after the two days, unless it wrote meanwhile or this was the last in a row.
        recordSent: (phone, { text, atMs }) => db.runTransaction(async tx => {
            const ref = leadRef(phone)
            const snap = await tx.get(ref)
            if (!snap.exists) return
            const lead = snap.data()
            const another = inboundUnchanged(lead) && unansweredSends(lead) < REVIEW_LIMITS.maxInRow
            tx.update(ref, {
                'review.status': 'sent',
                'review.sendError': null,
                'review.sentAtMs': atMs,
                'review.whenMs': another ? atMs + REVIEW_LIMITS.minGapMs : null,
                turns: FieldValue.arrayUnion({ role: 'assistant', text, at: atMs }),
                lastMessageAt: FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp(),
            })
        }),

        async stamp(result) {
            await db.collection('sales_runtime').doc('lead_review_send').set(result)
        },
    }
}

const productionDeps = () => ({
    ...createReleaseStore(adminDb),
    ownerPhone: normalizePhone(process.env.SALES_AGENT_OWNER_PHONE || ''),
    clock: () => Date.now(),
    // A bot that was switched off writes to nobody.
    async agentEnabled() {
        const registeredMediaKeys = Object.keys(mergeMedia(MEDIA, await listMedia()))
        return (await readSalesSettings({ registeredMediaKeys })).enabled === true
    },
    templateName: () => activeFollowupTemplate(),
    templateStatus: name => readTemplateStatus(name),
    sendText: sendWhatsAppText,
    sendTemplate: sendFollowupTemplate,
})

export const readReviewMode = async () => (await createReviewStore(adminDb).readSettings()).mode

// ── The run ─────────────────────────────────────────────────────────

const note = async write => {
    try {
        await write()
    } catch {
        console.warn('[lead-review-send] record failed')
    }
}

const emptyResult = () => ({
    status: 'ran', sent: 0, failed: 0, held: 0, needsApproval: 0, cancelled: 0, waiting: 0, errors: 0,
})

export async function releaseDue({ nowMs = Date.now(), deps = productionDeps() } = {}) {
    const settings = await deps.readSettings()
    if (settings?.mode !== 'send') return { ...emptyResult(), status: 'off' }

    const result = emptyResult()
    try {
        await releasePlans({ nowMs, deps, settings, result })
    } catch (error) {
        await note(() => deps.stamp({ ...result, status: 'failed', atMs: nowMs }))
        throw error
    }
    await note(() => deps.stamp({ ...result, atMs: nowMs }))
    return result
}

// Why nothing at all goes out in this run, or null.
async function closedReason({ nowMs, deps, settings }) {
    // Without a start date an old lead cannot be told from a new one, and old leads need the owner's yes.
    if (settings.sinceMs == null) return 'no-start-date'
    const hours = sendableNow(nowMs)
    if (!hours.ok) return hours.reason
    if (isHoliday(nowMs)) return 'holiday'
    return await deps.agentEnabled() ? null : 'agent-off'
}

// Plain text first, whoever is closest to the end of the 24 hours first; then the templates.
const byUrgency = nowMs => (a, b) => {
    const rank = lead => (nowMs - (msOf(lead.lastInboundAt) ?? 0) < WINDOW_MS ? 0 : 1)
    return rank(a) - rank(b) || (msOf(a.lastInboundAt) ?? 0) - (msOf(b.lastInboundAt) ?? 0)
}

async function releasePlans({ nowMs, deps, settings, result }) {
    const closed = await closedReason({ nowMs, deps, settings })
    if (closed) {
        result.status = closed
        return
    }
    const startedAt = deps.clock()
    const mark = { nowMs, runId: `rel-${nowMs}` }
    const plans = (await deps.listPlans()).sort(byUrgency(nowMs))

    const context = { nowMs, settings, ownerPhone: deps.ownerPhone, templateName: deps.templateName() }
    // Meta is asked once, and only when the answer is all that is missing for some lead.
    if (plans.some(lead => decideRelease(lead, context).reason === 'template-unknown')) {
        context.templateStatus = await deps.templateStatus(context.templateName)
    }
    const decide = lead => decideRelease(lead, context)

    for (const lead of plans) {
        const { phone } = lead
        if (result.sent + result.failed >= REVIEW_LIMITS.perRun) break
        if (deps.clock() - startedAt >= RUN_BUDGET_MS) {
            result.stopped = 'time'
            break
        }
        // A plan that only waits, or is held for a reason already on it, needs no transaction: a long
        // queue of those must not eat the time of the ones that can go.
        const listed = decide(lead)
        if (listed.action === 'wait' || (listed.action === 'hold' && lead.review.heldReason === listed.reason)) {
            count(result, listed)
            continue
        }
        let claim
        try {
            claim = await deps.claim(phone, decide, mark)
        } catch {
            // Nothing was sent; the others are independent.
            result.errors++
            console.warn('[lead-review-send] claim failed')
            continue
        }
        count(result, claim)
        if (claim.action !== 'send') continue
        result.stopped = await sendOne({ phone, claim, mark: { ...mark, kind: claim.kind }, deps, result })
        if (result.stopped) break
        delete result.stopped
    }
}

function count(result, { action, reason }) {
    if (action === 'cancel') result.cancelled++
    if (action === 'approval') result.needsApproval++
    if (action === 'wait') result.waiting++
    if (action === 'hold') {
        result.held++
        result.heldReasons = { ...result.heldReasons, [reason]: (result.heldReasons?.[reason] || 0) + 1 }
    }
}

// Sends one claimed message and settles its claim. Returns the code that stops the run, or null.
async function sendOne({ phone, claim, mark, deps, result }) {
    try {
        await (claim.kind === 'template' ? deps.sendTemplate : deps.sendText)(phone, claim.text)
    } catch (error) {
        const errorCode = error?.providerCode || error?.errorCode || 'PROVIDER_FAILED'
        console.warn('[lead-review-send] send refused', errorCode)
        if (ACCOUNT_REFUSALS.has(errorCode)) {
            // The account, not this lead: nothing left, so the plan is given back.
            await note(() => deps.release(phone, mark, claim.before))
            return errorCode
        }
        result.failed++
        // Only an answer from Meta, or our own refusal of the line, proves that nothing arrived.
        const mayHaveArrived = !Number.isInteger(error?.providerCode) && errorCode !== 'TEMPLATE_LINE_INVALID'
        await note(() => deps.recordFailed(phone, mark, { errorCode, mayHaveArrived }))
        // A hanging provider: the next one would hang too.
        return errorCode === 'GRAPH_TIMEOUT' ? errorCode : null
    }
    result.sent++
    const record = () => deps.recordSent(phone, { text: claim.text, atMs: mark.nowMs })
    // One more try at the record, never at the send: the same write twice leaves the same lead.
    await note(() => record().catch(record))
    return null
}
