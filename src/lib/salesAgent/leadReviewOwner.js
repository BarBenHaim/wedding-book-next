// What the owner can do with a lead's review, from the management screen: hold the lead, release it,
// cancel the planned message, approve one that waits for him, or answer a question the reviewer asked.
// Server only; PATCH /api/sales-agent/lead-review is the one caller.
//
// Nothing here sends anything, calls a model, or reads or writes `admin_settings/leadReview` (the mode and
// switch document: only the owner turns that). Every write is a targeted field update inside a transaction
// that reads the lead first, so an action sees the plan as it is stored at that moment, never a whole-lead
// overwrite.
//
// Reads:  sales_leads/{phone}, admin_settings/leadReviewGuidance.
// Writes: sales_leads/{phone}: `reviewHold`, `review.status`, `review.whenMs`, `review.cancelledBy`,
//         `review.cancelledAtMs`, `review.hold` (only to remove it);
//         admin_settings/leadReviewGuidance: { items: [{ atMs, text }], updatedAtMs }.
// The answers carry no phone number.
//
// A hold is `reviewHold: { sinceMs }` on the lead. It is separate from the 48 h pause for a person
// (`human`) and stays until `release`. The release step already reads it (cancelReason in
// leadReviewSend.js): a held lead's plan is cancelled there, never sent.

import { FieldValue } from 'firebase-admin/firestore'
import { clean, MAX_FACT_CHARS } from './leadReviewModel'
import { cancelPatch, isWaiting } from './leadReviewPlan'

export const GUIDANCE_DOC = Object.freeze({ collection: 'admin_settings', id: 'leadReviewGuidance' })
// Newest answers only: the prompt has room for few, and an old rule the owner has since changed his mind
// about should fall out by itself.
export const MAX_GUIDANCE_ITEMS = 20
// The reviewer's prompt keeps this much of each item and cuts the rest, so a longer text would only be
// stored to be silently shortened.
export const MAX_GUIDANCE_CHARS = MAX_FACT_CHARS
const SEPARATOR = ' — '
// A question squeezed below this says nothing; the answer goes alone.
const MIN_QUESTION_CHARS = 12

export const ACTIONS = Object.freeze(['hold', 'release', 'cancel', 'approve', 'answer'])

const fail = (status, error) => ({ status, body: { ok: false, error } })
const ok = (action, extra = {}) => ({ status: 200, body: { ok: true, action, ...extra } })

const leadRef = (db, phone) => db.collection('sales_leads').doc(phone)
const guidanceRef = db => db.collection(GUIDANCE_DOC.collection).doc(GUIDANCE_DOC.id)

const hasHold = lead => !!lead?.reviewHold
// The release step also reads a hold written inside the review. Nothing writes one today.
const hasReviewHold = lead => !!lead?.review?.hold

// ── The five actions on a lead ──────────────────────────────────────

// Each one decides from the lead as the transaction read it: { patch?, ...the answer }.
const decisions = {
    hold(lead, nowMs) {
        const waiting = isWaiting(lead)
        const alreadyHeld = hasHold(lead)
        // The first hold time is kept: it is when the owner took the lead, not when he last clicked.
        const patch = {
            ...(alreadyHeld ? {} : { reviewHold: { sinceMs: nowMs } }),
            // A held lead is never released: a plan that waits is over (the same patch the inbound uses).
            ...(waiting ? cancelPatch('owner', nowMs) : {}),
        }
        return { patch, ...ok('hold', { held: true, cancelledPlan: waiting, ...(alreadyHeld ? { alreadyHeld: true } : {}) }) }
    },

    release(lead, nowMs) {
        if (!hasHold(lead) && !hasReviewHold(lead)) return fail(409, 'not-held')
        // A plan that waits keeps its own date: `whenMs` is also the earliest time it may go out.
        const waiting = isWaiting(lead)
        const patch = {
            ...(hasHold(lead) ? { reviewHold: FieldValue.delete() } : {}),
            ...(hasReviewHold(lead) ? { 'review.hold': FieldValue.delete() } : {}),
            // A new review is due on the next run. The plan the owner cancelled stays cancelled.
            ...(waiting ? {} : { 'review.whenMs': nowMs }),
        }
        return { patch, ...ok('release', { released: true, reviewSoon: !waiting }) }
    },

    cancel(lead, nowMs) {
        if (!isWaiting(lead)) return fail(409, 'no-live-plan')
        return { patch: cancelPatch('owner', nowMs), ...ok('cancel', { cancelled: true }) }
    },

    approve(lead) {
        // Only a plan that waits for the owner. Anything else is not his to approve.
        if (lead?.review?.status !== 'needs_approval') return fail(409, 'not-awaiting-approval')
        return { patch: { 'review.status': 'approved' }, ...ok('approve', { approved: true }) }
    },
}

async function actOnLead(db, phone, action, nowMs) {
    const ref = leadRef(db, phone)
    return db.runTransaction(async tx => {
        const snap = await tx.get(ref)
        if (!snap.exists) return fail(404, 'no-lead')
        const { patch, status, body } = decisions[action](snap.data(), nowMs)
        if (patch && Object.keys(patch).length > 0) tx.update(ref, patch)
        return { status, body }
    })
}

// ── Guidance: the owner's answers, for every later review ───────────

const itemsOf = data => (Array.isArray(data?.items) ? data.items : [])
    .filter(item => item && typeof item.text === 'string' && item.text && Number.isFinite(item.atMs))
    .map(item => ({ atMs: item.atMs, text: item.text }))

// Cleaned like every other word that goes into the prompt as data, and cut where the prompt cuts.
export const cleanGuidance = text => (typeof text === 'string' ? clean(text, MAX_GUIDANCE_CHARS) : '')

// What the reviewer is told, newest first: the prompt cuts its guidance block from the end, so the
// owner's latest answer must come first. Strings, which is what the prompt takes.
export async function readGuidance(db) {
    const snap = await guidanceRef(db).get()
    return itemsOf(snap.exists ? snap.data() : null)
        .sort((a, b) => b.atMs - a.atMs)
        .map(item => item.text)
}

// The question and the answer as one line that means something on a lead it was not asked about. The
// answer is never the part that gets cut.
function proposalOf(question, answer) {
    const q = clean(question, MAX_GUIDANCE_CHARS)
    const room = MAX_GUIDANCE_CHARS - answer.length - SEPARATOR.length
    if (!q || room < MIN_QUESTION_CHARS) return answer
    return `${q.length > room ? `${q.slice(0, room - 1)}…` : q}${SEPARATOR}${answer}`
}

async function answerFor(db, phone, { text, confirm }, nowMs) {
    const cleaned = cleanGuidance(text)
    if (!cleaned) return fail(400, 'bad-text')

    const lead = await leadRef(db, phone).get()
    if (!lead.exists) return fail(404, 'no-lead')

    // Call 1: only a proposal. The owner reads it, may change it, and sends it again with `confirm`.
    if (confirm !== true) {
        return ok('answer', { stored: false, proposal: proposalOf(lead.data()?.review?.ownerQuestion, cleaned) })
    }

    // Call 2: exactly the wording sent, cleaned and capped again here, whatever the screen did.
    await db.runTransaction(async tx => {
        const ref = guidanceRef(db)
        const snap = await tx.get(ref)
        const items = itemsOf(snap.exists ? snap.data() : null)
        if (items.some(item => item.text === cleaned)) return
        tx.set(ref, { items: [...items, { atMs: nowMs, text: cleaned }].slice(-MAX_GUIDANCE_ITEMS), updatedAtMs: nowMs })
    })
    return ok('answer', { stored: true })
}

// ── The one entry ───────────────────────────────────────────────────

// { status, body } for the route. `phone` is already normalised. Input that is wrong is refused before
// anything is read; a lead that is not there is a 404 and nothing is written.
export async function applyOwnerAction({ phone, action, text, confirm }, { db, nowMs = Date.now() }) {
    if (typeof action !== 'string' || !ACTIONS.includes(action)) return fail(400, 'bad-action')
    if (action === 'answer') {
        if (typeof text !== 'string') return fail(400, 'bad-text')
        return answerFor(db, phone, { text, confirm }, nowMs)
    }
    return actOnLead(db, phone, action, nowMs)
}
