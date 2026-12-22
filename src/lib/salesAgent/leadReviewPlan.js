// The planned message on a lead's review: whether it is still waiting to go out, and cancelling it
// when the lead writes. Small on purpose: the inbound route imports it. Server only.

import { adminDb } from '@/lib/firebaseAdmin'
import { msOf } from './leadNudgeCore'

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
