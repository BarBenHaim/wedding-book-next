// The release of planned lead messages: who may get one, on which path, and every reason not to send.
// The real store runs against a fake database, and the send functions are fakes: nothing leaves this
// file. All names, numbers and texts are invented.
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/firebaseAdmin', () => ({ adminDb: {}, adminAuth: {} }))
vi.mock('firebase-admin/firestore', () => ({
    FieldValue: {
        arrayUnion: (...items) => ({ union: items }),
        serverTimestamp: () => 'server-time',
        increment: v => v,
        delete: () => 'del',
    },
}))

import { REVIEW_LIMITS, reviewBlock, reviewNeeded } from '@/lib/salesAgent/leadReviewCore'
import { cancelPlanOnInbound, recordOptOutOnInbound } from '@/lib/salesAgent/leadReviewPlan'
import {
    OPT_OUT_LINE,
    PLAN_LEAD_MS,
    RELEASE_SLOTS_UTC,
    createReleaseStore,
    decideRelease,
    nextReleaseSlotMs,
    releaseDue,
} from '@/lib/salesAgent/leadReviewSend'
import { readFileSync } from 'node:fs'

const MIN = 60 * 1000
const H = 60 * MIN
const DAY = 24 * H
// Tuesday 09:30 in Israel, the morning slot.
const now = Date.parse('2027-02-16T09:30:00+02:00')
const MESSAGE = 'היי, רציתי לבדוק אם נשארה שאלה על הספר'

const phoneOf = n => `97250111${String(n).padStart(4, '0')}`

function planned(n, { hoursAgo = 5, review = {}, ...over } = {}) {
    const lastInboundAt = now - hoursAgo * H
    return {
        phone: phoneOf(n),
        stage: 'offer_sent',
        lastInboundAt,
        turns: [
            { role: 'user', text: 'שלום, מעוניין בספר', at: lastInboundAt },
            { role: 'assistant', text: 'היי, אשמח לעזור', at: lastInboundAt + 5000 },
        ],
        review: {
            status: 'planned', decision: 'send', message: MESSAGE, whenMs: null, stale: false, handoff: false,
            fallback: false, basedOnInboundMs: lastInboundAt, plannedAtMs: now - 4 * H, createdAtMs: now - 4 * H,
            runId: 'lr-earlier', ...review,
        },
        ...over,
    }
}

// Documents with dotted-path updates, transactions, and one query: enough of Firestore for the store.
function fakeDb(leads = [], settings, books = []) {
    const docs = new Map(leads.map(({ phone, ...data }) => [`sales_leads/${phone}`, structuredClone(data)]))
    books.forEach((book, i) => docs.set(`weddings/book${i}`, structuredClone(book)))
    if (settings) docs.set('admin_settings/leadReview', settings)
    const writes = []
    const apply = (path, patch) => {
        if (!docs.has(path)) throw new Error('missing document')
        writes.push({ path, patch })
        const data = docs.get(path)
        for (const [key, raw] of Object.entries(patch)) {
            if (raw === undefined) throw new Error(`undefined at ${key}`)
            const parts = key.split('.')
            let at = data
            for (const part of parts.slice(0, -1)) at = (at[part] ??= {})
            const last = parts.at(-1)
            at[last] = raw?.union ? [...(at[last] || []), ...raw.union] : raw
        }
    }
    const snap = path => ({ id: path.split('/')[1], exists: docs.has(path), data: () => structuredClone(docs.get(path)) })
    const inCollection = name => [...docs.keys()].filter(path => path.startsWith(`${name}/`))
    const ref = path => ({
        path,
        get: async () => snap(path),
        set: async value => { writes.push({ path, set: value }); docs.set(path, value) },
        update: async patch => apply(path, patch),
    })
    return {
        docs, writes,
        lead: n => docs.get(`sales_leads/${phoneOf(n)}`),
        collection: name => ({
            doc: id => ref(`${name}/${id}`),
            select: () => ({ get: async () => ({ docs: inCollection(name).map(snap) }) }),
            get: async () => ({ docs: inCollection(name).map(snap) }),
            where: (field, op, values) => ({ limit: () => ({ get: async () => ({
                docs: [...docs.keys()].filter(path => path.startsWith(`${name}/`))
                    .filter(path => op === 'in' && values.includes(field.split('.').reduce((v, k) => v?.[k], docs.get(path))))
                    .map(snap),
            }) }) }),
        }),
        runTransaction: async fn => fn({ get: r => r.get(), update: (r, patch) => apply(r.path, patch) }),
    }
}

const LIVE = { mode: 'send', sinceMs: now - 55 * DAY, templateTested: true }

function setup(leads, settings = {}, over = {}, books = []) {
    const db = fakeDb(leads, { ...LIVE, ...settings }, books)
    const sent = []
    const deps = {
        ...createReleaseStore(db),
        ownerPhone: '972520000000',
        clock: () => now,
        agentEnabled: vi.fn(async () => true),
        templateName: () => 'wt_followup',
        templateStatus: vi.fn(async () => 'APPROVED'),
        sendText: vi.fn(async (phone, text) => { sent.push({ phone, text, kind: 'text' }) }),
        sendTemplate: vi.fn(async (phone, text) => { sent.push({ phone, text, kind: 'template' }) }),
        ...over,
    }
    return { db, deps, sent }
}
const release = ({ deps }, nowMs = now) => releaseDue({ nowMs, deps })
const refusal = (errorCode, providerCode) => Object.assign(new Error('refused'), { errorCode, ...(providerCode ? { providerCode } : {}) })
const leadWrites = db => db.writes.filter(write => write.path.startsWith('sales_leads/'))

beforeEach(() => vi.spyOn(console, 'warn').mockImplementation(() => {}))

describe('the mode', () => {
    it.each(['off', 'shadow', undefined, 'SEND', 'loud'])('sends, reads and writes nothing in mode %s, even with a plan', async mode => {
        const t = setup([planned(1), planned(2, { review: { status: 'approved', approvedAtMs: now - H } })], { mode })
        t.deps.listPlans = vi.fn()
        expect(await release(t)).toMatchObject({ status: 'off', sent: 0, failed: 0, held: 0, needsApproval: 0 })
        expect(t.sent).toEqual([])
        expect(t.deps.listPlans).not.toHaveBeenCalled()
        expect(t.deps.templateStatus).not.toHaveBeenCalled()
        expect(t.db.writes).toEqual([])
    })

    it('sends nothing with no settings document at all', async () => {
        const t = setup([planned(1)])
        t.db.docs.delete('admin_settings/leadReview')
        expect(await release(t)).toMatchObject({ status: 'off', sent: 0 })
        expect(t.sent).toEqual([])
    })

    it('sends nothing in send mode without a start date: old leads could not be told from new ones', async () => {
        const t = setup([planned(1)], { sinceMs: null })
        expect(await release(t)).toMatchObject({ status: 'no-start-date', sent: 0 })
        expect(t.sent).toEqual([])
        expect(leadWrites(t.db)).toEqual([])
    })

    it('sends nothing while the bot itself is off', async () => {
        const t = setup([planned(1)], {}, { agentEnabled: async () => false })
        expect(await release(t)).toMatchObject({ status: 'agent-off', sent: 0 })
        expect(t.sent).toEqual([])
    })

    it('never writes the settings', async () => {
        const t = setup([planned(1)])
        await release(t)
        expect(t.db.writes.filter(write => write.path.startsWith('admin_settings/'))).toEqual([])
    })
})

describe('the switch, read again before every claim', () => {
    // The document changes after the first message has left.
    const flipped = async change => {
        const t = setup([planned(1, { hoursAgo: 6 }), planned(2), planned(3, { hoursAgo: 4.5 })])
        const send = t.deps.sendText
        t.deps.sendText = vi.fn(async (...args) => { await send(...args); change(t) })
        return { t, result: await release(t) }
    }

    it.each([
        ['the mode leaves send', t => { t.db.docs.get('admin_settings/leadReview').mode = 'off' }],
        ['the start date is cleared', t => { t.db.docs.get('admin_settings/leadReview').sinceMs = null }],
        ['the document is gone', t => { t.db.docs.delete('admin_settings/leadReview') }],
        ['it cannot be read', t => { t.deps.readSettings = async () => { throw new Error('unavailable') } }],
    ])('stops in the middle of a run when %s', async (_name, change) => {
        const { t, result } = await flipped(change)
        expect(result).toMatchObject({ sent: 1, stopped: 'switch' })
        expect(t.sent).toHaveLength(1)
        expect(t.db.lead(2).review.status).toBe('planned')
        expect(t.db.lead(3).review.status).toBe('planned')
    })

    it('claims by the settings as they are now: a start date that moved sends the rest to the owner', async () => {
        const { t, result } = await flipped(u => { u.db.docs.get('admin_settings/leadReview').sinceMs = now })
        expect(result).toMatchObject({ sent: 1, needsApproval: 2 })
        expect(t.sent).toHaveLength(1)
    })
})

describe('the hours', () => {
    it.each([
        ['Shabbat', '2027-02-20T11:00:00+02:00', 'shabbat'],
        ['Friday afternoon', '2027-02-19T15:00:00+02:00', 'erev-shabbat'],
        ['the early morning', '2027-02-16T08:00:00+02:00', 'too-early'],
        ['the night', '2027-02-16T21:30:00+02:00', 'too-late'],
        ['a holiday (Pesach)', '2027-04-22T10:00:00+03:00', 'holiday'],
    ])('waits on %s and leaves the plan as it is', async (_name, at, status) => {
        const t = setup([planned(1)])
        expect(await release(t, Date.parse(at))).toMatchObject({ status, sent: 0 })
        expect(t.sent).toEqual([])
        expect(t.db.lead(1).review.status).toBe('planned')
    })
})

describe('a plan that goes out', () => {
    it('goes as plain text inside 24 hours, joins the conversation and is counted', async () => {
        const t = setup([planned(1)])
        expect(await release(t)).toMatchObject({ status: 'ran', sent: 1, failed: 0, held: 0, needsApproval: 0 })
        expect(t.sent).toEqual([{ phone: phoneOf(1), text: MESSAGE, kind: 'text' }])
        const lead = t.db.lead(1)
        expect(lead.review).toMatchObject({ status: 'sent', sentAtMs: now, sendError: null, whenMs: now + 2 * DAY })
        expect(lead.reviewSends).toEqual([{ atMs: now, kind: 'text' }])
        expect(lead.turns.at(-1)).toEqual({ role: 'assistant', text: MESSAGE, at: now })
        expect(lead.lastMessageAt).toBe('server-time')
        // Only the lead writes this one.
        expect(lead.lastInboundAt).toBe(now - 5 * H)
        expect(t.deps.templateStatus).not.toHaveBeenCalled()
    })

    it('is not sent twice', async () => {
        const t = setup([planned(1)])
        await release(t)
        expect(await release(t)).toMatchObject({ sent: 0 })
        expect(await release(t, now + 8 * H)).toMatchObject({ sent: 0 })
        expect(t.sent).toHaveLength(1)
    })

    it('goes out once when two runs overlap', async () => {
        const t = setup([planned(1)])
        await Promise.all([release(t), release(t)])
        expect(t.sent).toHaveLength(1)
    })

    it('is out of reach of a later run when this one dies between the claim and the record', async () => {
        const t = setup([planned(1)])
        t.deps.recordSent = async () => { throw new Error('killed') }
        expect(await release(t)).toMatchObject({ sent: 1 })
        expect(t.db.lead(1).review).toMatchObject({ status: 'failed', sendError: 'UNCONFIRMED' })
        // It may have arrived, so it counts for the gap and the three in a row.
        expect(t.db.lead(1).reviewSends).toEqual([{ atMs: now, kind: 'text' }])
        await release(t, now + 8 * H)
        expect(t.sent).toHaveLength(1)
    })

    it('is recorded on a second try when the first write fails, and is not sent again', async () => {
        const t = setup([planned(1)])
        const real = t.deps.recordSent
        t.deps.recordSent = vi.fn(real).mockRejectedValueOnce(new Error(`down ${phoneOf(1)}`))
        expect(await release(t)).toMatchObject({ sent: 1 })
        expect(t.deps.recordSent).toHaveBeenCalledTimes(2)
        expect(t.sent).toHaveLength(1)
        expect(t.db.lead(1).review.status).toBe('sent')
        expect(t.db.lead(1).turns.filter(turn => turn.text === MESSAGE)).toHaveLength(1)
    })

    it('gives up after two tries, without the number in the log', async () => {
        const t = setup([planned(1)])
        t.deps.recordSent = vi.fn(async () => { throw new Error(`down ${phoneOf(1)}`) })
        expect(await release(t)).toMatchObject({ sent: 1 })
        expect(t.deps.recordSent).toHaveBeenCalledTimes(2)
        expect(t.sent).toHaveLength(1)
        expect(console.warn).toHaveBeenCalled()
        expect(JSON.stringify(console.warn.mock.calls)).not.toContain(phoneOf(1))
    })

    it('is held once it is more than three days old, and a plan the owner approved is not', async () => {
        const old = { plannedAtMs: now - 3 * DAY - MIN, createdAtMs: now - 3 * DAY - MIN }
        const t = setup([planned(1, { hoursAgo: 80, review: old }), planned(2, { hoursAgo: 80, review: { ...old, status: 'approved', approvedAtMs: now - H } })])
        expect(await release(t)).toMatchObject({ sent: 1, held: 1, heldReasons: { 'plan-too-old': 1 } })
        expect(t.sent[0].phone).toBe(phoneOf(2))
        expect(t.db.lead(1).review.status).toBe('planned')
    })

    it('counts those three days from its date when it has one', async () => {
        const t = setup([planned(1, { hoursAgo: 200, review: { plannedAtMs: now - 8 * DAY, whenMs: now - H } })])
        expect(await release(t)).toMatchObject({ sent: 1 })
    })

    it('waits for its date, and goes once it has come', async () => {
        const t = setup([planned(1, { review: { whenMs: now + H } })])
        expect(await release(t)).toMatchObject({ sent: 0, waiting: 1 })
        expect(await release(t, now + 8 * H)).toMatchObject({ sent: 1 })
    })

    it('does not go in the run it was written in, but in the next one', async () => {
        const t = setup([planned(1, { review: { plannedAtMs: now } })])
        expect(await release(t)).toMatchObject({ sent: 0, waiting: 1 })
        expect(t.db.lead(1).review.status).toBe('planned')
        expect(await release(t, now + 8 * H)).toMatchObject({ sent: 1 })
    })

    it('gives the owner three hours to stop it', async () => {
        expect(PLAN_LEAD_MS).toBe(3 * H)
        const at = async plannedAtMs => (await release(setup([planned(1, { review: { plannedAtMs } })]))).sent
        expect(await at(now - 20 * MIN)).toBe(0)
        expect(await at(now - 3 * H + 1)).toBe(0)
        expect(await at(now - 3 * H)).toBe(1)
        // The next slot takes the one that was too fresh.
        const t = setup([planned(1, { review: { plannedAtMs: now - 20 * MIN } })])
        expect(await release(t)).toMatchObject({ sent: 0, waiting: 1 })
        expect(await release(t, now + 8 * H)).toMatchObject({ sent: 1 })
    })

    it('waits for the later of its date and the three hours', async () => {
        const t = setup([planned(1, { review: { plannedAtMs: now - 20 * MIN, whenMs: now - MIN } })])
        expect(await release(t)).toMatchObject({ sent: 0, waiting: 1 })
    })

    it('goes at once when its 24 hours close before the next slot', async () => {
        const t = setup([planned(1, { hoursAgo: 20, review: { plannedAtMs: now } })])
        expect(await release(t)).toMatchObject({ sent: 1 })
        expect(t.sent[0].kind).toBe('text')
    })

    it('still waits for a date the review set, whatever the window does', async () => {
        const t = setup([planned(1, { hoursAgo: 20, review: { plannedAtMs: now, whenMs: now + 2 * DAY } })])
        expect(await release(t)).toMatchObject({ sent: 0, waiting: 1 })
    })

    it('sends ten at most, whoever is closest to the end of the window first', async () => {
        const t = setup(Array.from({ length: 13 }, (_unused, i) => planned(i + 1, { hoursAgo: 4 + i })))
        expect(await release(t)).toMatchObject({ sent: REVIEW_LIMITS.perRun })
        expect(t.sent).toHaveLength(10)
        expect(t.sent[0].phone).toBe(phoneOf(13))
        expect(t.db.lead(1).review.status).toBe('planned')
    })

    it('counts failures in the ten', async () => {
        const t = setup(Array.from({ length: 13 }, (_unused, i) => planned(i + 1)))
        t.deps.sendText.mockRejectedValue(refusal('GRAPH_REJECTED', 131026))
        expect(await release(t)).toMatchObject({ sent: 0, failed: 10 })
        expect(t.deps.sendText).toHaveBeenCalledTimes(10)
    })

    it('starts no new send once the run has used its time', async () => {
        let t0 = now
        const t = setup([planned(1), planned(2), planned(3)], {}, { clock: () => t0 })
        t.deps.sendText.mockImplementation(async () => { t0 += 20_000 })
        expect(await release(t)).toMatchObject({ sent: 2, stopped: 'time' })
    })

    it('leaves no phone number in the result or the stamp', async () => {
        const t = setup([planned(1), planned(2, { hoursAgo: 30 })])
        const result = await release(t)
        expect(JSON.stringify(result)).not.toContain('97250111')
        const stamp = t.db.writes.find(write => write.path === 'sales_runtime/lead_review_send')
        expect(stamp.set).toMatchObject({ atMs: now, status: 'ran', sent: 2 })
        expect(JSON.stringify(stamp.set)).not.toContain('97250111')
        expect(Object.values(stamp.set).includes(undefined)).toBe(false)
    })
})

describe('what the claim re-reads', () => {
    // The list says one thing, the document says another by the time of the claim.
    const changed = async (change, over = {}) => {
        const t = setup([planned(1, over)])
        const list = t.deps.listPlans
        t.deps.listPlans = async () => {
            const leads = await list()
            change(t.db.lead(1))
            return leads
        }
        const result = await release(t)
        expect(t.sent).toEqual([])
        return { result, review: t.db.lead(1).review }
    }

    it('cancels the plan of a lead who wrote meanwhile', async () => {
        const { result, review } = await changed(lead => { lead.lastInboundAt = now - MIN })
        expect(result).toMatchObject({ sent: 0, cancelled: 1 })
        expect(review).toMatchObject({ status: 'cancelled', cancelledBy: 'inbound', whenMs: null })
    })

    it.each([
        ['a hold on the lead', lead => { lead.reviewHold = { sinceMs: now } }, 'hold'],
        ['a hold on the review', lead => { lead.review.hold = true }, 'hold'],
        ['a handoff', lead => { lead.stage = 'handoff' }, 'human'],
        ['a human flag', lead => { lead.human = true }, 'human'],
        ['a human pause that ran out', lead => { lead.human = true; lead.humanSince = now - 10 * DAY }, 'human'],
        ['a payment', lead => { lead.paymentVerified = true }, 'blocked:paid'],
        ['a book', lead => { lead.weddingId = 'w1' }, 'blocked:customer'],
        ['a closed lead', lead => { lead.stage = 'closed_lost' }, 'blocked:closed'],
        ['a refusal', lead => { lead.turns.push({ role: 'user', text: 'לא רלוונטי, תודה' }) }, 'blocked:opted-out'],
        ['an opt-out mark', lead => { lead.review.optedOut = true }, 'blocked:opted-out'],
        ['an event that passed', lead => { lead.eventDate = '2026-11-30' }, 'blocked:event-past'],
        ['a message of ours after the plan', lead => { lead.turns.push({ role: 'assistant', text: 'הנה דוגמה', at: now - 5 * MIN }) }, 'we-wrote'],
        ['a message that is gone', lead => { lead.review.message = '' }, 'no-message'],
        ['a stale review', lead => { lead.review.stale = true }, 'no-message'],
    ])('cancels on %s', async (_name, change, by) => {
        const { result, review } = await changed(change)
        expect(result).toMatchObject({ sent: 0, cancelled: 1 })
        expect(review).toMatchObject({ status: 'cancelled', cancelledBy: by })
    })

    it.each(['cancelled', 'none', 'sent', 'failed', 'needs_approval'])('leaves a review alone that is now %s', async status => {
        const { review } = await changed(lead => { lead.review.status = status })
        expect(review.status).toBe(status)
    })

    it('waits when a message went out less than two days ago', async () => {
        const { result, review } = await changed(lead => { lead.reviewSends = [{ atMs: now - DAY, kind: 'text' }] })
        expect(result).toMatchObject({ sent: 0, waiting: 1 })
        expect(review.status).toBe('planned')
    })

    it('waits after three in a row without an answer', async () => {
        const reviewSends = [10, 7, 4].map(days => ({ atMs: now - days * DAY, kind: 'template' }))
        const { result } = await changed(lead => { lead.reviewSends = reviewSends }, { hoursAgo: 20 * 24 })
        expect(result).toMatchObject({ sent: 0, waiting: 1 })
    })

    it('holds a message that no longer passes the checks, and says which', async () => {
        const { result, review } = await changed(lead => { lead.turns.push({ role: 'assistant', text: MESSAGE, at: now - DAY }) })
        expect(result).toMatchObject({ held: 1, heldReasons: { 'checks:repeat': 1 } })
        expect(review).toMatchObject({ status: 'planned', heldReason: 'checks:repeat' })
    })

    it.each([
        ['a price', 'היי, הספר עולה 990 ₪'],
        ['a link', 'היי, הנה https://example.com'],
        ['a discount', 'היי, יש הנחה השבוע'],
    ])('holds %s even if the owner approved it', async (_name, message) => {
        const { result } = await changed(lead => { Object.assign(lead.review, { message, status: 'approved', approvedAtMs: now - H }) })
        expect(result).toMatchObject({ held: 1 })
    })

    it('never sends quarantined text', async () => {
        const { review } = await changed(lead => { Object.assign(lead.review, { message: '', blockedMessage: 'טקסט שנחסם' }) })
        expect(review.status).toBe('cancelled')
    })

    it('sends nothing to a lead that is gone', async () => {
        const t = setup([planned(1)])
        const list = t.deps.listPlans
        t.deps.listPlans = async () => { const leads = await list(); t.db.docs.delete(`sales_leads/${phoneOf(1)}`); return leads }
        expect(await release(t)).toMatchObject({ sent: 0 })
        expect(t.sent).toEqual([])
    })

    it.each([['the owner', '972520000000'], ['a test phone', '972500000900']])('never writes to %s', async (_name, phone) => {
        const t = setup([{ ...planned(1), phone }])
        expect(await release(t)).toMatchObject({ sent: 0, cancelled: 1 })
        expect(t.sent).toEqual([])
    })

    it('spends no transaction on plans that only wait or are already marked as held', async () => {
        const t = setup([
            planned(1, { review: { whenMs: now + DAY } }),
            planned(2, { review: { fallback: true, heldReason: 'fallback' } }),
            planned(3),
        ])
        const claim = vi.spyOn(t.deps, 'claim')
        expect(await release(t)).toMatchObject({ sent: 1, held: 1, waiting: 1 })
        expect(claim).toHaveBeenCalledTimes(1)
    })

    it('goes on to the next lead when one claim breaks', async () => {
        const t = setup([planned(1, { hoursAgo: 6 }), planned(2)])
        const claim = t.deps.claim
        t.deps.claim = async (phone, ...rest) => {
            if (phone === phoneOf(1)) throw new Error('contention')
            return claim(phone, ...rest)
        }
        expect(await release(t)).toMatchObject({ sent: 1, errors: 1 })
        expect(t.sent.map(item => item.phone)).toEqual([phoneOf(2)])
    })
})

describe('old leads', () => {
    const settings = { sinceMs: now - 3 * H }

    it('go to the owner, not out', async () => {
        const t = setup([planned(1)], settings)
        expect(await release(t)).toMatchObject({ sent: 0, needsApproval: 1 })
        expect(t.sent).toEqual([])
        expect(t.db.lead(1).review).toMatchObject({ status: 'needs_approval', message: MESSAGE })
        // And stay there.
        expect(await release(t, now + 8 * H)).toMatchObject({ sent: 0, needsApproval: 0 })
        expect(t.sent).toEqual([])
    })

    it('go to the owner before their date too, so there is time to approve', async () => {
        const t = setup([planned(1, { review: { whenMs: now + 3 * DAY } })], settings)
        expect(await release(t)).toMatchObject({ needsApproval: 1 })
    })

    it('go out once the owner approved', async () => {
        const t = setup([planned(1, { review: { status: 'approved', approvedAtMs: now - H } })], settings)
        expect(await release(t)).toMatchObject({ sent: 1, needsApproval: 0 })
    })

    it('are not sent on approval when they wrote since', async () => {
        const t = setup([planned(1, { review: { status: 'approved', approvedAtMs: now - H, basedOnInboundMs: now - 9 * H } })], settings)
        expect(await release(t)).toMatchObject({ sent: 0, cancelled: 1 })
    })
})

describe('a review written by a fallback provider', () => {
    it('is held by default', async () => {
        const t = setup([planned(1, { review: { fallback: true } })])
        expect(await release(t)).toMatchObject({ sent: 0, held: 1, heldReasons: { fallback: 1 } })
        expect(t.db.lead(1).review).toMatchObject({ status: 'planned', heldReason: 'fallback' })
    })
    it.each([['true', true, 1], ['"true"', 'true', 0], ['1', 1, 0]])('goes only when the setting is exactly true (%s)', async (_name, allowFallback, sent) => {
        const t = setup([planned(1, { review: { fallback: true } })], { allowFallback })
        expect(await release(t)).toMatchObject({ sent })
    })
})

describe('outside the 24 hours', () => {
    const old = over => planned(1, { hoursAgo: 30, ...over })

    it('goes by template, and the first one ends with the way out', async () => {
        const t = setup([old()])
        expect(await release(t)).toMatchObject({ sent: 1 })
        const line = `${MESSAGE} ${OPT_OUT_LINE}`
        expect(OPT_OUT_LINE).toBe('אם זה כבר לא רלוונטי, אפשר לכתוב לי ולא אחזור')
        expect(t.sent).toEqual([{ phone: phoneOf(1), text: line, kind: 'template' }])
        expect(t.sent[0].text).not.toMatch(/[\n\r\t]/)
        // The conversation keeps what the lead really received.
        expect(t.db.lead(1).turns.at(-1).text).toBe(line)
        expect(t.db.lead(1).reviewSends).toEqual([{ atMs: now, kind: 'template' }])
        expect(t.deps.templateStatus).toHaveBeenCalledWith('wt_followup')
    })

    it('does not repeat the way out in the second one', async () => {
        const t = setup([old({ hoursAgo: 100, reviewSends: [{ atMs: now - 3 * DAY, kind: 'template' }] })])
        await release(t)
        expect(t.sent[0].text).toBe(MESSAGE)
    })

    it('still says it when only a message inside the window went before', async () => {
        const t = setup([old({ hoursAgo: 100, reviewSends: [{ atMs: now - 3 * DAY, kind: 'text' }] })])
        await release(t)
        expect(t.sent[0].text.endsWith(OPT_OUT_LINE)).toBe(true)
    })

    it.each(['PENDING', 'REJECTED', 'MISSING', 'UNKNOWN', undefined])('is held when the template is %s, and never becomes plain text', async status => {
        const t = setup([old()], {}, { templateStatus: async () => status })
        expect(await release(t)).toMatchObject({ sent: 0, held: 1 })
        expect(t.sent).toEqual([])
        expect(t.db.lead(1).review.status).toBe('planned')
        expect(t.db.lead(1).review.heldReason).toBe(`template-${String(status || 'UNKNOWN').toLowerCase()}`)
        expect(t.db.lead(1).reviewSends).toBeUndefined()
    })

    it('is held when no test send was recorded', async () => {
        const t = setup([old()], { templateTested: false })
        expect(await release(t)).toMatchObject({ sent: 0, held: 1, heldReasons: { 'template-not-tested': 1 } })
        expect(t.sent).toEqual([])
    })

    it.each(['wt_followup_he', 'wt_daily_digest', undefined])('is held when the configured template is %s, whose variable is not a whole message', async name => {
        const t = setup([old()], {}, { templateName: () => name })
        expect(await release(t)).toMatchObject({ sent: 0, held: 1, heldReasons: { 'template-not-free-text': 1 } })
        expect(t.sent).toEqual([])
    })

    it('holds a line that is too long with the way out on it', async () => {
        const long = `היי, ${'רציתי לבדוק אם נשארה שאלה על הספר '.repeat(7)}`.slice(0, 250).trim()
        const t = setup([old({ review: { message: long } })])
        expect(await release(t)).toMatchObject({ sent: 0, held: 1, heldReasons: { 'checks:multiline-template': 1 } })
    })

    it.each(['שורה ראשונה\nשורה שנייה', 'יש כאן\tרווח', 'יש כאן      רווחים'])('holds a message the template refuses', async message => {
        const t = setup([old({ review: { message } })])
        expect(await release(t)).toMatchObject({ sent: 0, held: 1 })
        expect(t.sent).toEqual([])
    })

    it('asks for the template status once, and a held lead does not stop one inside the window', async () => {
        const t = setup([old(), planned(2, { hoursAgo: 40 }), planned(3)], {}, { templateStatus: vi.fn(async () => 'PENDING') })
        expect(await release(t)).toMatchObject({ sent: 1, held: 2 })
        expect(t.deps.templateStatus).toHaveBeenCalledTimes(1)
    })

    it('does not send plain text in the last minutes of the window', async () => {
        const t = setup([planned(1, { hoursAgo: 24 - 19 / 60 })])
        expect(await release(t)).toMatchObject({ sent: 0, waiting: 1 })
        expect(await release(t, now + 8 * H)).toMatchObject({ sent: 1 })
        expect(t.sent[0].kind).toBe('template')
    })

    it('still sends plain text twenty-one minutes before its end', async () => {
        const t = setup([planned(1, { hoursAgo: 24 - 21 / 60 })])
        expect(await release(t)).toMatchObject({ sent: 1 })
        expect(t.sent[0].kind).toBe('text')
    })
})

describe('a send that is refused', () => {
    it.each([190, 131042, 132001, 130429])('gives the plan back and stops when the account is refused (%s)', async code => {
        const t = setup([planned(1, { hoursAgo: 6, review: { whenMs: now - H } }), planned(2)])
        t.deps.sendText.mockRejectedValue(refusal('GRAPH_REJECTED', code))
        expect(await release(t)).toMatchObject({ sent: 0, failed: 0, stopped: code })
        expect(t.deps.sendText).toHaveBeenCalledTimes(1)
        expect(t.db.lead(1).review).toMatchObject({ status: 'planned', sendError: null, whenMs: now - H })
        expect(t.db.lead(1).reviewSends).toEqual([])
    })

    it('gives an approved plan back as approved', async () => {
        const t = setup([planned(1, { review: { status: 'approved', approvedAtMs: now - H } })])
        t.deps.sendText.mockRejectedValue(refusal('WHATSAPP_NOT_CONFIGURED'))
        expect(await release(t)).toMatchObject({ stopped: 'WHATSAPP_NOT_CONFIGURED' })
        expect(t.db.lead(1).review.status).toBe('approved')
    })

    it('does not undo what the owner did while the send was failing', async () => {
        const t = setup([planned(1)])
        t.deps.sendText.mockImplementation(async () => {
            t.db.lead(1).review.status = 'cancelled'
            throw refusal('GRAPH_REJECTED', 190)
        })
        await release(t)
        expect(t.db.lead(1).review.status).toBe('cancelled')
    })

    it('records a refusal about one person, does not count it as sent, goes on, and never tries again', async () => {
        const t = setup([planned(1, { hoursAgo: 6 }), planned(2)])
        t.deps.sendText.mockRejectedValueOnce(refusal('GRAPH_REJECTED', 131026))
        expect(await release(t)).toMatchObject({ sent: 1, failed: 1 })
        expect(t.db.lead(1).review).toMatchObject({ status: 'failed', sendError: 131026, whenMs: null })
        expect(t.db.lead(1).reviewSends).toEqual([])
        expect(t.db.lead(1).turns).toHaveLength(2)
        await release(t, now + 8 * H)
        expect(t.deps.sendText).toHaveBeenCalledTimes(2)
    })

    it('stops at a hanging provider and keeps the message counted, because it may have arrived', async () => {
        const t = setup([planned(1, { hoursAgo: 6 }), planned(2)])
        t.deps.sendText.mockRejectedValue(refusal('GRAPH_TIMEOUT'))
        expect(await release(t)).toMatchObject({ sent: 0, failed: 1, stopped: 'GRAPH_TIMEOUT' })
        expect(t.deps.sendText).toHaveBeenCalledTimes(1)
        expect(t.db.lead(1).review).toMatchObject({ status: 'failed', sendError: 'GRAPH_TIMEOUT' })
        expect(t.db.lead(1).reviewSends).toHaveLength(1)
    })
})

describe('a run that breaks', () => {
    it('is stamped as failed and lets the error be seen', async () => {
        const t = setup([planned(1)])
        t.deps.listPlans = async () => { throw new Error('down') }
        await expect(release(t)).rejects.toThrow('down')
        expect(t.db.docs.get('sales_runtime/lead_review_send')).toMatchObject({ status: 'failed', atMs: now })
    })
})

describe('the next slot', () => {
    it('matches the cron of the route', () => {
        const { crons } = JSON.parse(readFileSync('vercel.json', 'utf8'))
        const slots = crons.filter(cron => cron.path === '/api/sales-agent/followups')
            .map(cron => cron.schedule.split(' ')).map(([minute, hour]) => ({ hour: Number(hour), minute: Number(minute) }))
        expect(RELEASE_SLOTS_UTC).toEqual(slots)
    })
    it('is the afternoon after the morning, and the next morning after that', () => {
        expect(nextReleaseSlotMs(now)).toBe(Date.parse('2027-02-16T15:30:00Z'))
        expect(nextReleaseSlotMs(Date.parse('2027-02-16T15:30:00Z'))).toBe(Date.parse('2027-02-17T07:30:00Z'))
    })
    it('skips the slots nothing is sent at', () => {
        // Friday morning: the afternoon and Shabbat are closed, so Sunday morning.
        expect(nextReleaseSlotMs(Date.parse('2027-02-19T07:30:00Z'))).toBe(Date.parse('2027-02-21T07:30:00Z'))
    })
})

describe('the second and the third message', () => {
    const due = (lead, atMs) => reviewNeeded(lead, { nowMs: atMs })

    it('after the first, the lead is looked at again exactly two days later', async () => {
        const t = setup([planned(1)])
        await release(t)
        const lead = t.db.lead(1)
        expect(lead.review).toMatchObject({ status: 'sent', whenMs: now + REVIEW_LIMITS.minGapMs })
        expect(due(lead, now + 2 * DAY - 1)).toBe(false)
        expect(due(lead, now + 2 * DAY)).toBe(true)
    })

    it('after the second as well', async () => {
        const t = setup([planned(1, { hoursAgo: 100, reviewSends: [{ atMs: now - 3 * DAY, kind: 'text' }] })])
        expect(await release(t)).toMatchObject({ sent: 1 })
        expect(t.db.lead(1).review.whenMs).toBe(now + 2 * DAY)
    })

    it('after the third, never', async () => {
        const reviewSends = [6, 3].map(days => ({ atMs: now - days * DAY, kind: 'template' }))
        const t = setup([planned(1, { hoursAgo: 8 * 24, reviewSends })])
        expect(await release(t)).toMatchObject({ sent: 1 })
        const lead = t.db.lead(1)
        expect(lead.review).toMatchObject({ status: 'sent', whenMs: null })
        expect(due(lead, now + 60 * DAY)).toBe(false)
    })

    it('counts only what went out since the lead last wrote', async () => {
        const reviewSends = [9, 7, 5].map(days => ({ atMs: now - days * DAY, kind: 'template' }))
        const t = setup([planned(1, { reviewSends })])
        await release(t)
        expect(t.db.lead(1).review.whenMs).toBe(now + 2 * DAY)
    })

    it('sets no date for a lead who wrote while the message was leaving', async () => {
        const t = setup([planned(1)])
        t.deps.sendText.mockImplementation(async () => { t.db.lead(1).lastInboundAt = now + 1000 })
        expect(await release(t)).toMatchObject({ sent: 1 })
        expect(t.db.lead(1).review).toMatchObject({ status: 'sent', whenMs: null })
    })
})

describe('a refusal is kept', () => {
    const no = 'לא רלוונטי, תודה'

    it('when the claim meets one that was not recorded', async () => {
        const lead = planned(1)
        lead.turns.push({ role: 'user', text: no })
        const t = setup([lead])
        expect(await release(t)).toMatchObject({ sent: 0, cancelled: 1 })
        expect(t.db.lead(1).reviewOptedOutAtMs).toBe(now)
    })

    it('also when the plan is cancelled because the lead wrote', async () => {
        const lead = planned(1, { review: { basedOnInboundMs: now - 9 * H } })
        lead.turns.push({ role: 'user', text: no })
        const t = setup([lead])
        await release(t)
        expect(t.db.lead(1)).toMatchObject({ reviewOptedOutAtMs: now, review: { cancelledBy: 'inbound' } })
    })

    it('and keeps its first time', async () => {
        const lead = planned(1, { reviewOptedOutAtMs: now - DAY })
        lead.turns.push({ role: 'user', text: no })
        const t = setup([lead])
        await release(t)
        expect(t.db.lead(1).reviewOptedOutAtMs).toBe(now - DAY)
    })

    it('and a later thank you does not lift it, even with an approved plan', async () => {
        const lead = planned(1, { reviewOptedOutAtMs: now - DAY, review: { status: 'approved', approvedAtMs: now - H } })
        lead.turns.push({ role: 'user', text: no }, { role: 'user', text: 'תודה רבה' })
        const t = setup([lead])
        expect(await release(t)).toMatchObject({ sent: 0, cancelled: 1 })
        expect(t.sent).toEqual([])
        expect(reviewBlock({ ...lead }, { nowMs: now })).toBe('opted-out')
    })

    it('from the message itself when the lead writes it, touching only that field', async () => {
        const lead = planned(1)
        const db = fakeDb([lead])
        expect(await recordOptOutOnInbound(phoneOf(1), lead, no, { db, nowMs: now })).toBe(true)
        expect(db.writes).toEqual([{ path: `sales_leads/${phoneOf(1)}`, patch: { reviewOptedOutAtMs: now } }])
    })

    it.each(['לא', 'no', 'די', 'לא תודה', 'no thanks'])('but not a soft one (%s): it stops the plan and marks nothing', async text => {
        const lead = planned(1)
        lead.turns.push({ role: 'user', text })
        const t = setup([lead])
        expect(await release(t)).toMatchObject({ sent: 0, cancelled: 1 })
        expect(t.db.lead(1).review.cancelledBy).toBe('blocked:opted-out')
        expect(t.db.lead(1)).not.toHaveProperty('reviewOptedOutAtMs')
    })

    it.each(['לא', 'no', 'די', 'לא תודה', 'no thanks', 'תודה', 'לא יודע, צריך לחשוב', '', undefined])('and nothing is written for %s', async text => {
        const lead = planned(1)
        const db = fakeDb([lead])
        expect(await recordOptOutOnInbound(phoneOf(1), lead, text, { db, nowMs: now })).toBe(false)
        expect(db.writes).toEqual([])
    })

    it('is written blind, without a transaction, so it cannot meet the turns the bot is writing', async () => {
        const lead = planned(1)
        const db = fakeDb([lead])
        db.runTransaction = vi.fn()
        await recordOptOutOnInbound(phoneOf(1), lead, no, { db, nowMs: now })
        expect(db.runTransaction).not.toHaveBeenCalled()
        expect(db.lead(1).reviewOptedOutAtMs).toBe(now)
    })

    it('is written once, and never creates a lead', async () => {
        const db = fakeDb([planned(1)])
        expect(await recordOptOutOnInbound(phoneOf(1), { ...planned(1), reviewOptedOutAtMs: now - DAY }, no, { db, nowMs: now })).toBe(false)
        // What getLead returns for a number with no document.
        expect(await recordOptOutOnInbound(phoneOf(2), { phone: phoneOf(2), isNew: true, turns: [] }, no, { db, nowMs: now })).toBe(false)
        expect(db.writes).toEqual([])
        expect(db.lead(2)).toBeUndefined()
    })
})

describe('decideRelease', () => {
    it('has no send without an approved template even if nobody read its status', () => {
        const verdict = decideRelease(planned(1, { hoursAgo: 30 }), { nowMs: now, settings: LIVE, templateName: 'wt_followup' })
        expect(verdict).toMatchObject({ action: 'hold', reason: 'template-unknown' })
    })
})

describe('a lead who writes', () => {
    const cancel = (db, lead) => cancelPlanOnInbound(phoneOf(1), lead, { db, nowMs: now })

    it.each(['planned', 'approved', 'needs_approval'])('cancels a review that is %s', async status => {
        const lead = planned(1, { review: { status, whenMs: now + DAY } })
        const db = fakeDb([lead])
        expect(await cancel(db, lead)).toBe(true)
        expect(db.lead(1).review).toMatchObject({ status: 'cancelled', cancelledBy: 'inbound', cancelledAtMs: now, whenMs: null })
        expect(Object.keys(db.writes[0].patch).every(key => key.startsWith('review.'))).toBe(true)
    })

    it.each(['none', 'sent', 'failed', 'cancelled', undefined])('touches nothing when the review is %s', async status => {
        const lead = planned(1, { review: { status } })
        const db = fakeDb([lead])
        expect(await cancel(db, lead)).toBe(false)
        expect(db.writes).toEqual([])
    })

    it('does not overwrite a message that was claimed a moment ago', async () => {
        const db = fakeDb([planned(1, { review: { status: 'sent' } })])
        expect(await cancel(db, planned(1))).toBe(false)
        expect(db.lead(1).review.status).toBe('sent')
    })

    it.each([null, undefined, {}])('is quiet for a lead with no review (%s)', async lead => {
        expect(await cancel(fakeDb([]), lead)).toBe(false)
    })
})

describe('a lead who owns a book by phone only', () => {
    // A book by phone, with no weddingId on the lead; paid, so its owner is a customer.
    const book = { ownerPhone: '050-111-0001', amountPaid: 690 }

    it('never gets the message, and its plan is cancelled for good', async () => {
        const t = setup([planned(1), planned(2)], {}, {}, [book])
        expect(await release(t)).toMatchObject({ sent: 1, cancelled: 1 })
        expect(t.sent.map(item => item.phone)).toEqual([phoneOf(2)])
        expect(t.db.lead(1).review).toMatchObject({ status: 'cancelled', cancelledBy: 'blocked:customer-linked' })
    })

    it('gets it when the book is open: opened free, nothing paid', async () => {
        const open = { ownerPhone: '050-111-0001', createdVia: 'self_serve', weddingDate: '2027-04-01' }
        const t = setup([planned(1)], {}, {}, [open])
        expect(await release(t)).toMatchObject({ sent: 1, cancelled: 0 })
        // Another book of the same phone that was paid, or an event that has passed, and it is a customer again.
        for (const books of [[open, book], [{ ...open, weddingDate: '2027-02-15' }]]) {
            const other = setup([planned(1)], {}, {}, books)
            expect(await release(other)).toMatchObject({ sent: 0, cancelled: 1 })
            expect(other.db.lead(1).review.cancelledBy).toBe('blocked:customer-linked')
        }
    })

    it('does not read the books when there is no plan to release', async () => {
        const readBookPhones = vi.fn(async () => new Set())
        const t = setup([], {}, { readBookPhones })
        expect(await release(t)).toMatchObject({ status: 'ran', sent: 0 })
        expect(readBookPhones).not.toHaveBeenCalled()
    })

    it('stops the whole run when the books cannot be read, and sends nothing', async () => {
        const t = setup([planned(1)], {}, { readBookPhones: async () => { throw new Error('unavailable') } })
        expect(await release(t)).toMatchObject({ status: 'books-unreadable', sent: 0 })
        expect(t.sent).toEqual([])
        expect(t.db.lead(1).review.status).toBe('planned')
    })

    it('is told apart in decideRelease too', () => {
        const settings = { ...LIVE }
        const decision = decideRelease(planned(1), { nowMs: now, settings, ownerPhone: '972520000000', bookPhones: new Set([phoneOf(1)]), templateName: 'wt_followup', templateStatus: 'APPROVED' })
        expect(decision).toEqual({ action: 'cancel', reason: 'blocked:customer-linked' })
    })
})

describe('a lead who asked to be written to later', () => {
    const day = ms => new Date(ms).toISOString().slice(0, 10)

    it.each(['customerCallbackAt', 'callbackPromised'])('waits while %s is after today, an approved plan too', async field => {
        const review = { status: 'approved', approvedAtMs: now - H }
        const t = setup([planned(1, { [field]: day(now + 40 * DAY), customerDeferred: true }), planned(2, { [field]: day(now + DAY), review })])
        expect(await release(t)).toMatchObject({ sent: 0, waiting: 2 })
        expect(t.sent).toEqual([])
    })

    it('goes on the day itself', async () => {
        const t = setup([planned(1, { customerCallbackAt: day(now), customerDeferred: true })])
        expect(await release(t)).toMatchObject({ sent: 1 })
    })

    it('waits on a day it cannot read', async () => {
        const t = setup([planned(1, { customerCallbackAt: 'אחרי החגים' })])
        expect(await release(t)).toMatchObject({ sent: 0, waiting: 1 })
    })

    it('goes to the owner when "later" came with no day at all, and out only with his yes', async () => {
        const t = setup([planned(1, { customerDeferred: true }), planned(2, { customerDeferred: true, review: { status: 'approved', approvedAtMs: now - H } })])
        expect(await release(t)).toMatchObject({ sent: 1, needsApproval: 1 })
        expect(t.sent[0].phone).toBe(phoneOf(2))
    })
})

describe('the first plan after the owner let a lead go', () => {
    it('goes to the owner, and the ones after a message went out do not', async () => {
        const reviewReleasedAtMs = now - 5 * DAY
        const t = setup([
            planned(1, { hoursAgo: 200, reviewReleasedAtMs }),
            planned(2, { hoursAgo: 200, reviewReleasedAtMs, reviewSends: [{ atMs: now - 4 * DAY, kind: 'template' }] }),
            planned(3, { hoursAgo: 200, reviewReleasedAtMs, reviewSends: [{ atMs: now - 6 * DAY, kind: 'template' }] }),
        ])
        expect(await release(t)).toMatchObject({ sent: 1, needsApproval: 2 })
        expect(t.sent[0].phone).toBe(phoneOf(2))
    })
})

describe('a plan the owner approved', () => {
    const approved = (over = {}, lead = {}) => planned(1, { hoursAgo: 200, review: { status: 'approved', plannedAtMs: now - 5 * DAY, approvedAtMs: now - H, ...over }, ...lead })
    const turns = at => ({ turns: [{ role: 'user', text: 'שלום', at: now - 200 * H }, { role: 'assistant', text: 'הנה דוגמה', at }] })

    it('is cancelled by something of ours that arrived after his yes, and not by what he had already seen', async () => {
        const after = setup([approved({}, turns(now - 5 * MIN))])
        expect(await release(after)).toMatchObject({ sent: 0, cancelled: 1 })
        expect(after.db.lead(1).review).toMatchObject({ status: 'cancelled', cancelledBy: 'we-wrote' })
        expect(await release(setup([approved({}, turns(now - 2 * H))]))).toMatchObject({ sent: 1 })
    })

    it.each([
        ['more than three days ago', now - 3 * DAY - MIN],
        ['at a time nobody wrote down', undefined],
    ])('is not sent when he approved it %s', async (_name, approvedAtMs) => {
        const t = setup([approved({ approvedAtMs })])
        expect(await release(t)).toMatchObject({ sent: 0, held: 1, heldReasons: { 'plan-too-old': 1 } })
    })

    it('waits for its date and still goes out on it, six days after his yes', async () => {
        const when = now + 6 * DAY
        const t = setup([approved({ approvedAtMs: now, whenMs: when })])
        expect(await release(t)).toMatchObject({ sent: 0, waiting: 1 })
        expect(await release(t, when)).toMatchObject({ sent: 1, held: 0 })
    })

    it('waits for the day the lead named and still goes out on it', async () => {
        const day = new Date(now + 8 * DAY).toISOString().slice(0, 10)
        const t = setup([approved({ approvedAtMs: now }, { customerCallbackAt: day, customerDeferred: true })])
        expect(await release(t)).toMatchObject({ sent: 0, waiting: 1 })
        expect(await release(t, now + 8 * DAY)).toMatchObject({ sent: 1, held: 0 })
    })

    it('goes out even when a fallback provider wrote it: he read the words', async () => {
        const t = setup([approved({ fallback: true })])
        expect(await release(t)).toMatchObject({ sent: 1, held: 0 })
    })
})

describe('a plan cancelled because we wrote', () => {
    it('leaves the lead a date two days ahead, so it is looked at again', async () => {
        const t = setup([planned(1, { hoursAgo: 40, turns: [{ role: 'user', text: 'שלום' }, { role: 'assistant', text: 'הנה דוגמה', at: now - 5 * MIN }] })])
        expect(await release(t)).toMatchObject({ cancelled: 1 })
        const lead = { ...t.db.lead(1), phone: phoneOf(1) }
        expect(lead.review).toMatchObject({ cancelledBy: 'we-wrote', whenMs: now + REVIEW_LIMITS.minGapMs })
        expect(reviewNeeded(lead, { nowMs: now + 2 * DAY - 1 })).toBe(false)
        expect(reviewNeeded(lead, { nowMs: now + 2 * DAY })).toBe(true)
    })
})

describe('a missing list of book owners', () => {
    it.each([['no reader at all', undefined], ['a reader that answers nothing', async () => undefined]])('sends nothing with %s', async (_name, readBookPhones) => {
        const t = setup([planned(1)], {}, { readBookPhones })
        expect(await release(t)).toMatchObject({ status: 'books-unreadable', sent: 0 })
        expect(t.sent).toEqual([])
    })
})

describe('a lead somebody has ever answered by hand', () => {
    it.each([
        ['a minute ago', now - MIN], ['a week ago', now - 7 * DAY], ['two years ago', now - 730 * DAY],
        ['at a time in another shape', { _seconds: (now - 400 * DAY) / 1000 }],
    ])('gets nothing from the release, planned or approved: %s', async (_name, humanSince) => {
        const approved = { review: { status: 'approved', approvedAtMs: now - H } }
        // `human: false`: the 48 hours are long over, and the chat is still a person's.
        const t = setup([planned(1, { humanSince, human: false }), planned(2, { humanSince, human: false, ...approved }), planned(3, { humanSince, hoursAgo: 30 })])
        expect(await release(t)).toMatchObject({ sent: 0, cancelled: 3 })
        expect(t.sent).toEqual([])
        expect(t.db.lead(1).review).toMatchObject({ status: 'cancelled', cancelledBy: 'human' })
    })
})
