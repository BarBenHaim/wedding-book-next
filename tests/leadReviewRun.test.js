// The run that writes lead reviews: off does nothing, shadow only writes, a dead model or a spent cap
// stops it, and every run leaves a stamp. All data below is invented; the store is a fake.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ callClaude: vi.fn(), recordSpend: vi.fn(), noteClaudeOutcome: vi.fn() }))
vi.mock('@/lib/firebaseAdmin', () => ({ adminDb: {}, adminAuth: {} }))
vi.mock('@/lib/salesAgent/agent', async importOriginal => ({ ...(await importOriginal()), callClaude: mocks.callClaude }))
vi.mock('@/lib/salesAgent/leads', async importOriginal => ({ ...(await importOriginal()), recordSpend: mocks.recordSpend }))
vi.mock('@/lib/salesAgent/claudeHealth', () => ({ noteClaudeOutcome: mocks.noteClaudeOutcome }))
vi.mock('firebase-admin/firestore', () => ({
    FieldValue: { increment: v => v, serverTimestamp: () => 'ts', delete: () => 'del' },
}))

import {
    DEFAULT_DAILY_USD_CAP,
    RUN_START_BUDGET_MS,
    buildStoredReview,
    createReviewStore,
    readBookPhones,
    productionDeps,
    runLeadReviews,
} from '@/lib/salesAgent/leadReviewRun'
import { REVIEW_LIMITS, isOpenBook, reviewNeeded, splitBookPhones } from '@/lib/salesAgent/leadReviewCore'

const H = 3600 * 1000
const DAY = 24 * H
// Tuesday 10:00 in Israel.
const now = Date.parse('2026-12-01T10:00:00+02:00')

// A lead whose last word is ours and who has been quiet for `hoursAgo` hours: due for a review.
const waiting = (n, hoursAgo = 5, over = {}) => ({
    phone: `97250111${String(n).padStart(4, '0')}`,
    stage: 'offer_sent',
    createdAt: now - 3 * DAY,
    lastInboundAt: now - hoursAgo * H,
    turns: [{ role: 'user', text: 'שלום, מעוניין בספר' }, { role: 'assistant', text: 'היי, אשמח לעזור' }],
    ...over,
})

const sendReview = (over = {}) => ({
    standing: 'שאל על הספר', matters: 'התאריך', blocker: 'לא ידוע', decision: 'send', whenMs: null,
    why: 'שקט כמה שעות', message: 'היי, רציתי לבדוק אם יש עוד שאלות', ownerQuestion: '', ...over,
})

function fakeDeps({ leads = [], settings = {}, review, spent = () => 0, clock, guidance = [] } = {}) {
    const byPhone = new Map(leads.map(lead => [lead.phone, { ...lead }]))
    const saved = []
    const deps = {
        saved, byPhone, stamps: [],
        ownerPhone: '972520000000',
        readBookPhones: vi.fn(async () => new Set()),
        readSettings: vi.fn(async () => ({ mode: 'shadow', sinceMs: null, dailyUsdCap: 2, ...settings })),
        listActive: vi.fn(async () => [...byPhone.values()].map(lead => ({ ...lead }))),
        review: vi.fn(review || (async () => sendReview())),
        readGuidance: vi.fn(async () => guidance),
        // Same builder the Firestore store uses, on the fake's own (possibly changed) copy of the lead.
        saveReview: vi.fn(async (phone, rev, basedOnInboundMs, ctx) => {
            const stored = buildStoredReview({ review: rev, lead: byPhone.get(phone), basedOnInboundMs, ...ctx })
            saved.push({ phone, stored })
            byPhone.get(phone).review = { ...byPhone.get(phone).review, ...stored }
            return { saved: true, status: stored.status, stale: stored.stale }
        }),
        spentToday: vi.fn(async () => spent(saved.length)),
        stamp: vi.fn(async result => { deps.stamps.push(result) }),
        noteFailure: vi.fn(),
        // The runner must never reach for any of these.
        send: vi.fn(), sendText: vi.fn(), sendTemplate: vi.fn(),
    }
    if (clock) deps.clock = clock
    return deps
}
const run = deps => runLeadReviews({ nowMs: now, deps })
const failure = (errorCode, cause) => Object.assign(new Error(`lead review failed: ${errorCode}`, { cause }), { reviewFailed: true, errorCode })

beforeEach(() => vi.spyOn(console, 'warn').mockImplementation(() => {}))

describe('the mode', () => {
    it.each(['off', undefined, 'maybe', 'SHADOW', 7])('does nothing and stamps when the mode is %s', async mode => {
        const deps = fakeDeps({ leads: [waiting(1)], settings: { mode } })
        const result = await run(deps)
        expect(result).toMatchObject({ status: 'off', mode: 'off', reviewed: 0, failed: 0 })
        expect(deps.listActive).not.toHaveBeenCalled()
        expect(deps.spentToday).not.toHaveBeenCalled()
        expect(deps.review).not.toHaveBeenCalled()
        expect(deps.saved).toEqual([])
        expect(deps.stamps).toEqual([{ atMs: now, mode: 'off', status: 'off', reviewed: 0, skipped: 0, failed: 0, unreadable: 0, stoppedBy: null }])
    })

    it.each(['shadow', 'send'])('writes reviews and nothing else in mode %s', async mode => {
        const deps = fakeDeps({ leads: [waiting(1)], settings: { mode } })
        expect(await run(deps)).toMatchObject({ status: 'ran', mode, reviewed: 1 })
        expect(deps.saved).toHaveLength(1)
        expect(deps.send).not.toHaveBeenCalled()
        expect(deps.sendText).not.toHaveBeenCalled()
        expect(deps.sendTemplate).not.toHaveBeenCalled()
    })
})

describe('who is reviewed', () => {
    it('reviews only leads that pass the block rules and are due, oldest waiting first, six at most', async () => {
        const due = Array.from({ length: 8 }, (_unused, i) => waiting(i + 1, 4 + i))
        const leads = [
            ...due,
            waiting(20, 6, { paymentVerified: true }),
            waiting(21, 6, { turns: [{ role: 'assistant', text: 'ענינו' }, { role: 'user', text: 'עוד שאלה' }] }),
            waiting(22, 1),
            waiting(23, 6, { phone: '972520000000' }),
        ]
        const deps = fakeDeps({ leads })
        const result = await run(deps)

        expect(result).toMatchObject({ reviewed: REVIEW_LIMITS.reviewsPerRun, failed: 0, stoppedBy: null, eligible: 8 })
        expect(result.skipped).toBe(4)
        // 4 + i hours ago: the highest i has waited longest.
        const order = deps.review.mock.calls.map(([lead]) => lead.phone)
        expect(order).toEqual(due.slice().reverse().slice(0, 6).map(lead => lead.phone))
        expect(deps.saved.map(item => item.phone)).toEqual(order)
    })

    it('saves each review with the inbound time it was based on', async () => {
        const lead = waiting(1, 7)
        const deps = fakeDeps({ leads: [lead] })
        await run(deps)
        expect(deps.saveReview).toHaveBeenCalledWith(lead.phone, expect.objectContaining({ decision: 'send' }), lead.lastInboundAt, { nowMs: now, runId: expect.any(String) })
        expect(deps.saved[0].stored).toMatchObject({ basedOnInboundMs: lead.lastInboundAt, plannedAtMs: now, createdAtMs: now, stale: false })
    })

    it('is a run that did nothing, and says so, when nobody is due', async () => {
        const deps = fakeDeps({ leads: [waiting(1, 1), waiting(2, 2, { paymentVerified: true })] })
        expect(await run(deps)).toMatchObject({ status: 'ran', reviewed: 0, skipped: 2, failed: 0, stoppedBy: null })
        expect(deps.review).not.toHaveBeenCalled()
        expect(deps.stamps).toEqual([expect.objectContaining({ status: 'ran', reviewed: 0, skipped: 2, mode: 'shadow' })])
    })
})

describe('a plan that is still live', () => {
    const live = (status, over = {}) => waiting(1, 30, {
        review: { status, whenMs: now - H, createdAtMs: now - 20 * H, plannedAtMs: now - 20 * H, basedOnInboundMs: now - 30 * H, message: 'טיוטה',
            ...(status === 'approved' ? { approvedAtMs: now - H } : {}), ...over },
    })

    it.each(['planned', 'approved', 'needs_approval'])('is not reviewed again when %s, even once its date has come', async status => {
        const deps = fakeDeps({ leads: [live(status)] })
        expect(await run(deps)).toMatchObject({ reviewed: 0, eligible: 0 })
        expect(deps.review).not.toHaveBeenCalled()
        expect(deps.byPhone.get(waiting(1).phone).review.message).toBe('טיוטה')
    })

    it.each(['none', 'sent', 'cancelled'])('is reviewed again when %s and its date has come', async status => {
        const deps = fakeDeps({ leads: [live(status)] })
        expect(await run(deps)).toMatchObject({ reviewed: 1 })
    })

    // Held since it was written: no date, and nothing new from the lead.
    const held = (status, ageMs, over) => live(status, { whenMs: null, plannedAtMs: now - ageMs, createdAtMs: now - ageMs, ...over })
    const DAYS_3 = 3 * DAY

    it('is reviewed and written over once it has waited more than three days', async () => {
        const lead = { ...held('planned', DAYS_3 + 1, { basedOnInboundMs: now - 100 * H }), lastInboundAt: now - 100 * H }
        const deps = fakeDeps({ leads: [lead] })
        expect(await run(deps)).toMatchObject({ reviewed: 1 })
        expect(deps.byPhone.get(lead.phone).review).toMatchObject({ status: 'planned', plannedAtMs: now, message: sendReview().message })

        const db = fakeDb({ [`sales_leads/${lead.phone}`]: lead })
        expect(await createReviewStore(db).saveReview(lead.phone, sendReview(), lead.lastInboundAt, { nowMs: now, runId: 'r' })).toMatchObject({ saved: true })
    })

    it.each([
        ['planned, exactly three days', 'planned', DAYS_3, {}],
        ['approved, exactly three days ago', 'approved', 20 * DAY, { approvedAtMs: now - DAYS_3 }],
        ['waiting for the owner, exactly seven days', 'needs_approval', 7 * DAY, {}],
        ['planned for a date still ahead', 'planned', 5 * DAY, { whenMs: now + DAY }],
        ['planned for a date that has just come', 'planned', 5 * DAY, { whenMs: now - H }],
    ])('is left alone when %s', async (_name, status, age, over) => {
        const lead = { ...held(status, age, { basedOnInboundMs: now - 25 * DAY, ...over }), lastInboundAt: now - 25 * DAY }
        const deps = fakeDeps({ leads: [lead] })
        expect(await run(deps)).toMatchObject({ reviewed: 0, eligible: 0 })
    })

    it.each([
        ['approved more than three days ago', 'approved', 4 * DAY, { approvedAtMs: now - DAYS_3 - 1 }],
        ['waiting for the owner for more than seven days', 'needs_approval', 7 * DAY + 1, {}],
    ])('is reviewed again once it was %s', async (_name, status, age, over) => {
        const lead = { ...held(status, age, { basedOnInboundMs: now - 25 * DAY, ...over }), lastInboundAt: now - 25 * DAY }
        const deps = fakeDeps({ leads: [lead] })
        expect(await run(deps)).toMatchObject({ reviewed: 1 })
        expect(deps.byPhone.get(lead.phone).review).toMatchObject({ status: 'planned', plannedAtMs: now, approvedAtMs: null })
    })

    it('is no longer live once the lead wrote after it', async () => {
        const deps = fakeDeps({ leads: [live('planned', { basedOnInboundMs: now - 50 * H })] })
        expect(await run(deps)).toMatchObject({ reviewed: 1 })
    })

    it('is not overwritten when it appeared while the model was thinking', async () => {
        const lead = live('approved')
        const db = fakeDb({ [`sales_leads/${lead.phone}`]: lead })
        const outcome = await createReviewStore(db).saveReview(lead.phone, sendReview(), lead.lastInboundAt, { nowMs: now, runId: 'r' })
        expect(outcome).toEqual({ saved: false })
        expect(db.calls.updates).toEqual([])
    })
})

describe('a lead who got a message', () => {
    const sentReview = { status: 'sent', sentAtMs: now - 2 * DAY, whenMs: now, createdAtMs: now - 3 * DAY, basedOnInboundMs: now - 80 * H }

    it('is reviewed again when the two days are over and it stayed silent', async () => {
        const deps = fakeDeps({ leads: [waiting(1, 80, { review: sentReview })] })
        expect(await run(deps)).toMatchObject({ reviewed: 1 })
        expect(deps.saved[0].stored.status).toBe('planned')
    })

    it('is not before that', async () => {
        const deps = fakeDeps({ leads: [waiting(1, 80, { review: { ...sentReview, whenMs: now + 1 } })] })
        expect(await run(deps)).toMatchObject({ reviewed: 0 })
    })

    it('is left to the ordinary rule when it answered: the date alone does not bring it back mid-conversation', async () => {
        const deps = fakeDeps({ leads: [waiting(1, 1, { review: sentReview })] })
        expect(await run(deps)).toMatchObject({ reviewed: 0 })
        const later = fakeDeps({ leads: [waiting(1, 4, { review: sentReview })] })
        expect(await run(later)).toMatchObject({ reviewed: 1 })
    })
})

describe('a lead who refused', () => {
    const refused = n => waiting(n, 5, { turns: [{ role: 'user', text: 'לא רלוונטי, תודה' }, { role: 'assistant', text: 'בסדר גמור' }] })

    it('is recorded by the run that meets it, once, and not reviewed', async () => {
        const recordOptOut = vi.fn()
        const deps = { ...fakeDeps({ leads: [refused(1), { ...refused(2), reviewOptedOutAtMs: now - DAY }, waiting(3)] }), recordOptOut }
        expect(await run(deps)).toMatchObject({ reviewed: 1 })
        expect(recordOptOut.mock.calls).toEqual([[refused(1).phone, now]])
    })

    it.each(['לא', 'no', 'די', 'לא תודה', 'no thanks'])('is not recorded for good by a soft answer (%s), and not reviewed while it is the last word', async text => {
        const recordOptOut = vi.fn()
        const lead = { ...refused(1), turns: [{ role: 'user', text }, { role: 'assistant', text: 'בסדר גמור' }] }
        expect(await run({ ...fakeDeps({ leads: [lead] }), recordOptOut })).toMatchObject({ reviewed: 0 })
        expect(recordOptOut).not.toHaveBeenCalled()
    })

    it('is not recorded with the mode off', async () => {
        const recordOptOut = vi.fn()
        await run({ ...fakeDeps({ leads: [refused(1)], settings: { mode: 'off' } }), recordOptOut })
        expect(recordOptOut).not.toHaveBeenCalled()
    })

    it('does not stop the run when it cannot be recorded', async () => {
        const deps = { ...fakeDeps({ leads: [refused(1), waiting(3)] }), recordOptOut: vi.fn().mockRejectedValue(new Error('down')) }
        expect(await run(deps)).toMatchObject({ status: 'ran', reviewed: 1 })
    })

    it('is written by the store on the lead itself, outside the review', async () => {
        const lead = refused(1)
        const db = fakeDb({ [`sales_leads/${lead.phone}`]: lead })
        await createReviewStore(db).recordOptOut(lead.phone, now)
        expect(db.calls.updates).toEqual([{ path: `sales_leads/${lead.phone}`, patch: { reviewOptedOutAtMs: now } }])
    })
})

describe('a lead whose review failed', () => {
    it('is marked, outside the review', async () => {
        const lead = waiting(1)
        const db = fakeDb({ [`sales_leads/${lead.phone}`]: lead })
        const deps = { ...fakeDeps({ leads: [lead], review: async () => { throw failure('timeout') } }), markReviewFailed: createReviewStore(db).markReviewFailed }
        expect(await run(deps)).toMatchObject({ failed: 1, stoppedBy: 'model' })
        expect(db.calls.updates).toEqual([{ path: `sales_leads/${lead.phone}`, patch: { reviewFailedAtMs: now } }])
    })

    it('is not marked when it is our account that is out of credit', async () => {
        const deps = { ...fakeDeps({ leads: [waiting(1)], review: async () => { throw failure('low_credit') } }), markReviewFailed: vi.fn() }
        await run(deps)
        expect(deps.markReviewFailed).not.toHaveBeenCalled()
    })

    it('stands behind the others for a few hours, and is still reviewed', async () => {
        const leads = [waiting(1, 20, { reviewFailedAtMs: now - H }), waiting(2, 5), waiting(3, 9)]
        const deps = fakeDeps({ leads })
        expect(await run(deps)).toMatchObject({ reviewed: 3 })
        expect(deps.review.mock.calls.map(([lead]) => lead.phone)).toEqual([3, 2, 1].map(n => waiting(n).phone))
    })

    it('has its place back later', async () => {
        const leads = [waiting(1, 20, { reviewFailedAtMs: now - 7 * H }), waiting(2, 5)]
        const deps = fakeDeps({ leads })
        await run(deps)
        expect(deps.review.mock.calls[0][0].phone).toBe(waiting(1).phone)
    })

    it('does not break the run when the mark cannot be written', async () => {
        const deps = { ...fakeDeps({ leads: [waiting(1)], review: async () => { throw failure('timeout') } }), markReviewFailed: vi.fn().mockRejectedValue(new Error('down')) }
        expect(await run(deps)).toMatchObject({ stoppedBy: 'model' })
    })
})

describe('what is saved', () => {
    it('clears what an earlier release left on the review', () => {
        const stored = buildStoredReview({ review: sendReview(), lead: waiting(1), basedOnInboundMs: now - 5 * H, nowMs: now, runId: 'r' })
        expect(stored).toMatchObject({ heldReason: '', sendError: null, sendRunId: null, sentAtMs: null, cancelledBy: null, cancelledAtMs: null })
    })

    it('plans only a send that has a message, and writes every key every time', async () => {
        const lead = waiting(1)
        const deps = fakeDeps({ leads: [lead] })
        await run(deps)
        const { stored } = deps.saved[0]
        expect(stored).toMatchObject({ status: 'planned', decision: 'send', message: 'היי, רציתי לבדוק אם יש עוד שאלות', whenMs: null, blockedMessage: '', stale: false, handoff: false })
        // Each key is present (a merge keeps an old value for any key left out) and none is undefined.
        for (const key of ['standing', 'matters', 'blocker', 'decision', 'whenMs', 'why', 'message', 'ownerQuestion', 'blockedMessage', 'status', 'stale', 'handoff', 'plannedAtMs', 'createdAtMs', 'runId', 'basedOnInboundMs']) {
            expect(stored[key]).not.toBeUndefined()
        }
        // The rules' own fields are not the review's to write.
        expect(stored).not.toHaveProperty('optedOut')
        expect(stored).not.toHaveProperty('leadDateMs')
    })

    it.each([
        ['wait', { decision: 'wait', message: '', whenMs: now + 2 * DAY }],
        ['owner', { decision: 'owner', message: '', ownerQuestion: 'להציע אקספרס?' }],
        ['close', { decision: 'close', message: '' }],
        ['a send with no message', { decision: 'send', message: '' }],
    ])('is not planned for %s', async (_name, over) => {
        const deps = fakeDeps({ leads: [waiting(1)], review: async () => sendReview(over) })
        await run(deps)
        expect(deps.saved[0].stored.status).toBe('none')
    })

    it('replaces an old date and an old quarantined draft when the new review has none', () => {
        const stored = buildStoredReview({
            review: { ...sendReview({ decision: 'wait', message: '', whenMs: null }) },
            lead: waiting(1, 5, { review: { whenMs: now - DAY, blockedMessage: 'ישן', stale: true } }),
            basedOnInboundMs: now - 5 * H, nowMs: now, runId: 'r',
        })
        expect(stored).toMatchObject({ whenMs: now + 3 * DAY, blockedMessage: '', stale: false })
    })

    it('rounds a date and holds it to 21 days ahead', () => {
        const base = { lead: waiting(1), basedOnInboundMs: now - 5 * H, nowMs: now, runId: 'r' }
        const near = buildStoredReview({ ...base, review: sendReview({ decision: 'wait', message: '', whenMs: now + 2 * DAY + 0.6 }) })
        expect(near.whenMs).toBe(now + 2 * DAY + 1)
        const rounded = buildStoredReview({ ...base, review: sendReview({ decision: 'wait', message: '', whenMs: now + 2 * DAY + 0.4 }) })
        expect(rounded.whenMs).toBe(now + 2 * DAY + 1)
        const far = buildStoredReview({ ...base, review: sendReview({ decision: 'wait', message: '', whenMs: now + 90 * DAY }) })
        expect(far.whenMs).toBe(now + 21 * DAY)
    })

    it('lifts a date sooner than the idle time to now plus the idle time', () => {
        const base = { lead: waiting(1), basedOnInboundMs: now - 5 * H, nowMs: now, runId: 'r' }
        for (const when of [now - DAY, now, now + H, now + 3 * H - 1]) {
            const stored = buildStoredReview({ ...base, review: sendReview({ decision: 'wait', message: '', whenMs: when }) })
            expect(stored.whenMs).toBe(now + REVIEW_LIMITS.reviewIdleMs)
        }
        const later = buildStoredReview({ ...base, review: sendReview({ decision: 'wait', message: '', whenMs: now + 3 * H + 1 }) })
        expect(later.whenMs).toBe(now + 3 * H + 1)
    })

    it('records whether a fallback provider wrote the review', () => {
        const base = { lead: waiting(1), basedOnInboundMs: now - 5 * H, nowMs: now, runId: 'r' }
        expect(buildStoredReview({ ...base, review: sendReview() }).fallback).toBe(false)
        expect(buildStoredReview({ ...base, review: sendReview({ fallback: true }) }).fallback).toBe(true)
    })

    it('saves a review as stale and does not plan it when the lead wrote while the model was working', async () => {
        const lead = waiting(1)
        const deps = fakeDeps({
            leads: [lead],
            review: async () => {
                deps.byPhone.get(lead.phone).lastInboundAt = now + 5 * 60 * 1000
                deps.byPhone.get(lead.phone).turns.push({ role: 'user', text: 'עוד דבר' })
                return sendReview({ whenMs: now + DAY })
            },
        })
        expect(await run(deps)).toMatchObject({ reviewed: 1, stale: 1 })
        const { stored } = deps.saved[0]
        expect(stored).toMatchObject({ stale: true, status: 'none', whenMs: null, basedOnInboundMs: lead.lastInboundAt })
        // The draft is kept out of `message`.
        expect(stored.message).toBe('')
        expect(stored.blockedMessage).toBe('היי, רציתי לבדוק אם יש עוד שאלות')
    })

    it('does not hide a stale-saved lead from the next review', () => {
        const lead = waiting(1)
        const stored = buildStoredReview({
            review: sendReview(), lead: { ...lead, lastInboundAt: now + 60_000 }, basedOnInboundMs: lead.lastInboundAt, nowMs: now, runId: 'r',
        })
        expect(stored.stale).toBe(true)
        // The lead wrote at now + 1 min; we answered; three hours later it is due again.
        const later = {
            ...lead, lastInboundAt: now + 60_000, review: stored,
            turns: [{ role: 'user', text: 'עוד דבר' }, { role: 'assistant', text: 'ענינו' }],
        }
        expect(reviewNeeded(later, { nowMs: now + 60_000 + 3 * H })).toBe(true)
    })

    it.each([
        ['a handoff stage', { stage: 'handoff' }],
        ['a human flag', { human: true }],
        ['an expired human pause', { human: true, humanSince: now - 10 * DAY }],
        ['a human since time', { humanSince: now - H }],
    ])('reviews %s but never plans it, and keeps the draft only in quarantine', async (_name, over) => {
        const deps = fakeDeps({ leads: [waiting(1, 5, over)], review: async () => sendReview({ whenMs: now + DAY }) })
        expect(await run(deps)).toMatchObject({ reviewed: 1 })
        expect(deps.saved[0].stored).toMatchObject({
            decision: 'owner', status: 'none', message: '', handoff: true, whenMs: null,
            blockedMessage: 'היי, רציתי לבדוק אם יש עוד שאלות',
        })
    })

    it('keeps the model\'s own quarantined draft when it has one', () => {
        const stored = buildStoredReview({
            review: { ...sendReview({ decision: 'owner', message: '' }), blockedMessage: 'הצעה שנחסמה' },
            lead: waiting(1, 5, { stage: 'handoff' }), basedOnInboundMs: now - 5 * H, nowMs: now, runId: 'r',
        })
        expect(stored.blockedMessage).toBe('הצעה שנחסמה')
    })
})

describe('a model that fails', () => {
    it('stops the run, writes nothing for that lead, and records the code', async () => {
        const leads = [waiting(1, 9), waiting(2, 8), waiting(3, 7)]
        let calls = 0
        const deps = fakeDeps({
            leads,
            review: async () => {
                calls++
                if (calls === 2) throw failure('rate_limit')
                return sendReview()
            },
        })
        const result = await run(deps)
        expect(result).toMatchObject({ status: 'stopped', reviewed: 1, failed: 1, stoppedBy: 'model', reason: 'rate_limit' })
        expect(deps.review).toHaveBeenCalledTimes(2)
        expect(deps.saved.map(item => item.phone)).toEqual([leads[0].phone])
        expect(deps.stamps[0]).toMatchObject({ stoppedBy: 'model', reason: 'rate_limit', failed: 1, reviewed: 1 })
    })

    it.each([
        ['the wrapper code', failure('low_credit')],
        ['the provider error under it', failure('provider_error', Object.assign(new Error('x'), { errorCode: 'low_credit' }))],
        ['the fallback code under it', failure('provider_error', Object.assign(new Error('x'), { fallbackError: 'low_credit' }))],
    ])('reads a dead account from %s', async (_name, error) => {
        const deps = fakeDeps({ leads: [waiting(1), waiting(2)], review: async () => { throw error } })
        const result = await run(deps)
        expect(result).toMatchObject({ stoppedBy: 'model', reason: 'low_credit', reviewed: 0, failed: 1 })
        expect(deps.saved).toEqual([])
        expect(deps.noteFailure).toHaveBeenCalledWith(error)
    })

    it('stops on any other error from the review too, and writes nothing', async () => {
        const deps = fakeDeps({ leads: [waiting(1), waiting(2)], review: async () => { throw new TypeError('boom') } })
        expect(await run(deps)).toMatchObject({ stoppedBy: 'error', failed: 1, reviewed: 0 })
        expect(deps.saved).toEqual([])
    })

    it('goes on to the next lead when only one save fails', async () => {
        const deps = fakeDeps({ leads: [waiting(1, 9), waiting(2, 8)] })
        deps.saveReview.mockRejectedValueOnce(new Error('write failed'))
        expect(await run(deps)).toMatchObject({ reviewed: 1, failed: 1, stoppedBy: null })
    })

    it('counts a review the model gave in unreadable form', async () => {
        const deps = fakeDeps({
            leads: [waiting(1, 9), waiting(2, 8)],
            review: vi.fn()
                .mockResolvedValueOnce({ ...sendReview({ decision: 'owner', message: '' }), why: 'unreadable' })
                .mockResolvedValueOnce(sendReview()),
        })
        const result = await run(deps)
        expect(result).toMatchObject({ reviewed: 2, unreadable: 1 })
        expect(deps.stamps[0]).toMatchObject({ unreadable: 1 })
    })

    it('counts a lead that vanished before the save as skipped, not reviewed', async () => {
        const deps = fakeDeps({ leads: [waiting(1)] })
        deps.saveReview.mockResolvedValueOnce({ saved: false })
        expect(await run(deps)).toMatchObject({ reviewed: 0, skipped: 1, failed: 0 })
    })
})

describe('the daily spend cap', () => {
    it('stops before the first call when the day is already at the cap', async () => {
        const deps = fakeDeps({ leads: [waiting(1)], settings: { dailyUsdCap: 2 }, spent: () => 2 })
        expect(await run(deps)).toMatchObject({ status: 'stopped', stoppedBy: 'cap', reviewed: 0 })
        expect(deps.review).not.toHaveBeenCalled()
    })

    it('checks the ledger before every call and stops once it is reached', async () => {
        const leads = [1, 2, 3, 4, 5].map(i => waiting(i, 10 - i))
        const deps = fakeDeps({ leads, settings: { dailyUsdCap: 2 }, spent: reviewed => reviewed * 0.8 })
        const result = await run(deps)
        // 0, 0.8 and 1.6 are under 2; after three reviews the ledger reads 2.4.
        expect(result).toMatchObject({ stoppedBy: 'cap', reviewed: 3 })
        expect(deps.spentToday).toHaveBeenCalledTimes(4)
    })

    it('is not stopped by a busy bot: only the reviews\' own spend counts', async () => {
        const db = fakeDb({ 'sales_usage/2026-12-01': { usd: 37, leadReviewUsd: 0.2 } })
        const deps = { ...fakeDeps({ leads: [waiting(1), waiting(2)] }), spentToday: nowMs => createReviewStore(db).spentToday(nowMs) }
        expect(await run(deps)).toMatchObject({ stoppedBy: null, reviewed: 2 })
    })

    it('stops when the reviews\' own spend is at the cap', async () => {
        const db = fakeDb({ 'sales_usage/2026-12-01': { usd: 3, leadReviewUsd: 2 } })
        const deps = { ...fakeDeps({ leads: [waiting(1)] }), spentToday: nowMs => createReviewStore(db).spentToday(nowMs) }
        expect(await run(deps)).toMatchObject({ stoppedBy: 'cap', reviewed: 0 })
        expect(deps.review).not.toHaveBeenCalled()
    })

    it('treats an explicit zero as no model calls at all', async () => {
        const deps = fakeDeps({ leads: [waiting(1)], settings: { dailyUsdCap: 0 } })
        expect(await run(deps)).toMatchObject({ stoppedBy: 'cap', reviewed: 0 })
        expect(deps.review).not.toHaveBeenCalled()
    })

    it('stops when the spend cannot be read, rather than reading it as nothing spent', async () => {
        const deps = fakeDeps({ leads: [waiting(1)] })
        deps.spentToday.mockRejectedValue(new Error('unavailable'))
        expect(await run(deps)).toMatchObject({ stoppedBy: 'cap', reason: 'spend_unreadable', reviewed: 0 })
        expect(deps.review).not.toHaveBeenCalled()
    })
})

describe('the time budget', () => {
    it('starts no new review once the run has used its budget', async () => {
        let t = 0
        const deps = fakeDeps({
            leads: [1, 2, 3, 4].map(i => waiting(i, 10 - i)),
            clock: () => t,
            review: async () => { t += RUN_START_BUDGET_MS / 2 + 1; return sendReview() },
        })
        expect(await run(deps)).toMatchObject({ stoppedBy: 'time', reviewed: 2 })
    })

    it('passes each call a deadline inside the run', async () => {
        const deps = fakeDeps({ leads: [waiting(1)], clock: () => 1000 })
        await run(deps)
        expect(deps.review.mock.calls[0][1]).toMatchObject({ nowMs: now, deadlineAtMs: 1000 + 55_000 })
    })
})

describe('the stamp', () => {
    it('is written on every run, with counts and codes only and no phone numbers', async () => {
        const deps = fakeDeps({ leads: [waiting(1), waiting(2, 1)] })
        await run(deps)
        expect(deps.stamps).toHaveLength(1)
        const stamp = deps.stamps[0]
        expect(stamp).toEqual({ atMs: now, mode: 'shadow', status: 'ran', reviewed: 1, skipped: 1, failed: 0, unreadable: 0, stoppedBy: null })
        expect(JSON.stringify(stamp)).not.toContain('97250111')
        expect(Object.values(stamp).includes(undefined)).toBe(false)
    })

    it('is written, and the error rethrown, when the run itself breaks', async () => {
        const deps = fakeDeps({ leads: [waiting(1)] })
        deps.listActive.mockRejectedValue(new Error('read failed'))
        await expect(run(deps)).rejects.toThrow('read failed')
        expect(deps.stamps[0]).toMatchObject({ status: 'failed', stoppedBy: 'error', mode: 'shadow' })
    })

    it('is written when the settings cannot be read', async () => {
        const deps = fakeDeps()
        deps.readSettings.mockRejectedValue(new Error('read failed'))
        await expect(run(deps)).rejects.toThrow('read failed')
        expect(deps.stamps[0]).toMatchObject({ status: 'failed', mode: 'off' })
    })

    it('does not fail the run when the stamp cannot be written', async () => {
        const deps = fakeDeps({ leads: [waiting(1)] })
        deps.stamp.mockRejectedValue(new Error('write failed'))
        await expect(run(deps)).resolves.toMatchObject({ reviewed: 1 })
    })

    it('is part of what the result says, with no phone number in it', async () => {
        const deps = fakeDeps({ leads: [waiting(1)] })
        expect(JSON.stringify(await run(deps))).not.toContain('97250111')
    })
})

// ── The Firestore store, against a hand-rolled fake database ────────

function fakeDb(docs = {}) {
    const store = new Map(Object.entries(docs))
    const calls = { updates: [], sets: [], queries: [], orders: [] }
    const snap = (path, id) => ({ id, exists: store.has(path), data: () => (store.has(path) ? store.get(path) : undefined) })
    const docRef = (collection, id) => {
        const path = `${collection}/${id}`
        return {
            path,
            get: async () => snap(path, id),
            set: async value => { calls.sets.push({ path, value }); store.set(path, value) },
            update: async patch => { calls.updates.push({ path, patch }) },
        }
    }
    const db = {
        calls, store,
        collection: name => ({
            doc: id => docRef(name, id),
            where: (field, op, value) => ({
                orderBy: (orderField, direction) => ({ limit: limit => ({ get: async () => {
                    calls.orders.push({ name, field, orderField, direction, limit })
                    return query(name, field, op, value)
                } }) }),
            }),
        }),
        runTransaction: async fn => fn({
            get: ref => ref.get(),
            update: (ref, patch) => calls.updates.push({ path: ref.path, patch }),
        }),
    }
    function query(name, field, op, value) {
        calls.queries.push({ name, field, op, value })
        return {
            docs: [...store.entries()]
                .filter(([path]) => path.startsWith(`${name}/`))
                .filter(([, data]) => {
                    const v = data[field]
                    if (v == null) return false
                    const left = v instanceof Date ? v.getTime() : v
                    const right = value instanceof Date ? value.getTime() : value
                    return left >= right
                })
                .map(([path]) => snap(path, path.split('/')[1])),
        }
    }
    return db
}

// What the release step reads, closed unless the owner opened it.
const CLOSED = { templateTested: false, allowFallback: false }

describe('createReviewStore', () => {
    it.each([
        ['no document', undefined, { mode: 'off', sinceMs: null, dailyUsdCap: DEFAULT_DAILY_USD_CAP, ...CLOSED }],
        ['an unknown mode', { mode: 'loud' }, { mode: 'off', sinceMs: null, dailyUsdCap: 2, ...CLOSED }],
        ['shadow with a cap', { mode: 'shadow', dailyUsdCap: 5, sinceMs: 1800000000000 }, { mode: 'shadow', sinceMs: 1800000000000, dailyUsdCap: 5, ...CLOSED }],
        ['an explicit zero cap', { mode: 'shadow', dailyUsdCap: 0 }, { mode: 'shadow', sinceMs: null, dailyUsdCap: 0, ...CLOSED }],
        ['an unreadable cap', { mode: 'shadow', dailyUsdCap: 'lots' }, { mode: 'shadow', sinceMs: null, dailyUsdCap: 2, ...CLOSED }],
        ['the release flags', { mode: 'send', templateTested: true, allowFallback: true }, { mode: 'send', sinceMs: null, dailyUsdCap: 2, templateTested: true, allowFallback: true }],
        ['a start date in seconds', { mode: 'send', sinceMs: 1800000000 }, { mode: 'send', sinceMs: null, dailyUsdCap: 2, ...CLOSED }],
        ['flags that are not exactly true', { mode: 'send', templateTested: 'false', allowFallback: 'true' }, { mode: 'send', sinceMs: null, dailyUsdCap: 2, ...CLOSED }],
        ['a negative cap', { mode: 'send', dailyUsdCap: -1 }, { mode: 'send', sinceMs: null, dailyUsdCap: 2, ...CLOSED }],
    ])('reads the settings from %s', async (_name, doc, expected) => {
        const db = fakeDb(doc ? { 'admin_settings/leadReview': doc } : {})
        expect(await createReviewStore(db).readSettings()).toEqual(expected)
        // Reading never writes: the owner flips the switch.
        expect(db.calls.sets).toEqual([])
        expect(db.calls.updates).toEqual([])
    })

    it('lists leads active in the last 30 days or with an event ahead, once each', async () => {
        const db = fakeDb({
            'sales_leads/a': { lastInboundAt: new Date(now - 2 * DAY), eventDate: '2027-02-01', turns: [{ role: 'user', text: 'x' }] },
            'sales_leads/b': { lastInboundAt: new Date(now - 40 * DAY), eventDate: '2027-03-01' },
            'sales_leads/c': { lastInboundAt: new Date(now - 40 * DAY), eventDate: '2020-01-01' },
            'sales_leads/d': { lastInboundAt: new Date(now - DAY) },
        })
        const listed = await createReviewStore(db).listActive(now)
        expect(listed.map(lead => lead.phone).sort()).toEqual(['a', 'b', 'd'])
        // Whole documents come back: the rules read the turns.
        expect(listed.find(lead => lead.phone === 'a').turns).toHaveLength(1)
        expect(db.calls.queries.map(q => q.field).sort()).toEqual(['eventDate', 'lastInboundAt'])
        // Ordered on the field they range over (no composite index), newest writers first.
        expect(db.calls.orders).toEqual(expect.arrayContaining([
            expect.objectContaining({ field: 'lastInboundAt', orderField: 'lastInboundAt', direction: 'desc', limit: 500 }),
            expect.objectContaining({ field: 'eventDate', orderField: 'eventDate', direction: 'asc', limit: 500 }),
        ]))
    })

    it('writes the review with dotted paths, so no other lead field is touched', async () => {
        const lead = waiting(1)
        const db = fakeDb({ [`sales_leads/${lead.phone}`]: lead })
        const outcome = await createReviewStore(db).saveReview(lead.phone, sendReview(), lead.lastInboundAt, { nowMs: now, runId: 'r1' })
        expect(outcome).toEqual({ saved: true, status: 'planned', stale: false })
        expect(db.calls.updates).toHaveLength(1)
        const { patch } = db.calls.updates[0]
        expect(Object.keys(patch).every(key => key.startsWith('review.'))).toBe(true)
        expect(patch['review.status']).toBe('planned')
        expect(patch['review.whenMs']).toBeNull()
        expect(Object.values(patch).includes(undefined)).toBe(false)
        expect(db.calls.sets).toEqual([])
    })

    it('marks the review stale from the lead as it is inside the transaction', async () => {
        const lead = waiting(1)
        const db = fakeDb({ [`sales_leads/${lead.phone}`]: { ...lead, lastInboundAt: lead.lastInboundAt + 60_000 } })
        const outcome = await createReviewStore(db).saveReview(lead.phone, sendReview(), lead.lastInboundAt, { nowMs: now, runId: 'r1' })
        expect(outcome).toEqual({ saved: true, status: 'none', stale: true })
    })

    it('writes nothing for a lead that is gone', async () => {
        const db = fakeDb({})
        expect(await createReviewStore(db).saveReview('972501110099', sendReview(), null, { nowMs: now, runId: 'r' })).toEqual({ saved: false })
        expect(db.calls.updates).toEqual([])
    })

    it('reads the reviews\' share of today from the ledger the spend recorder writes, on the Israel day', async () => {
        const db = fakeDb({
            'sales_usage/2026-12-01': { usd: 40, leadReviewUsd: 1.25, calls: 3 },
            'sales_usage/2026-11-30': { usd: 9, leadReviewUsd: 9 },
            'sales_usage/2026-12-02': { usd: 5 },
        })
        const store = createReviewStore(db)
        // The bot's own replies (usd 40) are not the reviews' spend.
        expect(await store.spentToday(now)).toBe(1.25)
        // 23:30 UTC on the 30th is already the 1st in Israel.
        expect(await store.spentToday(Date.parse('2026-11-30T23:30:00Z'))).toBe(1.25)
        expect(await store.spentToday(Date.parse('2026-12-02T10:00:00Z'))).toBe(0)
        expect(await createReviewStore(fakeDb({})).spentToday(now)).toBe(0)
    })

    it('writes the stamp whole, to its own document', async () => {
        const db = fakeDb({})
        await createReviewStore(db).stamp({ atMs: now, status: 'ran' })
        expect(db.calls.sets).toEqual([{ path: 'sales_runtime/lead_review', value: { atMs: now, status: 'ran' } }])
    })
})

// ── The owner's answers reach the reviewer ──────────────────────────

describe('the owner\'s guidance', () => {
    const ANSWERS = ['אקספרס מתאים עד שבועיים לפני האירוע', 'לא לכתוב לליד שביקש זמן']

    it('is read once per run and handed to the review of every lead', async () => {
        const deps = fakeDeps({ leads: [waiting(1), waiting(2)], guidance: ANSWERS })
        await run(deps)
        expect(deps.readGuidance).toHaveBeenCalledTimes(1)
        expect(deps.review).toHaveBeenCalledTimes(2)
        for (const [, options] of deps.review.mock.calls) expect(options.guidance).toEqual(ANSWERS)
    })

    it('is not read when the mode is off', async () => {
        const deps = fakeDeps({ leads: [waiting(1)], settings: { mode: 'off' }, guidance: ANSWERS })
        await run(deps)
        expect(deps.readGuidance).not.toHaveBeenCalled()
    })

    it('is empty for a run whose deps have no reader', async () => {
        const deps = fakeDeps({ leads: [waiting(1)] })
        delete deps.readGuidance
        await run(deps)
        expect(deps.review.mock.calls[0][1].guidance).toEqual([])
    })

    it('stops the run when it cannot be read: no lead is reviewed without the owner\'s rules', async () => {
        const deps = fakeDeps({ leads: [waiting(1)], guidance: ANSWERS })
        deps.readGuidance.mockRejectedValue(new Error('read failed'))
        const result = await run(deps)
        expect(result).toMatchObject({ status: 'stopped', stoppedBy: 'error', reason: 'guidance_unreadable', reviewed: 0 })
        expect(deps.review).not.toHaveBeenCalled()
        expect(deps.stamps[0]).toMatchObject({ stoppedBy: 'error', reason: 'guidance_unreadable' })
    })

    it('reaches the model\'s prompt through the production review', async () => {
        mocks.callClaude.mockReset().mockResolvedValue({ text: JSON.stringify({ standing: 'a', matters: 'b', blocker: 'c', decision: 'wait', whenMs: null, why: 'd', message: '', ownerQuestion: '' }), usage: { input_tokens: 1000, output_tokens: 200 }, model: 'claude-sonnet-4-5', provider: 'anthropic' })
        mocks.recordSpend.mockReset().mockResolvedValue(undefined)
        const lead = waiting(1)
        const base = fakeDeps({ leads: [lead], guidance: ANSWERS })
        const deps = { ...productionDeps(), readBookPhones: async () => new Set(), readSettings: base.readSettings, listActive: base.listActive, saveReview: base.saveReview, readGuidance: base.readGuidance, spentToday: base.spentToday, stamp: base.stamp, ownerPhone: '972520000000' }
        await run(deps)
        const prompt = mocks.callClaude.mock.calls[0][0].messages[0].content
        for (const answer of ANSWERS) expect(prompt).toContain(answer)
        // Newest first: the prompt cuts its guidance block from the end.
        expect(prompt.indexOf(ANSWERS[0])).toBeLessThan(prompt.indexOf(ANSWERS[1]))
    })

    it('is read from the guidance document by the store, newest first, and is empty when there is none', async () => {
        const items = [{ atMs: now - 3 * H, text: 'ישנה' }, { atMs: now - H, text: 'חדשה' }, { atMs: now - 2 * H, text: 'באמצע' }, { atMs: 'x', text: 'שבורה' }, { atMs: 1 }]
        expect(await createReviewStore(fakeDb({ 'admin_settings/leadReviewGuidance': { items } })).readGuidance()).toEqual(['חדשה', 'באמצע', 'ישנה'])
        expect(await createReviewStore(fakeDb()).readGuidance()).toEqual([])
        expect(await createReviewStore(fakeDb({ 'admin_settings/leadReviewGuidance': { items: 'oops' } })).readGuidance()).toEqual([])
    })
})

// ── The production wiring, with the model and the ledger replaced ───

describe('the production review call', () => {
    const body = JSON.stringify({ standing: 'a', matters: 'b', blocker: 'c', decision: 'wait', whenMs: null, why: 'd', message: '', ownerQuestion: '' })
    const answer = (over = {}) => ({ text: body, usage: { input_tokens: 1000, output_tokens: 200 }, model: 'claude-sonnet-4-5', provider: 'anthropic', ...over })
    const wired = lead => {
        const deps = fakeDeps({ leads: [lead] })
        // Only the model call and the booking are real wiring here; the store is the fake.
        return { ...productionDeps(), readBookPhones: async () => new Set(), readSettings: deps.readSettings, listActive: deps.listActive, saveReview: deps.saveReview, readGuidance: deps.readGuidance, spentToday: deps.spentToday, stamp: deps.stamp, ownerPhone: '972520000000', saved: deps.saved }
    }

    beforeEach(() => {
        mocks.callClaude.mockReset()
        mocks.recordSpend.mockReset().mockResolvedValue(undefined)
        mocks.noteClaudeOutcome.mockReset()
    })

    it('books the cost with the lead-review tag and notes the answer for the health alert', async () => {
        mocks.callClaude.mockResolvedValue(answer())
        const deps = wired(waiting(1))
        await run(deps)
        expect(mocks.recordSpend).toHaveBeenCalledTimes(1)
        expect(mocks.recordSpend).toHaveBeenCalledWith(expect.objectContaining({ purpose: 'leadReview', provider: 'anthropic' }))
        expect(mocks.noteClaudeOutcome).toHaveBeenCalledWith(expect.objectContaining({ provider: 'anthropic' }))
        expect(deps.saved[0].stored.fallback).toBe(false)
    })

    it('marks a review written by a fallback provider, and notes why Claude was skipped', async () => {
        const fallbackAnswer = answer({ provider: 'openai', fallbackFrom: 'anthropic', fallbackError: 'low_credit' })
        mocks.callClaude.mockResolvedValue(fallbackAnswer)
        const deps = wired(waiting(1))
        await run(deps)
        expect(deps.saved[0].stored.fallback).toBe(true)
        expect(mocks.noteClaudeOutcome).toHaveBeenCalledWith(fallbackAnswer)
    })

    it('gives the call a deadline inside the run', async () => {
        mocks.callClaude.mockResolvedValue(answer())
        await run(wired(waiting(1)))
        const { deadlineAtMs } = mocks.callClaude.mock.calls[0][0]
        expect(deadlineAtMs).toBeLessThanOrEqual(Date.now() + 55_000)
    })
})

describe('a lead who owns a book by phone only', () => {
    const owned = phone => async () => new Set([phone])

    it('gets no review, so no plan can exist for it', async () => {
        const linked = waiting(1)
        const deps = fakeDeps({ leads: [linked, waiting(2)], settings: { mode: 'send' } })
        deps.readBookPhones = owned(linked.phone)
        expect(await run(deps)).toMatchObject({ reviewed: 1 })
        expect(deps.review).toHaveBeenCalledTimes(1)
        expect(deps.saved.map(item => item.phone)).toEqual([waiting(2).phone])
    })

    it('stops the run and spends nothing when the books cannot be read', async () => {
        const deps = fakeDeps({ leads: [waiting(1)], settings: { mode: 'shadow' } })
        deps.readBookPhones = async () => { throw new Error('unavailable') }
        const result = await run(deps)
        expect(result).toMatchObject({ reviewed: 0, stoppedBy: 'error' })
        expect(deps.review).not.toHaveBeenCalled()
        expect(deps.spentToday).not.toHaveBeenCalled()
    })

    it('reads the books once, as owner phones, in the way the customers screen joins them', async () => {
        const snapshot = { docs: [{ data: () => ({ ownerPhone: '0501110001', amountPaid: 690 }) }, { data: () => ({ ownerPhone: '0501110002', createdVia: 'self_serve' }) }, { data: () => ({ ownerPhone: '' }) }, { data: () => ({}) }] }
        const select = vi.fn(() => ({ get: async () => snapshot }))
        const phones = await readBookPhones({ collection: name => (name === 'weddings' ? { select } : { get: async () => ({ docs: [] }) }) })
        expect(select).toHaveBeenCalledTimes(1)
        expect([...phones]).toEqual(['972501110001'])
        expect([...phones.open]).toEqual(['972501110002'])
    })

    it('asks the books for every field the rule reads, so a paid book cannot look open', async () => {
        const read = new Set()
        const book = new Proxy({}, { get: (_target, key) => { read.add(key); return key === 'createdVia' ? 'self_serve' : undefined } })
        expect(isOpenBook(book, '2026-12-01')).toBe(true)
        const select = vi.fn(() => ({ get: async () => ({ docs: [] }) }))
        await readBookPhones({ collection: () => ({ select, get: async () => ({ docs: [] }) }) })
        expect(select.mock.calls[0]).toEqual(expect.arrayContaining([...read, 'ownerPhone']))
    })

    it('reads the event day against the time of the run', async () => {
        const books = { select: () => ({ get: async () => ({ docs: [{ data: () => ({ ownerPhone: '0501110001', createdVia: 'self_serve', weddingDate: '2026-12-01' }) }] }) }), get: async () => ({ docs: [] }) }
        const db = { collection: () => books }
        expect((await readBookPhones(db, { nowMs: now })).open.size).toBe(1)
        expect((await readBookPhones(db, { nowMs: now + DAY })).has('972501110001')).toBe(true)
    })
})

describe('a date the model puts too far ahead', () => {
    const base = { lead: waiting(1), basedOnInboundMs: now - 5 * H, nowMs: now, runId: 'r' }

    it('is never pulled in and sent: the review becomes a wait, with the draft in quarantine', () => {
        const stored = buildStoredReview({ ...base, review: sendReview({ whenMs: now + 60 * DAY }) })
        expect(stored).toMatchObject({ decision: 'wait', status: 'none', message: '', blockedMessage: sendReview().message, whenMs: now + 21 * DAY })
        expect(buildStoredReview({ ...base, review: sendReview({ whenMs: now + 21 * DAY + 1 }) }).status).toBe('none')
    })

    it('is planned as it is up to the 21 days', () => {
        expect(buildStoredReview({ ...base, review: sendReview({ whenMs: now + 21 * DAY }) })).toMatchObject({ decision: 'send', status: 'planned', whenMs: now + 21 * DAY })
    })
})

describe('a wait with no date', () => {
    it('is looked at again in three days, so the lead does not drop out', async () => {
        const deps = fakeDeps({ leads: [waiting(1)], review: async () => sendReview({ decision: 'wait', message: '', whenMs: null }) })
        await run(deps)
        const lead = deps.byPhone.get(waiting(1).phone)
        expect(lead.review.whenMs).toBe(now + 3 * DAY)
        expect(reviewNeeded(lead, { nowMs: now + 3 * DAY - 1 })).toBe(false)
        expect(reviewNeeded(lead, { nowMs: now + 3 * DAY })).toBe(true)
    })

    it.each(['owner', 'close'])('leaves %s without one', decision => {
        const stored = buildStoredReview({ review: sendReview({ decision, message: '' }), lead: waiting(1), basedOnInboundMs: now - 5 * H, nowMs: now, runId: 'r' })
        expect(stored.whenMs).toBeNull()
    })
})

describe('the order of the queue', () => {
    it('takes the leads who can still be answered for free first, the oldest of them first, then the rest', async () => {
        const hours = [30, 5, 23, 200, 24, 10]
        const deps = fakeDeps({ leads: hours.map((h, i) => waiting(i + 1, h)) })
        await run(deps)
        expect(deps.review.mock.calls.map(([lead]) => (now - lead.lastInboundAt) / H)).toEqual([23, 10, 5, 200, 30, 24])
    })
})

describe('who the run does not touch', () => {
    it('is a held lead, and one who waits for a sample of ours', async () => {
        const deps = fakeDeps({ leads: [waiting(1, 5, { reviewHold: { sinceMs: now - H } }), waiting(2, 5, { designSample: { status: 'received' } }), waiting(3)] })
        expect(await run(deps)).toMatchObject({ reviewed: 1 })
        expect(deps.saved.map(item => item.phone)).toEqual([waiting(3).phone])
    })

    it.each([['no reader at all', undefined], ['a reader that answers nothing', async () => undefined]])('is anybody, with %s for the book owners', async (_name, readBookPhones) => {
        const deps = { ...fakeDeps({ leads: [waiting(1)] }), readBookPhones }
        expect(await run(deps)).toMatchObject({ reviewed: 0, stoppedBy: 'error', reason: 'books_unreadable' })
        expect(deps.review).not.toHaveBeenCalled()
    })
})

describe('a lead who opened a book and did not pay', () => {
    const TODAY = '2026-12-01'
    const book = (n, over = {}) => ({ ownerPhone: waiting(n).phone, createdVia: 'self_serve', weddingDate: '2027-03-01', ...over })
    const booksOf = (...books) => async () => splitBookPhones(books, TODAY)

    it('is reviewed, and the reviewer is told; one with a paid book is not', async () => {
        const deps = fakeDeps({ leads: [waiting(1), waiting(2), waiting(3)] })
        deps.readBookPhones = booksOf(book(1), book(2, { amountPaid: 690 }))
        expect(await run(deps)).toMatchObject({ reviewed: 2 })
        const told = Object.fromEntries(deps.review.mock.calls.map(([lead, options]) => [lead.phone, options.openBook]))
        expect(told).toEqual({ [waiting(1).phone]: true, [waiting(3).phone]: false })
    })

    it('is not reviewed when a second book of the same phone was paid', async () => {
        const deps = fakeDeps({ leads: [waiting(1)] })
        deps.readBookPhones = booksOf(book(1), book(1, { paymentStage: 'paid' }))
        expect(await run(deps)).toMatchObject({ reviewed: 0 })
        expect(deps.review).not.toHaveBeenCalled()
    })

    it('reaches the model as one line of facts, with no phone number', async () => {
        const deps = fakeDeps({ leads: [waiting(1), waiting(2)] })
        mocks.recordSpend.mockReset().mockResolvedValue(undefined)
        mocks.callClaude.mockReset().mockResolvedValue({
            text: JSON.stringify(sendReview({ decision: 'wait', message: '' })), usage: { input_tokens: 1, output_tokens: 1 }, model: 'claude-sonnet-4-5', provider: 'anthropic',
        })
        await run({ ...deps, readBookPhones: booksOf(book(1)), review: productionDeps().review })
        const inputs = mocks.callClaude.mock.calls.map(([input]) => JSON.stringify([input.system, input.messages]))
        expect(inputs).toHaveLength(2)
        expect(inputs.filter(input => input.includes('הליד כבר פתח ספר ברכות'))).toHaveLength(1)
        for (const input of inputs) expect(input).not.toMatch(/97250111|0501110/)
    })
})
