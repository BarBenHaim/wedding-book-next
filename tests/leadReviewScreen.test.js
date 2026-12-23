// The lead review on the customers screen: what a lead row says about its review, the next step it
// turns into, and what the person window offers. Rules and view model only; invented data only.
import fs from 'node:fs'
import path from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { buildPeople } from '@/lib/people'
import { RELEASE_SLOTS_UTC, nextReleaseSlotMs } from '@/lib/salesAgent/leadReviewCore'
import { BY_HAND_WARNING, LABELS, NOTES, QUESTIONS, REVIEW_REFUSALS, israelDay, israelTime, panelModel, whyText } from '@/lib/salesAgent/leadReviewText'

// The person window reaches the signed-in client, which has no key here.
vi.mock('@/lib/firebaseClient', () => ({ auth: {}, db: {}, storage: {} }))
// Next compiles JSX by itself; vitest here expects React in scope.
vi.stubGlobal('React', React)
const { default: ReviewPanel, askProposal, storeGuidance } = await import('@/app/admin/customers/ReviewPanel.jsx')
const { reviewCaption } = await import('@/app/admin/customers/personParts.jsx')
const { default: PersonWindow } = await import('@/app/admin/customers/PersonWindow.jsx')

const H = 3_600_000
const DAY = 24 * H
// Tuesday 22.12.2026, 08:00 in Israel (06:00 UTC). The release runs are 07:30 and 15:30 UTC.
const NOW = Date.parse('2026-12-22T06:00:00Z')
const TODAY = '2026-12-22'
const LAST = NOW - 2 * DAY
const SEND = { mode: 'send', templateTested: true, allowFallback: false, sinceMs: NOW - 10 * DAY }

const review = (extra = {}) => ({
    standing: 'שאל על המחיר ונעלם', matters: 'התאריך של האירוע', blocker: 'לא ידוע', decision: 'send', whenMs: null,
    why: 'עבר יום בלי תגובה', message: 'שלום, רציתי לדעת אם יש שאלות', ownerQuestion: '', blockedMessage: '', status: 'planned',
    stale: false, handoff: false, fallback: false, plannedAtMs: NOW - 4 * H, createdAtMs: NOW - 4 * H, basedOnInboundMs: LAST,
    ...(extra.status === 'approved' ? { approvedAtMs: NOW - H } : {}), ...extra,
})
const lead = (extra = {}) => ({
    phone: '972521111111', stage: 'engaged', profileName: 'מיכל', lastInboundAt: LAST, createdAt: NOW - 20 * DAY,
    turns: [{ role: 'user', text: 'שלום, כמה זה עולה?' }, { role: 'assistant', text: 'היי, ההצעה אצלנו' }], ...extra,
})
const build = (input = {}) => buildPeople({ today: TODAY, nowMs: NOW, books: [], leads: [], reviewSettings: SEND, ...input })
const only = (input = {}) => {
    const { rows } = build(input)
    expect(rows).toHaveLength(1)
    return rows[0]
}
const withReview = (extra, leadExtra = {}, input = {}) => only({ leads: [lead({ review: review(extra), ...leadExtra })], ...input })

describe('the four states on a lead row', () => {
    it('says when a plan goes out today, on the slot the release really runs', () => {
        // Written at 07:00 (Israel): the 09:30 run is too soon for the owner to stop it, so 17:30.
        const late = withReview({ plannedAtMs: NOW - H })
        expect(late.review).toMatchObject({ state: 'today', label: 'תצא היום ב-17:30' })
        // Written the evening before: 09:30 has had its three hours.
        const early = withReview({ plannedAtMs: NOW - 4 * H })
        expect(early.review).toMatchObject({ state: 'today', label: 'תצא היום ב-09:30' })
    })

    it('reads the slot on the Israel clock, so summer time moves the label with it', () => {
        const summer = Date.parse('2026-07-14T06:00:00Z')
        const row = only({
            nowMs: summer, today: '2026-07-14', reviewSettings: { mode: 'send', templateTested: true, sinceMs: summer - 10 * DAY },
            leads: [lead({ lastInboundAt: summer - 2 * DAY, createdAt: summer - 20 * DAY, review: review({ plannedAtMs: summer - H, basedOnInboundMs: summer - 2 * DAY }) })],
        })
        expect(row.review).toMatchObject({ state: 'today', label: 'תצא היום ב-18:30' })
    })

    it('says "waiting for you" for everything that is his to decide', () => {
        for (const extra of [
            { decision: 'owner', status: 'none', message: '' },
            { status: 'needs_approval' },
            { decision: 'owner', status: 'none', handoff: true, message: '', blockedMessage: 'x' },
            { decision: 'owner', status: 'none', why: 'unreadable', message: '' },
            { decision: 'wait', status: 'none', message: '', ownerQuestion: 'האם אקספרס עוד מספיק לתאריך?' },
            { status: 'failed', sendError: 'UNCONFIRMED' },
            { heldReason: 'fallback', fallback: true },
        ]) {
            expect(withReview(extra).review, JSON.stringify(extra)).toMatchObject({ state: 'waiting', label: 'מחכה לך' })
        }
    })

    it('says "waiting until d.m" with the Israel date of the date it waits for', () => {
        // 22:30 UTC on the 27th is already the 28th in Israel.
        const row = withReview({ decision: 'wait', status: 'none', message: '', whenMs: Date.parse('2026-12-27T22:30:00Z') })
        expect(row.review).toMatchObject({ state: 'until', label: 'מחכה עד 28.12' })
        expect(row.due).toBe('2026-12-28')
    })

    it('puts a plan that cannot go today under the day of the run that can', () => {
        // Friday 12:00 in Israel: the 17:30 run is after the Friday cut-off and Shabbat follows; Sunday 09:30 it is.
        const friday = Date.parse('2026-12-25T10:00:00Z')
        const row = only({
            nowMs: friday, today: '2026-12-25', reviewSettings: { mode: 'send', templateTested: true, sinceMs: friday - 10 * DAY },
            leads: [lead({ lastInboundAt: friday - 2 * DAY, createdAt: friday - 20 * DAY, review: review({ plannedAtMs: friday - 8 * H, basedOnInboundMs: friday - 2 * DAY }) })],
        })
        expect(row.review).toMatchObject({ state: 'until', label: 'מחכה עד 27.12' })
    })

    it('waits out the two days between messages, whatever the date', () => {
        // The last message went out yesterday at this hour: the gap ends at 06:00 UTC tomorrow, so the 09:30 run tomorrow.
        const row = withReview({}, { reviewSends: [{ atMs: NOW - DAY, kind: 'text' }] })
        expect(row.review).toMatchObject({ state: 'until', label: 'מחכה עד 23.12' })
    })

    it('does not promise a run to a lead who has had three messages and not answered', () => {
        const sends = [1, 2, 3].map(hours => ({ atMs: LAST + hours * H, kind: 'template' }))
        const row = withReview({}, { reviewSends: sends })
        expect(row.review).toMatchObject({ state: 'waiting', label: 'מחכה לך' })
        expect(row.review.label).not.toMatch(/תצא|עד/)
        expect(row.review.notes.length).toBeGreaterThan(0)
    })

    it('waits for the date a plan carries even when the slot is today', () => {
        const row = withReview({ whenMs: Date.parse('2026-12-23T08:00:00Z') })
        expect(row.review).toMatchObject({ state: 'until', label: 'מחכה עד 23.12' })
    })

    it('says "closed" for a close decision, a refusal and an event that has passed', () => {
        expect(withReview({ decision: 'close', status: 'none', message: '' }).review).toMatchObject({ state: 'closed', label: 'נסגר' })
        expect(only({ leads: [lead({ review: review(), reviewOptedOutAtMs: NOW - DAY })] }).review).toMatchObject({ state: 'closed', label: 'נסגר' })
        expect(only({ leads: [lead({ review: review(), eventDate: '2026-12-01' })] }).review).toMatchObject({ state: 'closed', label: 'נסגר' })
    })

    it('uses only the four labels for a review that exists, except for the quiet ones', () => {
        const FOUR = ['today', 'waiting', 'until', 'closed']
        const quiet = ['none']
        for (const extra of [{}, { status: 'approved' }, { status: 'needs_approval' }, { decision: 'close', status: 'none', message: '' }]) {
            expect(FOUR).toContain(withReview(extra).review.state)
        }
        expect(quiet).toContain(withReview({ status: 'cancelled' }).review.state)
    })
})

describe('a lead the owner holds', () => {
    it('shows "אני מטפל" and never a send label', () => {
        for (const extra of [{}, { status: 'approved' }, { status: 'needs_approval' }]) {
            const row = only({ leads: [lead({ review: review(extra), reviewHold: { sinceMs: NOW - H } })] })
            expect(row.review).toMatchObject({ held: true, label: 'אני מטפל' })
            expect(row.review.label).not.toMatch(/תצא|מחכה עד/)
            expect(row.next?.label ?? '').not.toMatch(/תצא/)
        }
    })

    it('does not ask for approval on a held lead and keeps the plan off the screen', () => {
        const row = only({ leads: [lead({ review: review({ status: 'needs_approval' }), reviewHold: { sinceMs: NOW - H } })] })
        expect(row.review.message).toBeNull()
        expect(row.review.held).toBe(true)
    })

    it('shows the hold even on a lead with no review yet', () => {
        expect(only({ leads: [lead({ reviewHold: { sinceMs: NOW } })] }).review).toMatchObject({ held: true, label: 'אני מטפל' })
    })
})

describe('the message', () => {
    it('is only the plan, and never the quarantined text', () => {
        const row = withReview({ message: 'הטקסט האמיתי', blockedMessage: 'טקסט-שנחסם-בבדיקה' })
        expect(row.review.message).toBe('הטקסט האמיתי')
        expect(JSON.stringify(build({ leads: [lead({ review: review({ blockedMessage: 'טקסט-שנחסם-בבדיקה' }) })] }))).not.toContain('טקסט-שנחסם-בבדיקה')
    })

    it('shows no message when the review only has a blocked draft', () => {
        const row = withReview({ decision: 'send', status: 'none', message: '', blockedMessage: 'טקסט-שנחסם-בבדיקה', why: 'ההודעה נחסמה בבדיקה: price' })
        expect(row.review.message).toBeNull()
        expect(row.review.state).toBe('waiting')
        expect(JSON.stringify(row)).not.toContain('טקסט-שנחסם-בבדיקה')
    })

    it.each(['sent', 'cancelled', 'none', 'failed'])('is not shown for a review whose status is %s', status => {
        expect(withReview({ status }).review.message).toBeNull()
    })

    it.each(['planned', 'approved', 'needs_approval'])('is shown for a plan that is %s', status => {
        expect(withReview({ status }).review.message).toBe('שלום, רציתי לדעת אם יש שאלות')
    })

    it('treats a sent review with a date ahead as the next look, not a planned message', () => {
        const row = withReview({ status: 'sent', sentAtMs: NOW - DAY, whenMs: Date.parse('2026-12-24T08:00:00Z') })
        expect(row.review).toMatchObject({ state: 'until', label: 'מחכה עד 24.12', message: null, needsApproval: false })
    })
})

describe('words', () => {
    it('writes the "unreadable" code in Hebrew', () => {
        const row = withReview({ decision: 'owner', status: 'none', why: 'unreadable', message: '' })
        expect(row.review.why).toBe(whyText('unreadable'))
        expect(row.review.why).toMatch(/[א-ת]/)
        expect(row.review.why).not.toContain('unreadable')
    })

    it('keeps the reviewer\'s own sentence as it is', () => {
        expect(withReview({ why: 'עבר יום בלי תגובה' }).review.why).toBe('עבר יום בלי תגובה')
    })

    it('marks a draft the backup model wrote', () => {
        expect(withReview({ fallback: true, heldReason: 'fallback' }).review.fallback).toBe(true)
        expect(withReview({ fallback: false }).review.fallback).toBe(false)
    })

    it('words an unconfirmed send as one that may have arrived', () => {
        const row = withReview({ status: 'failed', sendError: 'UNCONFIRMED' })
        expect(row.review.notes.join(' ')).toContain('ייתכן שההודעה כבר הגיעה')
    })
})

describe('approval', () => {
    it('is offered exactly for a plan that waits for it', () => {
        for (const [status, expected] of [['needs_approval', true], ['planned', false], ['approved', false], ['sent', false], ['none', false], ['failed', false], ['cancelled', false]]) {
            expect(withReview({ status }).review.needsApproval, status).toBe(expected)
        }
    })

    it('can be cancelled for exactly the plans the server cancels', () => {
        for (const [status, expected] of [['needs_approval', true], ['planned', true], ['approved', true], ['sent', false], ['none', false], ['failed', false], ['cancelled', false]]) {
            expect(withReview({ status }).review.planWaiting, status).toBe(expected)
        }
    })

    it('treats an old lead\'s plan as waiting for him before the release has marked it', () => {
        const row = withReview({}, { lastInboundAt: NOW - 20 * DAY, eventDate: '2027-03-01', review: review({ basedOnInboundMs: NOW - 20 * DAY }) })
        expect(row.review).toMatchObject({ state: 'waiting', label: 'מחכה לך', needsApproval: false })
    })
})

describe('what the switch says', () => {
    it('shows a draft and no send time while nothing is sent (shadow)', () => {
        const row = only({ reviewSettings: { mode: 'shadow', sinceMs: null }, leads: [lead({ review: review() })] })
        expect(row.review).toMatchObject({ state: 'waiting', label: 'מחכה לך', notSending: true, message: 'שלום, רציתי לדעת אם יש שאלות' })
        expect(row.review.label).not.toMatch(/תצא/)
        expect(row.inToday).toBe(false)
        expect(row.next?.action ?? null).toBeNull()
    })

    it('sends nothing without a start date either', () => {
        const row = only({ reviewSettings: { mode: 'send', templateTested: true, sinceMs: null }, leads: [lead({ review: review() })] })
        expect(row.review).toMatchObject({ notSending: true })
        expect(row.review.label).not.toMatch(/תצא/)
    })

    it('shows no review block at all while the feature is off, except for a review that exists', () => {
        expect(only({ reviewSettings: { mode: 'off', sinceMs: null }, leads: [lead()] }).review).toBeNull()
        expect(only({ reviewSettings: { mode: 'off', sinceMs: null }, leads: [lead({ review: review({ status: 'sent' }) })] }).review).not.toBeNull()
    })

    it('treats a missing setting as off', () => {
        const { rows } = buildPeople({ today: TODAY, nowMs: NOW, leads: [lead()] })
        expect(rows[0].review).toBeNull()
    })
})

describe('a lead never has a blank step without a reason', () => {
    const ACTIVE = [
        ['no review yet', {}, null],
        ['a plan', { review: review() }, null],
        ['a plan waiting for approval', { review: review({ status: 'needs_approval' }) }, null],
        ['a date ahead', { review: review({ decision: 'wait', status: 'none', message: '', whenMs: NOW + 3 * DAY }) }, null],
        ['a cancelled plan', { review: review({ status: 'cancelled', whenMs: null }) }, null],
        ['a sent message with no date', { review: review({ status: 'sent', whenMs: null, sentAtMs: NOW - DAY }) }, null],
        ['a wait with no date', { review: review({ decision: 'wait', status: 'none', message: '', whenMs: null }) }, null],
        ['an unconfirmed send', { review: review({ status: 'failed', sendError: 'UNCONFIRMED' }) }, null],
        ['a date that has come', { review: review({ decision: 'wait', status: 'none', message: '', whenMs: NOW - H }) }, null],
        ['a review the lead wrote after', { review: review({ stale: true, status: 'none', message: '' }) }, null],
        ['a lead who wrote after the plan', { review: review({ basedOnInboundMs: LAST - DAY }) }, null],
        ['a close decision', { review: review({ decision: 'close', status: 'none', message: '' }) }, null],
        ['a hold', { review: review(), reviewHold: { sinceMs: NOW - H } }, null],
    ]
    it.each(ACTIVE)('has a step or a stated reason with %s', (_, extra) => {
        const row = only({ leads: [lead(extra)] })
        expect(row.review, 'review').toBeTruthy()
        expect(Boolean(row.next?.label) || (typeof row.review.label === 'string' && row.review.label.length > 0)).toBe(true)
        expect(['today', 'waiting', 'until', 'closed', 'none']).toContain(row.review.state)
    })

    it('gives every open state but the quiet ones a step of its own', () => {
        for (const extra of [{ review: review() }, { review: review({ status: 'needs_approval' }) }, { review: review({ decision: 'wait', status: 'none', message: '', whenMs: NOW + 3 * DAY }) }]) {
            expect(only({ leads: [lead(extra)] }).next).not.toBeNull()
        }
    })

    it('says "not reviewed yet" for an active lead with no review, and invents no step', () => {
        const row = only({ leads: [lead()] })
        expect(row.review).toMatchObject({ state: 'none', label: 'עוד לא נסקר', message: null, needsApproval: false })
        expect(row.next).toBeNull()
    })

    it('says a quiet word, not a step, for a review that is waiting for the next look', () => {
        const row = withReview({ decision: 'wait', status: 'none', message: '', whenMs: NOW - H })
        expect(row.review).toMatchObject({ state: 'none', label: 'ממתין לסקירה הבאה' })
        expect(row.next).toBeNull()
    })

    it('asks him to go back himself when the date has come and the reviewer is off', () => {
        const row = only({ reviewSettings: { mode: 'off', sinceMs: null }, leads: [lead({ review: review({ decision: 'wait', status: 'none', message: '', whenMs: NOW - H }) })] })
        expect(row.next).toMatchObject({ key: 'review_due', action: 'whatsapp' })
        expect(row.inToday).toBe(true)
    })
})

describe('what the release would refuse, seen before it runs', () => {
    it('holds a plan the backup model wrote until the owner allows those', () => {
        const row = withReview({ fallback: true })
        expect(row.review).toMatchObject({ state: 'waiting', label: 'מחכה לך', asks: true, fallback: true })
        expect(row.review.notes.join(' ')).toContain('מודל הגיבוי')
        expect(withReview({ fallback: true }, {}, { reviewSettings: { ...SEND, allowFallback: true } }).review.state).toBe('today')
    })

    it('holds a plan that must go by template while the template is untested', () => {
        // The lead wrote two days ago: outside the 24 hours the line goes by template.
        const row = withReview({}, {}, { reviewSettings: { ...SEND, templateTested: false } })
        expect(row.review).toMatchObject({ state: 'waiting', label: 'מחכה לך', asks: true })
        expect(row.review.notes.join(' ')).toContain('התבנית עוד לא נבדקה')
        // Inside the 24 hours it is plain text, and the template does not matter.
        const inside = withReview({ basedOnInboundMs: NOW - 2 * H }, { lastInboundAt: NOW - 2 * H }, { reviewSettings: { ...SEND, templateTested: false } })
        expect(inside.review.state).toBe('today')
    })

    it('says a plan will be cancelled when we wrote to the lead after it was made', () => {
        const turns = [{ role: 'user', text: 'שלום' }, { role: 'assistant', text: 'הודעה ישנה', at: NOW - 8 * H }, { role: 'assistant', text: 'הודעה שנשלחה מאז', at: NOW - H }]
        const row = withReview({}, { turns })
        expect(row.review).toMatchObject({ state: 'none', label: 'ההודעה תבוטל: נשלחה הודעה אחרי שנכתבה', planWaiting: true })
        expect(row.review.label).not.toMatch(/תצא/)
        // An approved plan is not judged by it: the owner's yes came later.
        expect(withReview({ status: 'approved' }, { turns }).review.state).toBe('today')
    })

    it('does not ask about a plan that is over, whatever its old holding reason says', () => {
        for (const status of ['cancelled', 'sent', 'none']) {
            const row = withReview({ status, heldReason: 'fallback', message: '' })
            expect(row.review.asks, status).toBe(false)
            expect(row.review.notes.join(' '), status).not.toContain('מודל הגיבוי')
            expect(row.inToday, status).toBe(false)
        }
        expect(withReview({ status: 'planned', heldReason: 'fallback', fallback: true }).review.asks).toBe(true)
    })

    it('does not write the date-came step in shadow, where the reviewer writes the next review itself', () => {
        const row = only({ reviewSettings: { mode: 'shadow', sinceMs: null }, leads: [lead({ review: review({ decision: 'wait', status: 'none', message: '', whenMs: NOW - H }) })] })
        expect(row.review).toMatchObject({ state: 'none', due: false })
        expect(row.next).toBeNull()
    })
})

describe('what sits in today', () => {
    it('lists a plan that waits for him and not one that goes by itself', () => {
        expect(withReview({ status: 'needs_approval' })).toMatchObject({ inToday: true, next: { key: 'review_owner', action: 'open' } })
        expect(withReview({})).toMatchObject({ inToday: false, next: { key: 'review_today', action: null } })
        expect(withReview({ whenMs: NOW + 3 * DAY })).toMatchObject({ inToday: false, next: { key: 'review_until', action: null } })
    })

    it('does not let a silent lead with a question for him rest', () => {
        const silent = { lastInboundAt: NOW - 20 * DAY, review: review({ decision: 'owner', status: 'none', message: '', ownerQuestion: 'כמה זמן ייקח?', basedOnInboundMs: NOW - 20 * DAY }) }
        expect(only({ leads: [lead(silent)] })).toMatchObject({ resting: false, inToday: true })
    })

    it('lets a silent lead whose message goes by itself rest', () => {
        const silent = { lastInboundAt: NOW - 20 * DAY, review: review({ basedOnInboundMs: NOW - 20 * DAY }) }
        expect(only({ leads: [lead(silent)] }).resting).toBe(true)
    })
})

describe('the follow-up that came due (the 25.11 gap)', () => {
    it('is now a step for him', () => {
        expect(only({ leads: [lead({ followUpAt: TODAY })], reviewSettings: { mode: 'off', sinceMs: null } }))
            .toMatchObject({ next: { key: 'followup_due', action: 'whatsapp' }, inToday: true })
    })

    it('gives way to the review of the lead, which knows more', () => {
        const row = only({ leads: [lead({ followUpAt: TODAY, review: review() })] })
        expect(row.next.key).toBe('review_today')
    })

    it('still lets a silent lead rest', () => {
        expect(only({ leads: [lead({ followUpAt: TODAY, lastInboundAt: NOW - 20 * DAY })] })).toMatchObject({ resting: true, inToday: false })
    })

    it('does not ask about a lead whose review closed it', () => {
        expect(only({ leads: [lead({ followUpAt: TODAY, review: review({ decision: 'close', status: 'none', message: '' }) })] }).next).toBeNull()
    })

    it('does not outrank a handoff', () => {
        expect(only({ leads: [lead({ followUpAt: TODAY, stage: 'handoff' })] }).next.key).toBe('handoff')
    })
})

describe('rows the review does not touch', () => {
    const book = {
        w: { id: 'w1', createdVia: 'order', createdAt: '2026-11-30T10:00:00Z', amountPaid: 990, weddingDate: '2027-01-20', slug: 's', ownerName: 'דנה כהן', eventType: 'bar_mitzvah', celebrantName: 'איתמר', ownerPhone: '0501234567', digitalTokens: ['t'] },
        facts: { entries: 10, openRequests: 0, sends: {} },
    }

    it('leaves a book row exactly as it was', () => {
        const plain = lead({ phone: '972501234567', stage: 'engaged' })
        const withData = { ...plain, review: review(), reviewSends: [{ atMs: NOW - DAY, kind: 'text' }], reviewHold: { sinceMs: NOW } }
        const before = build({ books: [book], leads: [plain], reviewSettings: { mode: 'off', sinceMs: null } })
        const after = build({ books: [book], leads: [withData] })
        expect(after.rows).toEqual(before.rows)
        expect(after.rows[0].kind).toBe('book')
        expect(after.rows[0]).not.toHaveProperty('review')
    })

    it('gives no review to a lead that has paid', () => {
        for (const extra of [{ stage: 'closed_won', closedAt: NOW - 2 * DAY }, { paymentVerified: true }, { weddingId: 'gone' }]) {
            expect(only({ leads: [lead({ review: review(), ...extra })] }).review, JSON.stringify(extra)).toBeNull()
        }
    })

    it('gives no review to a second conversation of a book', () => {
        // Two conversations on the one number: the book shows one, the other keeps a row that belongs to the book.
        const { rows } = build({ books: [book], leads: [lead({ phone: '972501234567', stage: 'engaged', review: review() }), lead({ phone: '0501234567', stage: 'engaged', review: review() })] })
        const alone = rows.filter(row => row.kind === 'lead')
        expect(alone).toHaveLength(1)
        expect(alone[0].review).toBeNull()
    })

    it('never carries the raw review, the sends or a phone number into the row', () => {
        const row = withReview({ blockedMessage: 'חסום-חסום', runId: 'lr-1', basedOnInboundMs: LAST }, { reviewSends: [{ atMs: NOW - 3 * DAY, kind: 'template' }] })
        const text = JSON.stringify(row.review)
        expect(text).not.toContain('חסום-חסום')
        expect(text).not.toContain('runId')
        expect(text).not.toContain('972521111111')
        expect(Object.keys(row.review).sort()).toEqual(expect.arrayContaining(['standing', 'state', 'label', 'message', 'question', 'needsApproval']))
    })

    it('counts the proactive messages and the last one', () => {
        const row = withReview({}, { reviewSends: [{ atMs: NOW - 5 * DAY, kind: 'template' }, { atMs: NOW - 3 * DAY, kind: 'text' }] })
        expect(row.review.sends).toEqual({ count: 2, lastAtMs: NOW - 3 * DAY })
        expect(withReview({}).review.sends).toEqual({ count: 0, lastAtMs: null })
    })
})

describe('the slots', () => {
    it('keeps the screen\'s idea of the release runs equal to the real one', () => {
        expect(RELEASE_SLOTS_UTC).toEqual([{ hour: 7, minute: 30 }, { hour: 15, minute: 30 }])
        const vercel = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'vercel.json'), 'utf8'))
        const crons = vercel.crons.filter(item => item.path === '/api/sales-agent/followups').map(item => item.schedule).sort()
        expect(crons).toEqual(['30 15 * * *', '30 7 * * *'])
    })

    it('has the next run at 09:30 or 17:30 on the Israel clock in winter', () => {
        const first = nextReleaseSlotMs(NOW)
        expect([israelDay(first), israelTime(first)]).toEqual(['2026-12-22', '09:30'])
        const second = nextReleaseSlotMs(first)
        expect(israelTime(second)).toBe('17:30')
    })
})

describe('the person window', () => {
    const rowWith = extra => withReview(extra)
    const render = (row, props = {}) => renderToStaticMarkup(React.createElement(ReviewPanel, { row, busy: false, act: vi.fn(), api: vi.fn(), ...props }))
    const buttons = html => [...html.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].map(match => match[1].replace(/<[^>]+>/g, '').trim())

    it('offers stopping a plan, taking the lead, and says to press "אני מטפל" before answering by hand', () => {
        const html = render(rowWith({}))
        expect(buttons(html)).toEqual(expect.arrayContaining(['אל תשלח', 'אני מטפל']))
        expect(buttons(html)).not.toContain('אשר ושלח')
        expect(html).toContain('לפני שעונים לליד הזה ידנית מהטלפון של העסק')
        expect(html).toContain('אני מטפל')
        expect(BY_HAND_WARNING).toContain('לא מגיעות למערכת')
    })

    it('offers "אשר ושלח" only for a plan that waits for approval', () => {
        expect(buttons(render(rowWith({ status: 'needs_approval' })))).toContain('אשר ושלח')
        for (const status of ['planned', 'approved', 'sent', 'none']) {
            expect(buttons(render(rowWith({ status }))), status).not.toContain('אשר ושלח')
        }
    })

    it('offers "שחרר" instead of "אני מטפל" on a held lead, and no stop without a plan', () => {
        const row = only({ leads: [lead({ review: review({ status: 'sent' }), reviewHold: { sinceMs: NOW - H } })] })
        const shown = buttons(render(row))
        expect(shown).toContain('שחרר')
        expect(shown).not.toContain('אני מטפל')
        expect(shown).not.toContain('אל תשלח')
    })

    it('has a box to answer the question, only when there is one', () => {
        const asked = render(rowWith({ decision: 'wait', status: 'none', message: '', ownerQuestion: 'האם אקספרס עוד מספיק לתאריך?' }))
        expect(asked).toContain('האם אקספרס עוד מספיק לתאריך?')
        expect(asked).toContain('<textarea')
        expect(render(rowWith({}))).not.toContain('<textarea')
    })

    it('shows the whole review: where he stands, what matters, the blocker, the decision, when and why', () => {
        const html = render(rowWith({}))
        for (const text of ['שאל על המחיר ונעלם', 'התאריך של האירוע', 'לא ידוע', 'לשלוח הודעה', 'תצא היום ב-09:30', 'עבר יום בלי תגובה']) {
            expect(html).toContain(text)
        }
    })

    it('shows the planned message, and never the quarantined one', () => {
        const html = render(rowWith({ blockedMessage: 'חסום-חסום' }))
        expect(html).toContain('שלום, רציתי לדעת אם יש שאלות')
        expect(html).not.toContain('חסום-חסום')
    })

    it('says how many messages went out and when the last one did', () => {
        const row = withReview({}, { reviewSends: [{ atMs: Date.parse('2026-12-19T15:30:00Z'), kind: 'template' }] })
        expect(render(row)).toContain('נשלחה הודעה יזומה אחת, האחרונה ב-19.12 ב-17:30')
        expect(render(rowWith({}))).toContain('עוד לא נשלחה אליו הודעה יזומה')
    })

    it('notes the backup model', () => {
        expect(render(rowWith({ fallback: true }))).toContain('נכתבה במודל הגיבוי')
        expect(render(rowWith({}))).not.toContain('נכתבה במודל הגיבוי')
    })

    it('renders nothing for a row with no review', () => {
        expect(render({ review: null })).toBe('')
    })

    it('words the hold so it does not promise that nothing is on its way', () => {
        expect(QUESTIONS.hold).toMatch(/ייתכן/)
        expect(QUESTIONS.hold).not.toMatch(/לא יישלח דבר|בטוח|מובטח/)
    })

    // ReviewPanel itself holds no state, so its element tree can be read and its buttons pressed without a browser.
    const pressable = (node, found = []) => {
        if (Array.isArray(node)) node.forEach(child => pressable(child, found))
        else if (node && typeof node === 'object' && node.props) {
            if (node.type === 'button') found.push(node)
            pressable(node.props.children, found)
        }
        return found
    }
    const press = (row, name, props = {}) => {
        const act = vi.fn()
        const tree = ReviewPanel({ row, busy: false, act, api: vi.fn(), ...props })
        const button = pressable(tree).find(item => [item.props.children].flat(5).join('') === name)
        expect(button, name).toBeTruthy()
        button.props.onClick()
        return act
    }
    const PATCH = '/api/sales-agent/lead-review'

    it('sends each button to the review route as a PATCH, with its question first', () => {
        const waiting = rowWith({ status: 'needs_approval' })
        expect(press(waiting, 'אל תשלח').mock.calls).toEqual([[{ phone: '972521111111', action: 'cancel' }, QUESTIONS.cancel, PATCH, 'PATCH']])
        expect(press(waiting, 'אשר ושלח').mock.calls).toEqual([[{ phone: '972521111111', action: 'approve', plannedAtMs: NOW - 4 * H }, QUESTIONS.approve, PATCH, 'PATCH']])
        expect(press(waiting, 'אני מטפל').mock.calls).toEqual([[{ phone: '972521111111', action: 'hold' }, QUESTIONS.hold, PATCH, 'PATCH']])
        const held = only({ leads: [lead({ review: review({ status: 'sent' }), reviewHold: { sinceMs: NOW } })] })
        expect(press(held, 'שחרר').mock.calls).toEqual([[{ phone: '972521111111', action: 'release' }, QUESTIONS.release, PATCH, 'PATCH']])
    })

    it('answers in two steps: the wording first, the stored guidance after the owner confirms', async () => {
        const api = vi.fn().mockResolvedValue({ ok: true, action: 'answer', stored: false, proposal: 'ניסוח מוצע' })
        expect(await askProposal(api, '972521111111', 'לא ככה, כי המחיר קבוע')).toBe('ניסוח מוצע')
        expect(api).toHaveBeenCalledWith(PATCH, { phone: '972521111111', action: 'answer', text: 'לא ככה, כי המחיר קבוע' }, 'PATCH')
        expect(api.mock.calls[0][1]).not.toHaveProperty('confirm')

        const act = vi.fn().mockResolvedValue(true)
        await storeGuidance(act, '972521111111', 'ניסוח מוצע אחרי עריכה')
        expect(act).toHaveBeenCalledWith({ phone: '972521111111', action: 'answer', text: 'ניסוח מוצע אחרי עריכה', confirm: true }, null, PATCH, 'PATCH')
    })

    it('keeps the owner\'s own words when the server brings back no proposal', async () => {
        expect(await askProposal(vi.fn().mockResolvedValue({ ok: true }), '972521111111', 'המילים שלי')).toBe('המילים שלי')
    })

    it('has a view model that matches', () => {
        const row = rowWith({ status: 'needs_approval', ownerQuestion: 'שאלה כלשהי לבדיקה' })
        expect(panelModel(row.review)).toMatchObject({ cancel: true, approve: true, hold: true, release: false, answer: true })
        expect(panelModel(null)).toBeNull()
    })
})

describe('fix round 1: a bot that is off sends nothing', () => {
    it('shows no send label while the bot is switched off, in send mode', () => {
        const row = withReview({}, {}, { reviewSettings: { ...SEND, agentEnabled: false } })
        expect(row.review).toMatchObject({ state: 'waiting', label: 'מחכה לך', notSending: true })
        expect(row.review.label).not.toMatch(/תצא/)
        expect(row.review.notes).toContain(NOTES.botOff)
        expect(row.inToday).toBe(false)
    })

    it('treats a switch that could not be read like an off switch', () => {
        const row = withReview({}, {}, { reviewSettings: { ...SEND, agentEnabled: null } })
        expect(row.review).toMatchObject({ notSending: true })
        expect(row.review.label).not.toMatch(/תצא/)
    })

    it('says "today" as before when the bot is on, or the switch is not mentioned', () => {
        expect(withReview({}, {}, { reviewSettings: { ...SEND, agentEnabled: true } }).review.state).toBe('today')
        expect(withReview({}).review.state).toBe('today')
    })
})

describe('fix round 1: approval is not offered on a held lead', () => {
    const held = status => only({ leads: [lead({ review: review({ status }), reviewHold: { sinceMs: NOW - H } })] })
    const render = row => renderToStaticMarkup(React.createElement(ReviewPanel, { row, busy: false, act: vi.fn(), api: vi.fn() }))

    it('hides "אשר ושלח" in the view model and in the window', () => {
        const row = held('needs_approval')
        expect(row.review.needsApproval).toBe(true)
        expect(panelModel(row.review)).toMatchObject({ approve: false, release: true, hold: false })
        expect(render(row)).not.toContain('אשר ושלח')
    })

    it('still offers it when the lead is not held', () => {
        expect(panelModel(withReview({ status: 'needs_approval' }).review).approve).toBe(true)
    })
})

describe('fix round 1: a plan that is too old', () => {
    const tooOld = () => withReview({ plannedAtMs: NOW - 4 * DAY, createdAtMs: NOW - 4 * DAY })

    it('is worded as old, not as "the lead wrote after the review"', () => {
        const { review: view } = tooOld()
        expect(view.stale).toBe(true)
        expect(view.label).toBe(LABELS.tooOld)
        expect(view.label).not.toBe(LABELS.stale)
        expect(view.notes).toContain(NOTES.tooOld)
        expect(view.notes).not.toContain(NOTES.stale)
    })

    it('keeps the lead-wrote wording for a lead who did write', () => {
        const row = withReview({ basedOnInboundMs: LAST - DAY })
        expect(row.review.label).toBe(LABELS.stale)
        expect(row.review.notes).toContain(NOTES.stale)
    })
})

describe('fix round 1: the shadow caption does not say "waiting for you"', () => {
    it('drops the label from the caption while nothing is sent', () => {
        const row = only({ reviewSettings: { mode: 'shadow', sinceMs: null }, leads: [lead({ review: review() })] })
        expect(row.review.label).toBe('מחכה לך')
        expect(reviewCaption(row)).toBe(row.review.standing)
        expect(reviewCaption(row)).not.toContain('מחכה לך')
    })

    it('keeps the label when the lead really waits for him', () => {
        expect(reviewCaption(withReview({ decision: 'owner', status: 'none', message: '' }))).toContain('מחכה לך')
    })
})

describe('fix round 1: the slot is the one the release would really use', () => {
    it('skips a morning-slot text that would land in the last 20 minutes of the 24 hours', () => {
        // The lead wrote at 17:40 yesterday: at 17:30 today the window closes in 10 minutes, so the release waits
        // (window-closing), and the next run is tomorrow, by template. (The plan's own date rules the morning run out.)
        const inbound = Date.parse('2026-12-21T15:40:00Z')
        const row = withReview({ plannedAtMs: NOW - H, whenMs: Date.parse('2026-12-22T12:00:00Z'), basedOnInboundMs: inbound }, { lastInboundAt: inbound })
        expect(row.review).toMatchObject({ state: 'until', label: 'מחכה עד 23.12' })
    })

    it('does not promise a plan that has no message', () => {
        const row = withReview({ message: '' })
        expect(row.review.state).not.toBe('today')
        expect(row.review.label).not.toMatch(/תצא/)
        expect(row.review).toMatchObject({ state: 'waiting', label: 'מחכה לך', asks: true })
    })
})

describe('final fixes: the screen says what the release would do', () => {
    it('offers no approval on a plan the server would refuse as too old', () => {
        const row = withReview({ status: 'needs_approval', plannedAtMs: NOW - 7 * DAY - 1, createdAtMs: NOW - 7 * DAY - 1 })
        expect(row.review).toMatchObject({ needsApproval: false, message: null, label: LABELS.tooOld, asks: false })
        expect(panelModel(row.review).approve).toBe(false)
        expect(withReview({ status: 'needs_approval', plannedAtMs: NOW - 7 * DAY }).review.needsApproval).toBe(true)
    })

    it('calls a plan old three days after the yes, and promises no slot past that', () => {
        const old = { plannedAtMs: NOW - 5 * DAY, createdAtMs: NOW - 5 * DAY, status: 'approved' }
        expect(withReview({ ...old, approvedAtMs: NOW - 3 * DAY - 1 }).review.label).toBe(LABELS.tooOld)
        expect(withReview({ ...old, approvedAtMs: undefined }).review.label).toBe(LABELS.tooOld)
        expect(withReview({ ...old, approvedAtMs: NOW - DAY }).review.state).toBe('today')
        // The yes holds until the plan's own date.
        expect(withReview({ ...old, approvedAtMs: NOW - DAY, whenMs: NOW + 5 * DAY }).review).toMatchObject({ state: 'until', label: 'מחכה עד 27.12', asks: false })
    })

    it('finds the run of a plan three weeks ahead, the furthest a plan may be', () => {
        const row = withReview({ whenMs: NOW + 21 * DAY, plannedAtMs: NOW - 4 * H }, {}, {})
        expect(row.review).toMatchObject({ state: 'until', label: 'מחכה עד 12.1', whenDay: '2027-01-12', asks: false })
        expect(row.review.notes).not.toContain(NOTES.noSlot)
        // Still an end to the search: three messages in a row with no answer have no run at all.
        const sends = [1, 2, 3].map(hours => ({ atMs: LAST + hours * H, kind: 'template' }))
        expect(withReview({ whenMs: NOW + 21 * DAY }, { reviewSends: sends }).review.notes).toContain(NOTES.noSlot)
    })

    describe('a plan that waits for his yes and has a date ahead', () => {
        const waits = (extra = {}, leadExtra = {}) => withReview({ status: 'needs_approval', ...extra }, leadExtra)
        const render = row => renderToStaticMarkup(React.createElement(ReviewPanel, { row, busy: false, act: vi.fn(), api: vi.fn() }))

        it('shows the date before he approves, and still waits for him today', () => {
            const row = waits({ whenMs: NOW + 5 * DAY })
            expect(row.review).toMatchObject({ state: 'waiting', label: 'מחכה לך', asks: true, needsApproval: true, when: '27.12', whenDay: '2026-12-27' })
            expect(row).toMatchObject({ inToday: true, due: TODAY, next: { key: 'review_owner' } })
            expect(render(row)).toContain('27.12')
        })

        it('shows the later of the plan date and the day the lead named', () => {
            expect(waits({ whenMs: NOW + 5 * DAY }, { callbackPromised: '2026-12-30' }).review).toMatchObject({ when: '30.12', whenDay: '2026-12-30' })
            expect(waits({ whenMs: NOW + 5 * DAY }, { customerCallbackAt: '2026-12-24' }).review).toMatchObject({ when: '27.12' })
            expect(waits({}, { customerCallbackAt: '2026-12-30' }).review).toMatchObject({ when: '30.12' })
        })

        it('shows none when there is none ahead, or it cannot be read', () => {
            for (const row of [waits(), waits({ whenMs: NOW - H }), waits({}, { callbackPromised: 'אחרי החגים' }), waits({}, { callbackPromised: '2026-12-01' })]) {
                expect(row.review).toMatchObject({ when: '', whenDay: null, needsApproval: true })
            }
        })

        it('says the date in the question he answers, instead of "the next run"', () => {
            expect(QUESTIONS.approveOn('27.12')).toContain('27.12')
            expect(QUESTIONS.approveOn('27.12')).not.toContain('הקרובה')
            const act = vi.fn()
            const find = node => (Array.isArray(node) ? node.map(find).find(Boolean)
                : node?.props ? (node.type === 'button' && node.props.children === 'אשר ושלח' ? node : find(node.props.children)) : null)
            const press = row => find(ReviewPanel({ row, busy: false, act, api: vi.fn() })).props.onClick()
            press(waits({ whenMs: NOW + 5 * DAY }))
            expect(act.mock.calls[0][1]).toBe(QUESTIONS.approveOn('27.12'))
            press(waits())
            expect(act.mock.calls[1][1]).toBe(QUESTIONS.approve)
        })

        it('shows it on an old lead the next run has not marked yet', () => {
            const old = { lastInboundAt: NOW - 20 * DAY, eventDate: '2027-03-01' }
            expect(withReview({ basedOnInboundMs: NOW - 20 * DAY, whenMs: NOW + 5 * DAY }, old).review).toMatchObject({ state: 'waiting', notes: [NOTES.oldLead], when: '27.12' })
        })
    })

    it('says an approved plan will be cancelled when we wrote after the yes', () => {
        const turns = [{ role: 'user', text: 'שלום', at: LAST }, { role: 'assistant', text: 'הנה דוגמה', at: NOW - H / 2 }]
        expect(withReview({ status: 'approved' }, { turns }).review.label).toBe(LABELS.willCancel)
    })

    it('does not hold an approved plan the backup model wrote', () => {
        expect(withReview({ status: 'approved', fallback: true }).review.state).toBe('today')
    })

    it.each(['customerCallbackAt', 'callbackPromised'])('waits for the day in %s', field => {
        expect(withReview({}, { [field]: '2026-12-30' }).review).toMatchObject({ state: 'until', label: 'מחכה עד 30.12' })
        expect(withReview({}, { [field]: TODAY }).review.state).toBe('today')
    })

    it('asks him about a day it cannot read, and about "later" with no day', () => {
        expect(withReview({}, { customerCallbackAt: 'אחרי החגים' }).review).toMatchObject({ state: 'waiting', notes: [NOTES.laterNoDay] })
        expect(withReview({}, { customerDeferred: true }).review).toMatchObject({ state: 'waiting', notes: [NOTES.laterNoDay] })
        expect(withReview({ status: 'approved' }, { customerDeferred: true }).review.state).toBe('today')
    })

    it('says the first plan after a release waits for his yes', () => {
        expect(withReview({}, { reviewReleasedAtMs: NOW - DAY }).review).toMatchObject({ state: 'waiting', notes: [NOTES.released] })
        expect(withReview({}, { reviewReleasedAtMs: NOW - 4 * DAY, reviewSends: [{ atMs: NOW - 3 * DAY, kind: 'text' }] }).review.state).toBe('today')
    })

    it('says a plan is cancelled while our sample is still to come', () => {
        expect(withReview({}, { designSample: { status: 'received' } }).review).toMatchObject({ state: 'none', notes: [NOTES.sample] })
        expect(withReview({}, { designSample: { status: 'sent' } }).review.state).toBe('today')
    })

    it('stops asking once he answered, until a newer review asks again', () => {
        const asked = { decision: 'owner', status: 'none', message: '', ownerQuestion: '', whenMs: NOW - 60_000 }
        expect(withReview({ ...asked, answeredAtMs: NOW - 60_000 }).review).toMatchObject({ asks: false, label: LABELS.next })
        expect(withReview({ ...asked, answeredAtMs: NOW - 5 * H }).review.asks).toBe(true)
        expect(withReview({ ...asked, status: 'failed', answeredAtMs: NOW - 60_000 }).review.asks).toBe(true)
    })

    it('has words for every new refusal', () => {
        for (const code of ['plan-too-old', 'plan-changed', 'no-guidance']) expect(REVIEW_REFUSALS[code]).toMatch(/[א-ת]/)
    })

    it('reads from the lead every field its rules use', () => {
        const source = fs.readFileSync(path.join(process.cwd(), 'src/lib/peopleData.js'), 'utf8')
        for (const field of ['designSample', 'customerDeferred', 'customerCallbackAt', 'callbackPromised', 'reviewReleasedAtMs']) {
            expect(source).toContain(`'${field}'`)
        }
    })
})

describe('a lead who opened a book and did not pay', () => {
    const PHONE = '972501234567'
    const openBook = (extra = {}, facts = {}) => ({
        w: { id: 'w1', createdVia: 'self_serve', plan: 'free', createdAt: '2026-12-10T10:00:00Z', weddingDate: '2027-02-20', slug: 's', ownerName: null, eventType: 'birthday', celebrantName: 'נועם', ownerPhone: '0501234567', digitalTokens: ['t'], ...extra },
        facts: { entries: 0, openRequests: 0, sends: {}, ...facts },
    })
    const joined = (reviewExtra = {}, leadExtra = {}, input = {}) => only({ books: [openBook()], leads: [lead({ phone: PHONE, review: review(reviewExtra), ...leadExtra })], ...input })
    const ASKS = { decision: 'owner', status: 'none', message: '', ownerQuestion: 'לכתוב לו לפני החג?' }

    it('has his review and his plan on the book row', () => {
        const row = joined({}, {}, { books: [openBook({ weddingDate: null })] })
        expect(row).toMatchObject({ kind: 'book', weddingId: 'w1', leadPhone: PHONE, next: { key: 'review_today', action: null }, inToday: false })
        expect(row.review).toMatchObject({ state: 'today', planWaiting: true, message: 'שלום, רציתי לדעת אם יש שאלות' })
    })

    it.each([
        ['a paid book', { amountPaid: 690 }],
        ['a deposit', { paymentStage: 'deposit' }],
        ['a book the owner silenced', { lifecycleOff: true }],
        ['an event that has passed', { weddingDate: '2026-12-21' }],
    ])('has none with %s', (_name, extra) => {
        expect(joined({}, {}, { books: [openBook(extra)] })).not.toHaveProperty('review')
    })

    it('has none when any other book of the phone is a customer\'s, a demo too', () => {
        for (const other of [{ amountPaid: 690, weddingDate: '2027-06-01' }, { isDemo: true }]) {
            const { rows } = build({ books: [openBook(), openBook({ id: 'w2', ...other })], leads: [lead({ phone: PHONE, review: review() })] })
            expect(rows.length).toBeGreaterThan(0)
            for (const row of rows) expect(row.review ?? null, row.key).toBeNull()
        }
    })

    it('keeps the review with two open books, on the row that shows the conversation', () => {
        const { rows } = build({ books: [openBook(), openBook({ id: 'w2', weddingDate: '2027-06-01' })], leads: [lead({ phone: PHONE, review: review() })] })
        expect(rows.find(row => row.weddingId === 'w1').review).toBeTruthy()
        expect(rows.find(row => row.weddingId === 'w2')).not.toHaveProperty('review')
    })

    it('has none for a conversation that is linked to the book as a sale', () => {
        expect(joined({}, { weddingId: 'w1' })).not.toHaveProperty('review')
    })

    it('puts what the review asks before the book\'s own next step', () => {
        const books = [openBook({}, { entries: 3 })]
        expect(only({ books, leads: [lead({ phone: PHONE })] }).next.key).toBe('check_payment')
        for (const asks of [ASKS, { status: 'needs_approval' }]) {
            expect(joined(asks, {}, { books })).toMatchObject({ inToday: true, next: { key: 'review_owner', action: 'open' } })
        }
    })

    it('shows a review that asks nothing only when the book has nothing for him to do', () => {
        const row = joined({}, {}, { books: [openBook({}, { entries: 3 })] })
        expect(row.next.key).toBe('check_payment')
        expect(row.review.state).toBe('today')
        // A step of its own further ahead still counts as one.
        expect(joined()).toMatchObject({ inToday: false, next: { key: 'offer_help' }, review: { state: 'today' } })
        // No date and no blessings yet: the book asks nothing of him.
        const empty = [openBook({ weddingDate: null })]
        expect(only({ books: empty, leads: [lead({ phone: PHONE })] }).next).toBeNull()
        expect(joined({ whenMs: NOW + 5 * DAY }, {}, { books: empty })).toMatchObject({ next: { key: 'review_until', action: null }, due: '2026-12-27' })
    })

    it('still answers a request, a sample and the conversation first', () => {
        const draft = { number: 7, status: 'pending', phone: PHONE, customerName: '', weddingId: null }
        expect(joined(ASKS, {}, { drafts: [draft] }).next.key).toBe('request')
        expect(joined(ASKS, {}, { samples: [{ id: 's1', status: 'ready', phone: PHONE }] }).next.key).toBe('sample')
        expect(joined(ASKS, { stage: 'handoff' }).next.key).toBe('handoff')
        expect(joined(ASKS, { callbackPromised: TODAY }).next.key).toBe('callback_due')
    })

    it('does not rest while the review asks, and rests with one that does not', () => {
        // Opened before the funnel with no date: an old row to sort once.
        const books = [openBook({ createdAt: '2026-10-01T10:00:00Z', weddingDate: null }, { entries: 2 })]
        const silent = { lastInboundAt: NOW - 20 * DAY, eventDate: '2027-03-01' }
        const based = { basedOnInboundMs: NOW - 20 * DAY }
        expect(joined({ ...ASKS, ...based }, silent, { books })).toMatchObject({ resting: false, inToday: true, next: { key: 'review_owner' } })
        expect(joined({ ...based, decision: 'wait', status: 'none', message: '', whenMs: NOW + 3 * DAY }, silent, { books })).toMatchObject({ resting: true, next: null })
    })

    it('gives a second conversation its own controls when its phone has only open books', () => {
        // One conversation is linked to the book, the other shares its phone: both may not be hidden.
        const { rows } = build({
            books: [openBook()],
            leads: [lead({ phone: '972521111111', weddingId: 'w1', lastInboundAt: NOW - H }), lead({ phone: PHONE, review: review() })],
        })
        expect(rows.find(row => row.kind === 'book').leadPhone).toBe('972521111111')
        expect(rows.find(row => row.kind === 'lead')).toMatchObject({ leadPhone: PHONE, review: { planWaiting: true } })
    })

    it('has the same card and buttons in the person window, on the phone of the lead', () => {
        const row = joined({ status: 'needs_approval' })
        const act = vi.fn()
        const props = { row, drafts: [], samples: [], busy: false, error: '', act, api: vi.fn(), onClose: vi.fn() }
        const html = renderToStaticMarkup(React.createElement(PersonWindow, props))
        for (const text of ['סקירת הליד', 'אשר ושלח', 'אל תשלח', 'אני מטפל', 'תשלום רשום']) expect(html).toContain(text)
        expect(reviewCaption(row)).toContain('מחכה לך')

        const buttons = node => (Array.isArray(node) ? node.flatMap(buttons) : node?.props ? [...(node.type === 'button' ? [node] : []), ...buttons(node.props.children)] : [])
        const found = buttons(ReviewPanel(props)).find(item => item.props.children === 'אשר ושלח')
        found.props.onClick()
        expect(act.mock.calls).toEqual([[{ phone: PHONE, action: 'approve', plannedAtMs: NOW - 4 * H }, QUESTIONS.approve, '/api/sales-agent/lead-review', 'PATCH']])
    })
})
