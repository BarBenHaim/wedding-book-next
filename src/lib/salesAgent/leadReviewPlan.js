// The planned message on a lead's review: whether it is still waiting to go out, and cancelling it
// when the lead writes; and the lead's hard refusal, which is kept for good. Small on purpose: the inbound route imports it. Server only.

import { adminDb } from '@/lib/firebaseAdmin'
import { PLAN_MAX_AGE_MS, REVIEW_LIMITS, inboundUnchanged, isHardOptOut, isWaiting, planIsTooOld } from './leadReviewCore'

// The three pure helpers live in leadReviewCore (the screen reads them too) and stay importable from here.
export { PLAN_MAX_AGE_MS, inboundUnchanged, isWaiting, planIsTooOld }

// A plan the reviewer must not write over: it waits for its slot or for the owner.
export const planIsLive = (lead, nowMs) => isWaiting(lead) && inboundUnchanged(lead) && !planIsTooOld(lead, nowMs)

export const cancelPatch = (by, nowMs) => ({
    'review.status': 'cancelled',
    'review.cancelledBy': by,
    'review.cancelledAtMs': nowMs,
    // A date left behind would send the lead straight back to the reviewer. When it was over because we wrote,
    // nothing else would ever bring a silent lead back: they are looked at again after the gap.
    'review.whenMs': by === 'we-wrote' ? nowMs + REVIEW_LIMITS.minGapMs : null,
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
