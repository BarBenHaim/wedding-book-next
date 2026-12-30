// Sending the one follow-up: off until switched on, once per lead, and a broken
// WhatsApp account must not use up anybody's one chance.
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/firebaseAdmin', () => ({ adminDb: {} }))

import { createNudgeStore, runLeadNudges, sendNudgePreview } from '@/lib/salesAgent/leadNudge'
// 22.12.2026: the free book is switched off in production (catalog.startsFree). This file covers it switched on.
process.env.WT_FREE_BOOK = 'on'

const H = 3600 * 1000
// Tuesday 09:30 in Israel.
const now = Date.parse('2026-12-01T09:30:00+02:00')

const quiet = (phone, hoursAgo, over = {}) => ({
    phone,
    createdAt: now - (hoursAgo + 1) * H,
    lastInboundAt: now - hoursAgo * H,
    stage: 'offer_sent',
    turns: [{ role: 'user', text: 'כמה זה עולה' }, { role: 'assistant', text: '990 ₪, היום 190 ₪' }],
    ...over,
})

function fakeDeps({ leads = [], settings = { enabled: true, sinceMs: now - 48 * H }, agentOn = true } = {}) {
    const byPhone = new Map(leads.map(l => [l.phone, { ...l }]))
    const sent = []
    return {
        sent, byPhone, stamps: [],
        ownerPhone: '972520000000',
        readSwitch: vi.fn(async () => settings),
        agentEnabled: vi.fn(async () => agentOn),
        listRecent: vi.fn(async () => [...byPhone.values()].map(l => ({ ...l }))),
        claim: vi.fn(async (phone, mark, stillDue) => {
            const current = byPhone.get(phone)
            if (!stillDue({ ...current })) return false
            current.nudge = mark
            return true
        }),
        release: vi.fn(async phone => { delete byPhone.get(phone).nudge }),
        send: vi.fn(async (phone, text) => { sent.push({ phone, text }); return { providerMessageId: 'wamid.1' } }),
        recordSent: vi.fn(async () => {}),
        recordFailed: vi.fn(async () => {}),
        stamp: vi.fn(async () => {}),
    }
}
const run = (deps, over = {}) => runLeadNudges({ nowMs: now, deps, ...over })
const refusal = (errorCode, providerCode) => Object.assign(new Error('refused'), { errorCode, providerCode })

beforeEach(() => vi.spyOn(console, 'warn').mockImplementation(() => {}))

describe('the switch', () => {
    it.each([
        ['there is no setting', { enabled: false, sinceMs: 0 }],
        ['it is off', { enabled: false, sinceMs: now - H }],
        ['it has no start date', { enabled: true, sinceMs: 0 }],
    ])('sends nothing and reads no lead when %s', async (_name, settings) => {
        const deps = fakeDeps({ leads: [quiet('972501111111', 4)], settings })
        expect(await run(deps)).toMatchObject({ status: 'off', sent: 0 })
        expect(deps.listRecent).not.toHaveBeenCalled()
        expect(deps.send).not.toHaveBeenCalled()
        // Stamped all the same: "the cron ran and the switch was off" is not "the cron never ran".
        expect(deps.stamp).toHaveBeenCalledWith(expect.objectContaining({ status: 'off', atMs: now }))
    })
    it('sends nothing while the bot itself is off', async () => {
        const deps = fakeDeps({ leads: [quiet('972501111111', 4)], agentOn: false })
        expect(await run(deps)).toMatchObject({ status: 'agent-off', sent: 0 })
        expect(deps.send).not.toHaveBeenCalled()
        expect(deps.stamp).toHaveBeenCalledWith(expect.objectContaining({ status: 'agent-off' }))
    })
    it.each(['2026-12-01T08:30:00+02:00', '2026-12-01T21:30:00+02:00', '2026-12-05T11:00:00+02:00'])(
        'sends nothing at a bad hour (%s)', async at => {
            const deps = fakeDeps({ leads: [quiet('972501111111', 4)] })
            expect(await runLeadNudges({ nowMs: Date.parse(at), deps })).toMatchObject({ status: 'quiet-hours', sent: 0 })
            expect(deps.send).not.toHaveBeenCalled()
            expect(deps.stamp).toHaveBeenCalledWith(expect.objectContaining({ status: 'quiet-hours' }))
        })
    it('stamps a run that broke, and lets the failure be seen', async () => {
        const deps = fakeDeps()
        deps.listRecent.mockRejectedValue(new Error('down'))
        await expect(run(deps)).rejects.toThrow('down')
        expect(deps.stamp).toHaveBeenCalledWith(expect.objectContaining({ status: 'failed', atMs: now }))
    })
})

describe('a run', () => {
    it('sends once to each quiet lead, the one closest to the window first', async () => {
        const deps = fakeDeps({ leads: [quiet('972501111111', 4), quiet('972502222222', 20), quiet('972503333333', 1)] })
        expect(await run(deps)).toMatchObject({ status: 'ran', due: 2, sent: 2, failed: 0 })
        expect(deps.sent.map(s => s.phone)).toEqual(['972502222222', '972501111111'])
        expect(deps.recordSent).toHaveBeenCalledWith('972501111111', expect.objectContaining({
            variant: 'free_book', atMs: now, text: expect.stringContaining('app.weddingtales.co.il/start'),
        }))
        expect(await run(deps)).toMatchObject({ sent: 0 })
        expect(deps.send).toHaveBeenCalledTimes(2)
    })
    it('looks only at leads who wrote inside the window', async () => {
        const deps = fakeDeps()
        await run(deps)
        expect(deps.listRecent).toHaveBeenCalledWith(now - 23 * H)
    })
    it('skips a lead who changed between the list and the send', async () => {
        const deps = fakeDeps({ leads: [quiet('972501111111', 4)] })
        deps.listRecent.mockImplementation(async () => {
            const list = [...deps.byPhone.values()].map(l => ({ ...l }))
            deps.byPhone.get('972501111111').human = true
            return list
        })
        expect(await run(deps)).toMatchObject({ due: 1, sent: 0 })
        expect(deps.send).not.toHaveBeenCalled()
    })
    it('sends at most ten', async () => {
        const deps = fakeDeps({ leads: Array.from({ length: 14 }, (_, i) => quiet(`9725011111${10 + i}`, 4)) })
        expect(await run(deps)).toMatchObject({ due: 14, sent: 10 })
    })
    it('gives the chance back and stops when the account is refused', async () => {
        const deps = fakeDeps({ leads: [quiet('972501111111', 6), quiet('972502222222', 5)] })
        deps.send.mockRejectedValue(refusal('GRAPH_REJECTED', 190))
        expect(await run(deps)).toMatchObject({ status: 'ran', sent: 0, stopped: 190 })
        expect(deps.send).toHaveBeenCalledTimes(1)
        expect(deps.release).toHaveBeenCalledWith('972501111111')
        expect(deps.recordFailed).not.toHaveBeenCalled()
    })
    it('keeps the mark and stops when the send may have gone through', async () => {
        const deps = fakeDeps({ leads: [quiet('972501111111', 6), quiet('972502222222', 5)] })
        deps.send.mockRejectedValue(refusal('GRAPH_TIMEOUT'))
        expect(await run(deps)).toMatchObject({ sent: 0, failed: 1, stopped: 'GRAPH_TIMEOUT' })
        expect(deps.release).not.toHaveBeenCalled()
        expect(deps.send).toHaveBeenCalledTimes(1)
    })
    it('marks a refusal about one person and goes on', async () => {
        const deps = fakeDeps({ leads: [quiet('972501111111', 6), quiet('972502222222', 5)] })
        deps.send.mockRejectedValueOnce(refusal('GRAPH_REJECTED', 131026))
        expect(await run(deps)).toMatchObject({ sent: 1, failed: 1 })
        expect(deps.recordFailed).toHaveBeenCalledWith('972501111111', expect.objectContaining({ errorCode: 131026 }))
    })
    it('counts a message that left even when writing it down fails', async () => {
        const deps = fakeDeps({ leads: [quiet('972501111111', 6)] })
        deps.recordSent.mockRejectedValue(new Error('down'))
        expect(await run(deps)).toMatchObject({ sent: 1, failed: 0 })
        expect(deps.release).not.toHaveBeenCalled()
    })
    it('stamps what happened', async () => {
        const deps = fakeDeps({ leads: [quiet('972501111111', 6)] })
        await run(deps)
        expect(deps.stamp).toHaveBeenCalledWith(expect.objectContaining({ status: 'ran', sent: 1, atMs: now }))
    })
})

describe('a dry run', () => {
    it('shows who would get what, writes and sends nothing, and hides the numbers', async () => {
        const deps = fakeDeps({ leads: [quiet('972501111111', 4)], settings: { enabled: false, sinceMs: 0 } })
        const result = await runLeadNudges({ nowMs: Date.parse('2026-12-01T22:00:00+02:00'), dry: true, deps: {
            ...deps,
            listRecent: async () => [quiet('972501111111', 4, { lastInboundAt: Date.parse('2026-12-01T17:00:00+02:00'), createdAt: Date.parse('2026-12-01T16:00:00+02:00') })],
        } })
        expect(result).toMatchObject({ status: 'dry', due: 1, sent: 0 })
        expect(result.items).toEqual([{ tail: '1111', variant: 'free_book', text: expect.stringContaining('app.weddingtales.co.il/start') }])
        expect(JSON.stringify(result)).not.toContain('972501111111')
        for (const write of [deps.claim, deps.send, deps.recordSent, deps.stamp]) expect(write).not.toHaveBeenCalled()
    })
})

describe('the owner preview', () => {
    it('sends every wording the same way a lead would get it', async () => {
        const send = vi.fn(async () => ({ providerMessageId: 'wamid.1' }))
        expect(await sendNudgePreview('972520000000', { send })).toEqual({ ok: true })
        expect(send.mock.calls.map(c => c[0])).toEqual(Array(4).fill('972520000000'))
        expect(send.mock.calls[0][1]).toContain('הספקתם לפתוח')
        expect(send.mock.calls[2][1]).toContain('https://weddingtales.co.il/album/#price')
        expect(send.mock.calls[3][1]).toContain('/demo')
    })
    it('reports why a send failed', async () => {
        const send = vi.fn(async () => { throw refusal('GRAPH_REJECTED', 190) })
        expect(await sendNudgePreview('972520000000', { send })).toEqual({ ok: false, code: 190 })
    })
})

describe('the store', () => {
    function fakeDb(docs) {
        const writes = []
        const ref = path => ({
            path,
            get: async () => ({ exists: path in docs, data: () => docs[path] }),
            set: async (data, options) => { writes.push({ path, data, options }) },
            update: async data => { writes.push({ path, data, update: true }) },
        })
        const db = {
            writes,
            collection: name => ({
                doc: id => ref(`${name}/${id}`),
                where: (field, op, value) => ({
                    get: async () => {
                        db.query = { name, field, op, value }
                        return { docs: Object.entries(docs).filter(([p]) => p.startsWith(`${name}/`)).map(([p, data]) => ({ id: p.split('/')[1], data: () => data })) }
                    },
                }),
            }),
            runTransaction: async fn => fn({ get: r => r.get(), set: (r, data, options) => r.set(data, options) }),
        }
        return db
    }

    it('reads the switch as off when there is no document', async () => {
        expect(await createNudgeStore(fakeDb({})).readSwitch()).toEqual({ enabled: false, sinceMs: 0 })
    })
    it('reads the switch', async () => {
        const db = fakeDb({ 'admin_settings/leadNudge': { enabled: true, sinceMs: 5 } })
        expect(await createNudgeStore(db).readSwitch()).toEqual({ enabled: true, sinceMs: 5 })
    })
    it('lists leads by their last message and names each by its phone', async () => {
        const db = fakeDb({ 'sales_leads/972501111111': { stage: 'engaged' } })
        expect(await createNudgeStore(db).listRecent(1000)).toEqual([{ stage: 'engaged', phone: '972501111111' }])
        expect(db.query).toMatchObject({ name: 'sales_leads', field: 'lastInboundAt', op: '>=' })
        expect(db.query.value.getTime()).toBe(1000)
    })
    it('claims only a lead that is still due, judged on what is stored now', async () => {
        const db = fakeDb({ 'sales_leads/972501111111': { human: true } })
        const store = createNudgeStore(db)
        expect(await store.claim('972501111111', { status: 'sending' }, l => !l.human)).toBe(false)
        expect(db.writes).toEqual([])
        expect(await store.claim('972501111111', { status: 'sending' }, l => l.phone === '972501111111')).toBe(true)
        expect(db.writes).toEqual([{ path: 'sales_leads/972501111111', data: { nudge: { status: 'sending' } }, options: { merge: true } }])
    })
    it('adds what was said to the conversation and touches nothing else', async () => {
        const db = fakeDb({})
        await createNudgeStore(db).recordSent('972501111111', { variant: 'priced', text: 'שלום', atMs: 7 })
        const { data, options } = db.writes[0]
        expect(options).toEqual({ merge: true })
        expect(data.nudge).toEqual({ status: 'sent', variant: 'priced', atMs: 7 })
        // No "link sent" mark: a lead who then asks to order is simply sent the link again.
        expect(Object.keys(data).sort()).toEqual(['lastMessageAt', 'nudge', 'turns', 'updatedAt'])
    })
})

describe('a lead the new reviews know more about', () => {
    it.each([
        ['is held', { reviewHold: { sinceMs: now - H } }],
        ['refused for good', { reviewOptedOutAtMs: now - H }],
        ['already heard from the reviews', { reviewSends: [{ atMs: now - 30 * H, kind: 'text' }] }],
    ])('gets nothing when the claim finds it %s', async (_name, change) => {
        const deps = fakeDeps({ leads: [quiet('972501111111', 4)] })
        const claim = deps.claim
        deps.claim = async (phone, ...rest) => { Object.assign(deps.byPhone.get(phone), change); return claim(phone, ...rest) }
        expect(await run(deps)).toMatchObject({ sent: 0 })
        expect(deps.send).not.toHaveBeenCalled()
    })
})
