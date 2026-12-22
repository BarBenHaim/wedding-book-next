// The planned message on a lead's review: whether it is still waiting to go out, and cancelling it
// when the lead writes; and the lead's hard refusal, which is kept for good. Small on purpose: the inbound route imports it. Server only.

import { adminDb } from '@/lib/firebaseAdmin'
import { msOf } from './leadNudgeCore'
import { isHardOptOut } from './leadReviewCore'

// Written and not yet released, refused or cancelled.
const LIVE_STATUSES = new Set(['planned', 'approved', 'needs_approval'])

export const isWaiting = lead => LIVE_STATUSES.has(lead?.review?.status)

// Nothing the lead wrote since the plan was made. A plan with no such time on it was not made by us.
export const inboundUnchanged = lead => {
    const based = lead?.review?.basedOnInboundMs
    return based !== undefined && msOf(lead.lastInboundAt) === based
}

// A plan nobody approved is good for this long after it was written, or after its date when it has one.
// Then it is neither sent nor kept: the lead is reviewed again. One the owner approved never expires.
export const PLAN_MAX_AGE_MS = 3 * 24 * 3600 * 1000
export const planIsTooOld = (lead, nowMs) => lead?.review?.status === 'planned'
    && nowMs - Math.max(lead.review.plannedAtMs, lead.review.whenMs ?? 0) > PLAN_MAX_AGE_MS

// A plan the reviewer must not write over: it waits for its slot or for the owner.
export const planIsLive = (lead, nowMs) => isWaiting(lead) && inboundUnchanged(lead) && !planIsTooOld(lead, nowMs)

export const cancelPatch = (by, nowMs) => ({
    'review.status': 'cancelled',
    'review.cancelledBy': by,
    'review.cancelledAtMs': nowMs,
    // A date left behind would send the lead straight back to the reviewer.
    'review.whenMs': null,
})

// The lead wrote, so what we planned to say no longer fits. `lead` is what the caller already read: a
// lead with no plan costs nothing. The status is read again inside the transaction, so a message that
// was claimed for sending a moment ago keeps its record.
export async function cancelPlanOnInbound(phone, lead, { db = adminDb, nowMs = Date.now() } = {}) {
    if (!isWaiting(lead)) return false
    const ref = db.collection('sales_leads').doc(phone)
    return db.runTransaction(async tx => {
        const snap = await tx.get(ref)
        if (!snap.exists || !isWaiting(snap.data())) return false
        tx.update(ref, cancelPatch('inbound', nowMs))
        return true
    })
}

// Marks the lead as one who refused. One field, written blind: no read and no transaction, so it cannot
// meet the turns the bot is writing on the same document. `update` never creates a lead. The caller has
// read the lead and knows the mark is not there. Nothing here clears it: only the owner may.
export const recordOptOut = (phone, { db = adminDb, nowMs = Date.now() } = {}) =>
    db.collection('sales_leads').doc(phone).update({ reviewOptedOutAtMs: nowMs })

// The message that just arrived is not on the lead yet, so it is judged by its own text. A number with
// no document yet is left to the review run, which reads the message from the turns.
export async function recordOptOutOnInbound(phone, lead, text, options) {
    if (!lead || lead.isNew || lead.reviewOptedOutAtMs || !isHardOptOut(text)) return false
    await recordOptOut(phone, options)
    return true
}
