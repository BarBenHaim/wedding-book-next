// The planned message on a lead's review: whether it is still waiting to go out, and cancelling it
// when the lead writes; and the lead's refusal, which is kept for good. Small on purpose: the inbound route imports it. Server only.

import { adminDb } from '@/lib/firebaseAdmin'
import { msOf } from './leadNudgeCore'
import { isOptOut } from './leadReviewCore'

// Written and not yet released, refused or cancelled.
const LIVE_STATUSES = new Set(['planned', 'approved', 'needs_approval'])

const isWaiting = lead => LIVE_STATUSES.has(lead?.review?.status)

// Nothing the lead wrote since the plan was made. A plan with no such time on it was not made by us.
export const inboundUnchanged = lead => {
    const based = lead?.review?.basedOnInboundMs
    return based !== undefined && msOf(lead.lastInboundAt) === based
}

// A plan the reviewer must not write over: it waits for its slot or for the owner.
export const planIsLive = lead => isWaiting(lead) && inboundUnchanged(lead)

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

// Marks the lead as one who refused, once and on that field alone. Nothing here clears it: only the
// owner may. A lead with no document is not created; the review run meets its message later.
export async function recordOptOut(phone, { db = adminDb, nowMs = Date.now() } = {}) {
    const ref = db.collection('sales_leads').doc(phone)
    return db.runTransaction(async tx => {
        const snap = await tx.get(ref)
        if (!snap.exists || snap.data().reviewOptedOutAtMs) return false
        tx.update(ref, { reviewOptedOutAtMs: nowMs })
        return true
    })
}

// The message that just arrived is not on the lead yet, so it is judged by its own text.
export async function recordOptOutOnInbound(phone, lead, text, options) {
    if (lead?.reviewOptedOutAtMs || !isOptOut(text)) return false
    return recordOptOut(phone, options)
}
