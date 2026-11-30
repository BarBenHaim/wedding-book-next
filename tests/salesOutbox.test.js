// A package the owner approved in the chat with Claude (30.11.2026): pictures and
// words go to one lead through the bot's own sender, join the conversation so the
// bot can carry it on, and can never go twice.
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('firebase-admin/firestore', () => ({
    FieldValue: {
        arrayUnion: (...values) => ({ union: values }),
        arrayRemove: (...values) => ({ remove: values }),
        serverTimestamp: () => 'now',
    },
}))
vi.mock('@/lib/firebaseAdmin', () => ({ adminDb: {}, adminStorage: {} }))

import { deliverOutbox, outboxParts } from '@/lib/salesAgent/outbox'
import { sampleId } from '@/lib/salesAgent/designSamples'

const H = 3600 * 1000
const now = Date.parse('2026-11-30T22:00:00+02:00')
const phone = '972501117977'
const item = (over = {}) => ({
    phone, status: 'approved', approvedAtMs: now - 60_000,
    images: [{ path: 'design-samples/x/out-1.jpg', label: 'הדייג המוזהב' }, { path: 'design-samples/x/out-2.jpg', label: 'כחול וזהב' }],
    text: 'איזו הכי אהבתם?',
    ...over,
})
const lead = (over = {}) => ({ stage: 'engaged', lastInboundAt: { toMillis: () => now - H }, designSample: { status: 'received' }, ...over })

// Just enough of Firestore: documents, merge writes and a transaction.
function fakeDb(docs) {
    const writes = []
    const ref = path => ({
        path,
        get: async () => ({ exists: path in docs, data: () => docs[path] }),
        set: async (data, options) => {
            writes.push({ path, data, options })
            docs[path] = { ...docs[path], ...data }
        },
    })
    return {
        writes, docs,
        collection: name => ({ doc: id => ref(`${name}/${id}`) }),
        runTransaction: async fn => fn({ get: r => r.get(), set: (r, data, options) => r.set(data, options) }),
    }
}
const world = ({ box = item(), who = lead(), sample = { status: 'pending' } } = {}) => fakeDb({
    'sales_outbox/abc12345': box,
    ...(who ? { [`sales_leads/${phone}`]: who } : {}),
    ...(sample ? { [`sales_design_samples/${sampleId(phone)}`]: sample } : {}),
})
function tools(over = {}) {
    const sent = []
    return {
        sent,
        sign: vi.fn(async path => `https://signed.test/${path}`),
        sendImage: vi.fn(async (to, url, caption) => { sent.push({ to, url, caption }) }),
        sendText: vi.fn(async (to, text) => { sent.push({ to, text }) }),
        nowMs: now,
        ...over,
    }
}
const leadWrites = db => db.writes.filter(w => w.path === `sales_leads/${phone}`).map(w => w.data)
const refusal = (errorCode, providerCode) => Object.assign(new Error('refused'), { errorCode, providerCode })

beforeEach(() => vi.spyOn(console, 'warn').mockImplementation(() => {}))

describe('sending an approved package', () => {
    // Each picture carries its name: the words ask by name, and arrival order is not promised.
    it('sends the named pictures in order and then the words, to the number on the package', async () => {
        const db = world()
        const t = tools()
        expect(await deliverOutbox('abc12345', { db, ...t })).toEqual({ status: 'sent', sent: 3, total: 3 })
        expect(t.sent).toEqual([
            { to: phone, url: 'https://signed.test/design-samples/x/out-1.jpg', caption: 'הדייג המוזהב' },
            { to: phone, url: 'https://signed.test/design-samples/x/out-2.jpg', caption: 'כחול וזהב' },
            { to: phone, text: 'איזו הכי אהבתם?' },
        ])
        expect(db.docs['sales_outbox/abc12345']).toMatchObject({ status: 'sent', sentAtMs: now, sentParts: 3 })
    })

    it('puts what was said into the conversation before the first send, so the bot knows it', async () => {
        const db = world()
        const t = tools()
        let written
        t.sendImage.mockImplementationOnce(async () => { written = leadWrites(db)[0] })
        await deliverOutbox('abc12345', { db, ...t })
        expect(written.turns.union).toEqual([
            { role: 'assistant', text: '[תמונה ששלחנו: הדייג המוזהב]', at: now },
            { role: 'assistant', text: '[תמונה ששלחנו: כחול וזהב]', at: now + 1 },
            { role: 'assistant', text: 'איזו הכי אהבתם?', at: now + 2 },
        ])
        expect(written).toMatchObject({ lastOutboundMediaAt: now, lastOutboundMediaKind: 'image' })
    })

    it('closes the waiting sample', async () => {
        const db = world()
        await deliverOutbox('abc12345', { db, ...tools() })
        expect(leadWrites(db).at(-1)).toMatchObject({ designSample: { status: 'sent' } })
        expect(db.docs[`sales_design_samples/${sampleId(phone)}`]).toMatchObject({ status: 'sent', sentAt: now })
    })

    it('works for words only, with no sample at all', async () => {
        const db = world({ box: item({ images: [] }), who: lead({ designSample: undefined }), sample: null })
        const t = tools()
        expect(await deliverOutbox('abc12345', { db, ...t })).toMatchObject({ status: 'sent', sent: 1, total: 1 })
        expect(leadWrites(db)[0]).not.toHaveProperty('lastOutboundMediaAt')
        expect(db.writes.some(w => w.path.startsWith('sales_design_samples/'))).toBe(false)
    })

    it('never sends twice', async () => {
        const db = world()
        const t = tools()
        await deliverOutbox('abc12345', { db, ...t })
        await expect(deliverOutbox('abc12345', { db, ...t })).rejects.toMatchObject({ code: 'NOT_APPROVED' })
        expect(t.sent).toHaveLength(3)
    })

    it.each([
        ['there is no such package', { box: undefined }, 'NOT_FOUND'],
        ['it is only a draft', { box: item({ status: 'draft' }) }, 'NOT_APPROVED'],
        ['the approval is old', { box: item({ approvedAtMs: now - 2 * H }) }, 'NOT_APPROVED'],
        ['it has no approval time', { box: item({ approvedAtMs: undefined }) }, 'NOT_APPROVED'],
        ['it is empty', { box: item({ images: [], text: ' ' }) }, 'EMPTY'],
        ['there is no such lead', { who: null }, 'LEAD_NOT_FOUND'],
        ['the lead said no', { who: lead({ stage: 'closed_lost' }) }, 'LEAD_CLOSED'],
        ['24 hours have passed', { who: lead({ lastInboundAt: { toMillis: () => now - 24 * H } }) }, 'WINDOW_CLOSED'],
    ])('sends nothing when %s', async (_name, setup, code) => {
        const db = world(setup)
        if ('box' in setup && setup.box === undefined) delete db.docs['sales_outbox/abc12345']
        const t = tools()
        await expect(deliverOutbox('abc12345', { db, ...t })).rejects.toMatchObject({ code })
        expect(t.sent).toEqual([])
        expect(db.writes).toEqual([])
    })

    it('gives the package back, and takes the words out of the conversation, when the account is refused', async () => {
        const db = world()
        const t = tools()
        t.sendImage.mockRejectedValue(refusal('GRAPH_REJECTED', 190))
        expect(await deliverOutbox('abc12345', { db, ...t })).toEqual({ status: 'approved', sent: 0, total: 3, errorCode: 190 })
        expect(leadWrites(db).at(-1).turns.remove).toHaveLength(3)
        expect(db.docs['sales_outbox/abc12345']).toMatchObject({ status: 'approved', errorCode: 190 })
        expect(db.docs[`sales_design_samples/${sampleId(phone)}`].status).toBe('pending')
    })

    it('stops where it failed and keeps only what really left', async () => {
        const db = world()
        const t = tools()
        t.sendImage.mockImplementationOnce(async () => {}).mockRejectedValueOnce(refusal('GRAPH_REJECTED', 131053))
        expect(await deliverOutbox('abc12345', { db, ...t })).toEqual({ status: 'failed', sent: 1, total: 3, errorCode: 131053 })
        expect(t.sendText).not.toHaveBeenCalled()
        expect(leadWrites(db).at(-1).turns.remove.map(turn => turn.at)).toEqual([now + 1, now + 2])
        expect(db.docs['sales_outbox/abc12345']).toMatchObject({ status: 'failed', sentParts: 1 })
    })
})

describe('what a package may hold', () => {
    it('is at most five pictures and one message', () => {
        expect(outboxParts({ images: Array.from({ length: 8 }, (_, i) => ({ path: `p${i}`, label: 'x' })), text: 'a' })).toHaveLength(6)
        expect(outboxParts({ images: [{ label: 'no path' }], text: '' })).toEqual([])
    })
    it('cuts a message at the length WhatsApp takes', () => {
        expect(outboxParts({ text: 'א'.repeat(5000) })[0].text).toHaveLength(4096)
    })
})
