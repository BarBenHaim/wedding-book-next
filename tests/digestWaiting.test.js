// The morning digest's "מחכים לך" block and the measurement of the proactive messages. Pure rules only;
// invented data only (the repo is public). The block reads the same review classification the customers
// screen uses (reviewOf), so the two cannot disagree about who is waiting for the owner.
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildDigest, outcomeOf, weeklySummary } from '@/lib/salesAgent/digest'
import { deriveLead } from '@/lib/salesAgent/leadsView'
import { splitBookPhones } from '@/lib/salesAgent/leadReviewCore'
import { reviewOf } from '@/lib/salesAgent/leadReviewView'

const H = 3_600_000
const DAY = 24 * H
const TODAY = '2026-12-22'
// 08:30 in Israel. Yesterday is the 21st.
const NOW = Date.parse('2026-12-22T08:30:00+02:00')
const TWO_DAYS_AGO = NOW - 2 * DAY

const mk = over => deriveLead({ phone: '972521110001', stage: 'engaged', lastInboundAt: TWO_DAYS_AGO, ...over }, { todayISO: TODAY, nowMs: NOW })
const SETTINGS = { mode: 'shadow', sinceMs: null, allowFallback: false, templateTested: false, agentEnabled: true }
const digest = (items, extra = {}) => buildDigest(items, { todayISO: TODAY, nowMs: NOW, review: SETTINGS, bookPhones: new Set(), ...extra })

const ownerReview = (extra = {}) => ({
    standing: 'x', matters: 'y', blocker: 'z', decision: 'owner', whenMs: null, why: '', message: '',
    ownerQuestion: 'לשלוח לה את הדוגמה?', blockedMessage: '', status: 'none', stale: false, handoff: false, fallback: false,
    plannedAtMs: NOW - 5 * H, createdAtMs: NOW - 5 * H, basedOnInboundMs: TWO_DAYS_AGO, ...extra,
})
const waiting = (n, extra = {}, review = {}) => mk({
    phone: `97252111${String(n).padStart(4, '0')}`, profileName: `דנה${n}`, review: ownerReview(review), ...extra,
})

describe('the waiting-for-you block', () => {
    it('is absent when nothing waits for the owner', () => {
        const d = digest([mk({ review: ownerReview({ decision: 'wait', ownerQuestion: '', whenMs: NOW + 3 * DAY }) })])
        expect(d.text).not.toContain('מחכים לך')
        expect(d.counts.ownerWaiting).toBe(0)
        expect(d.hasNews).toBe(false)
    })

    it('is absent for a lead with no review at all', () => {
        const d = digest([mk({})])
        expect(d.text).not.toContain('מחכים לך')
        expect(d.counts.ownerWaiting).toBe(0)
    })

    it('lists a lead whose review asks the owner, with the question and the hours', () => {
        const d = digest([waiting(1)])
        expect(d.text).toContain('מחכים לך: 1')
        expect(d.text).toContain('דנה1')
        expect(d.text).toContain('לשלוח לה את הדוגמה?')
        expect(d.text).toContain('5 שע׳')
        expect(d.counts.ownerWaiting).toBe(1)
    })

    it('makes a quiet day worth sending when something waits', () => {
        const quiet = digest([mk({ review: ownerReview({ decision: 'wait', ownerQuestion: '' }) })])
        expect(quiet.hasNews).toBe(false)
        expect(digest([waiting(1)]).hasNews).toBe(true)
    })

    it('lists a draft that needs approval even with no question', () => {
        const d = digest([waiting(2, {}, { decision: 'send', status: 'needs_approval', ownerQuestion: '', message: 'טקסט הטיוטה שלא נכנס' })])
        expect(d.counts.ownerWaiting).toBe(1)
        expect(d.text).toContain('מחכים לך: 1')
    })

    it('never carries a planned or a quarantined message', () => {
        const d = digest([
            waiting(1, {}, { blockedMessage: 'הודעה חסומה סודית' }),
            waiting(2, {}, { decision: 'send', status: 'needs_approval', ownerQuestion: '', message: 'הטיוטה המתוכננת סודית' }),
        ])
        for (const part of [d.text, ...d.lines]) {
            expect(part).not.toContain('סודית')
        }
    })

    it('does not list a lead the owner already took (held)', () => {
        const d = digest([waiting(1, { reviewHold: { sinceMs: NOW - H } })])
        expect(d.counts.ownerWaiting).toBe(0)
        expect(d.text).not.toContain('מחכים לך')
    })

    it('does not list a paid lead, a customer, a closed lead or one who opted out', () => {
        const d = digest([
            waiting(1, { paymentVerified: true, verifiedOrderId: 'o-1' }),
            waiting(2, { weddingId: 'w-2' }),
            waiting(3, { stage: 'closed_lost' }),
            waiting(4, { stage: 'closed_won' }),
            waiting(5, { reviewOptedOutAtMs: NOW - DAY }),
        ])
        expect(d.counts.ownerWaiting).toBe(0)
        expect(d.text).not.toContain('מחכים לך')
    })

    it('does not list the owner\'s own chats', () => {
        const d = digest([waiting(1, { phone: '972529990001' })], { ownerPhone: '972529990001' })
        expect(d.counts.ownerWaiting).toBe(0)
    })

    it('shows at most four, then how many more', () => {
        const d = digest([1, 2, 3, 4, 5, 6].map(n => waiting(n)))
        expect(d.counts.ownerWaiting).toBe(6)
        const block = d.text.split('\n\n').find(part => part.startsWith('מחכים לך'))
        expect(block.split('\n').filter(line => line.startsWith('·'))).toHaveLength(5)
        expect(block).toContain('· ועוד 2')
        expect(block.split('\n')[0]).toBe('מחכים לך: 6')
    })

    it('labels a nameless lead by the last four digits only', () => {
        const d = digest([waiting(1, { profileName: undefined, name: undefined, phone: '972521119876' })])
        expect(d.text).toContain('9876')
        expect(d.text).not.toContain('972521119876')
        expect(d.text).not.toContain('521119876')
        for (const line of d.lines) expect(line).not.toContain('972521119876')
    })

    it('counts a lead that is both a handoff and a review question once', () => {
        const d = digest([waiting(1, { stage: 'handoff' })])
        expect(d.counts.waiting).toBe(1)
        expect(d.counts.ownerWaiting).toBe(0)
    })

    it('agrees with the screen: exactly the leads whose row asks and is not held', () => {
        const leads = [
            waiting(1),
            waiting(2, {}, { decision: 'send', status: 'needs_approval', ownerQuestion: '', message: 'm' }),
            waiting(3, { reviewHold: { sinceMs: NOW - H } }),
            mk({ phone: '972521110004', review: ownerReview({ decision: 'wait', ownerQuestion: '' }) }),
            waiting(5, {}, { decision: 'owner', ownerQuestion: '', why: 'unreadable' }),
        ]
        const onScreen = leads.filter(lead => {
            const row = reviewOf(lead, { nowMs: NOW, ...SETTINGS, ownerPhone: '', attention: lead.attention })
            return row?.asks && !row.held
        }).map(lead => lead.phone)
        const d = digest(leads)
        expect(d.counts.ownerWaiting).toBe(onScreen.length)
        expect(onScreen).toEqual(['972521110001', '972521110002', '972521110005'])
    })
})

describe('the template lines', () => {
    it('stay four single lines with the waiting names inside', () => {
        const d = digest([1, 2, 3, 4, 5, 6].map(n => waiting(n, {}, { ownerQuestion: 'שורה ראשונה\nשורה שנייה\t  עם רווחים' })))
        expect(d.lines).toHaveLength(4)
        for (const line of d.lines) {
            expect(line).not.toMatch(/[\n\r\t]/)
            expect(line).not.toMatch(/ {2,}/)
        }
        expect(d.lines[0]).toContain('מחכים לך: 6')
        expect(d.lines[0]).toContain('דנה1')
        expect(d.lines[0]).toContain('ועוד 2')
    })

    it('say nothing about the owner block when nobody waits', () => {
        const d = digest([mk({})])
        expect(d.lines).toHaveLength(4)
        expect(d.lines[0]).toBe('אף אחד לא ממתין לך')
    })

    it('keep the handoff count next to the owner block', () => {
        const d = digest([mk({ phone: '972521110009', stage: 'handoff' }), waiting(1)])
        expect(d.lines[0]).toContain('צריכים אותך: 1')
        expect(d.lines[0]).toContain('מחכים לך: 1')
        expect(d.lines).toHaveLength(4)
    })
})

// ── measurement ─────────────────────────────────────────────────────

const sendAt = (atMs, kind = 'text') => ({ atMs, kind })

describe('outcomeOf', () => {
    const T0 = NOW - 20 * DAY

    it('marks an answer inside three days', () => {
        const lead = { reviewSends: [sendAt(T0)], turns: [{ role: 'user', text: 'שלום', at: T0 + 2 * DAY }] }
        expect(outcomeOf(lead)).toMatchObject({ answered3d: true, paid30d: false, optedOut: false })
    })

    it('does not mark an answer after three days, or one before the message', () => {
        expect(outcomeOf({ reviewSends: [sendAt(T0)], turns: [{ role: 'user', text: 'שלום', at: T0 + 3 * DAY + H }] }).answered3d).toBe(false)
        expect(outcomeOf({ reviewSends: [sendAt(T0)], turns: [{ role: 'user', text: 'שלום', at: T0 - H }] }).answered3d).toBe(false)
        // Our own turn is not an answer.
        expect(outcomeOf({ reviewSends: [sendAt(T0)], turns: [{ role: 'assistant', text: 'x', at: T0 + DAY }] }).answered3d).toBe(false)
    })

    it('falls back on the last inbound time when the turns are not there', () => {
        expect(outcomeOf({ reviewSends: [sendAt(T0)], lastInboundAt: T0 + DAY }).answered3d).toBe(true)
        expect(outcomeOf({ reviewSends: [sendAt(T0)], lastInboundAt: T0 + 9 * DAY }).answered3d).toBe(false)
        expect(outcomeOf({ reviewSends: [sendAt(T0)], lastInboundAt: T0 - DAY }).answered3d).toBe(false)
    })

    it('marks payment inside thirty days and not after', () => {
        const paid = at => ({ reviewSends: [sendAt(T0)], paymentVerified: true, paymentVerifiedAt: at })
        expect(outcomeOf(paid(T0 + 29 * DAY)).paid30d).toBe(true)
        expect(outcomeOf(paid(T0 + 31 * DAY)).paid30d).toBe(false)
        expect(outcomeOf(paid(T0 - DAY)).paid30d).toBe(false)
        expect(outcomeOf({ reviewSends: [sendAt(T0)], paymentVerifiedAt: T0 + DAY }).paid30d).toBe(false)
        expect(outcomeOf({ reviewSends: [sendAt(T0)], paymentVerified: true, closedAt: T0 + 5 * DAY }).paid30d).toBe(true)
    })

    it('marks an opt-out recorded on the lead, or written by the lead after the message', () => {
        expect(outcomeOf({ reviewSends: [sendAt(T0)], reviewOptedOutAtMs: T0 + DAY }).optedOut).toBe(true)
        expect(outcomeOf({ reviewSends: [sendAt(T0)], turns: [{ role: 'user', text: 'תפסיקו לכתוב לי', at: T0 + DAY }] }).optedOut).toBe(true)
        expect(outcomeOf({ reviewSends: [sendAt(T0)], turns: [{ role: 'user', text: 'כמה זה עולה?', at: T0 + DAY }] }).optedOut).toBe(false)
        // A refusal from before the message is not an answer to it.
        expect(outcomeOf({ reviewSends: [sendAt(T0)], turns: [{ role: 'user', text: 'תפסיקו לכתוב לי', at: T0 - DAY }] }).optedOut).toBe(false)
    })

    it('reports each message on its own and puts the opt-out on the last one before it', () => {
        const lead = {
            reviewSends: [sendAt(T0), sendAt(T0 + 4 * DAY), sendAt(T0 + 8 * DAY, 'template')],
            turns: [{ role: 'user', text: 'שלום', at: T0 + DAY }],
            reviewOptedOutAtMs: T0 + 9 * DAY,
        }
        const out = outcomeOf(lead)
        expect(out.sends.map(send => send.answered3d)).toEqual([true, false, false])
        expect(out.sends.map(send => send.optedOut)).toEqual([false, false, true])
        expect(out.sends.map(send => send.kind)).toEqual(['text', 'text', 'template'])
        expect(out).toMatchObject({ answered3d: true, paid30d: false, optedOut: true })
    })

    it('is all false for a lead nobody wrote to', () => {
        expect(outcomeOf({})).toEqual({ answered3d: false, paid30d: false, optedOut: false, sends: [] })
        expect(outcomeOf(null)).toEqual({ answered3d: false, paid30d: false, optedOut: false, sends: [] })
    })

    it('ignores a send entry with no time', () => {
        expect(outcomeOf({ reviewSends: [{ kind: 'text' }, null, sendAt(NOW)] }).sends).toHaveLength(1)
    })
})

describe('weeklySummary', () => {
    const lead = (phone, extra) => ({ phone, ...extra })

    it('counts the last seven days and carries the old message as the baseline', () => {
        const leads = [
            lead('972521110001', {
                reviewSends: [sendAt(NOW - 2 * DAY), sendAt(NOW - 20 * DAY)],
                turns: [{ role: 'user', text: 'שלום', at: NOW - DAY }],
            }),
            lead('972521110002', {
                reviewSends: [sendAt(NOW - 6 * DAY)],
                paymentVerified: true, paymentVerifiedAt: NOW - 3 * DAY,
            }),
            lead('972521110003', { reviewSends: [sendAt(NOW - 5 * DAY, 'template')], reviewOptedOutAtMs: NOW - 4 * DAY }),
            lead('972521110004', { reviewSends: [sendAt(NOW - 3 * DAY)] }),
            lead('972521110005', {}),
        ]
        const summary = weeklySummary(leads, NOW)
        expect(summary).toMatchObject({ sends: 4, answered3d: 1, paid30d: 1, optedOut: 1 })
        expect(summary.baseline).toEqual({ answeredPct: 17.5, paid: 0 })
        expect(summary.answeredPct).toBe(25)
    })

    it('is zero and has no percentage when nothing went out', () => {
        const summary = weeklySummary([lead('972521110001', { reviewSends: [sendAt(NOW - 9 * DAY)] }), {}], NOW)
        expect(summary).toMatchObject({ sends: 0, answered3d: 0, paid30d: 0, optedOut: 0, answeredPct: null })
        expect(summary.baseline).toEqual({ answeredPct: 17.5, paid: 0 })
    })

    it('leaves the test phones out', () => {
        const summary = weeklySummary([lead('972500000901', { reviewSends: [sendAt(NOW - DAY)] })], NOW)
        expect(summary.sends).toBe(0)
    })
})

describe('the schedule', () => {
    const config = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'vercel.json'), 'utf8'))

    it('does not schedule the digest: nothing new sends by itself, and only the reviewer (which sends nothing) is added', () => {
        expect(config.crons).toEqual([
            { path: '/api/cron/email', schedule: '0 8 * * *' },
            { path: '/api/cron/lifecycle', schedule: '0 7 * * *' },
            { path: '/api/cron/sales-model-status', schedule: '15 8 * * *' },
            { path: '/api/cron/sales-model-status', schedule: '15 18 * * *' },
            { path: '/api/sales-agent/followups', schedule: '30 7 * * *' },
            { path: '/api/sales-agent/followups', schedule: '30 15 * * *' },
            { path: '/api/sales-agent/lead-review', schedule: '10 5-19 * * *' },
        ])
    })
})

describe('final fixes: who is not listed', () => {
    it('leaves out a lead whose phone owns a book', () => {
        const d = digest([waiting(1), waiting(2)], { bookPhones: new Set(['972521110001']) })
        expect(d.counts.ownerWaiting).toBe(1)
        expect(d.text).not.toContain('דנה1')
    })

    it('lists a lead whose books are all open, and leaves out one who also paid for a book', () => {
        const open = { ownerPhone: '0521110001', createdVia: 'self_serve', weddingDate: '2027-03-01' }
        const listed = books => digest([waiting(1)], { bookPhones: splitBookPhones(books, TODAY) }).counts.ownerWaiting
        expect(listed([open])).toBe(1)
        expect(listed([open, { ...open, paymentStage: 'deposit' }])).toBe(0)
    })

    it.each([[undefined], [null]])('leaves the whole block out when the book owners were not read (%s)', bookPhones => {
        const d = digest([waiting(1)], { bookPhones })
        expect(d.counts.ownerWaiting).toBe(0)
        expect(d.text).not.toContain('מחכים לך')
    })

    it('leaves out a lead he already answered', () => {
        expect(digest([waiting(1, {}, { ownerQuestion: '', answeredAtMs: NOW - H, whenMs: NOW - H })]).counts.ownerWaiting).toBe(0)
    })
})
