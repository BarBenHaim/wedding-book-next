// The morning digest through its route, with a fake Firestore under the real lead functions: the owner
// block reaches the template, the review settings are read the way the screen reads them, and the first
// accepted send leaves `sales_runtime/digest` behind (the health read that tells "it ran" from "it never
// ran"). Invented data only; nothing leaves the process.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
    const docs = new Map()
    let queue = Promise.resolve()
    const ref = key => ({ key, get: async () => ({ exists: docs.has(key), data: () => docs.get(key) }) })
    const apply = (target, value, options) => {
        const old = docs.get(target.key) || {}
        docs.set(target.key, options?.merge ? { ...old, ...value } : value)
    }
    const db = {
        collection: name => ({
            doc: id => ref(`${name}/${id}`),
            get: async () => ({ docs: [...docs.entries()].filter(([key]) => key.startsWith(`${name}/`)).map(([key, value]) => ({ id: key.slice(name.length + 1), data: () => value })) }),
            select: () => ({
                get: async () => {
                    if (mocks.booksDown.value) throw new Error('unavailable')
                    return { docs: [...docs.entries()].filter(([key]) => key.startsWith(`${name}/`)).map(([, value]) => ({ data: () => value })) }
                },
            }),
            limit: () => ({
                get: async () => ({
                    docs: [...docs.entries()].filter(([key]) => key.startsWith(`${name}/`))
                        .map(([key, value]) => ({ id: key.slice(name.length + 1), data: () => value })),
                }),
            }),
        }),
        runTransaction: work => {
            const run = queue.then(async () => {
                const staged = []
                const result = await work({
                    get: async target => ({ exists: docs.has(target.key), data: () => docs.get(target.key) }),
                    set: (target, value, options) => staged.push({ target, value, options }),
                })
                for (const write of staged) apply(write.target, write.value, write.options)
                return result
            })
            queue = run.catch(() => {})
            return run
        },
    }
    return {
        docs,
        db,
        booksDown: { value: false },
        sendWhatsAppTemplate: vi.fn(),
        readBotEnabled: vi.fn(),
    }
})

vi.mock('@/lib/firebaseAdmin', () => ({ adminDb: mocks.db, adminAuth: { verifyIdToken: vi.fn() } }))
vi.mock('firebase-admin/firestore', () => ({
    FieldValue: { serverTimestamp: () => 'SERVER_TIME', increment: value => ({ operation: 'increment', value }), arrayUnion: (...items) => ({ operation: 'arrayUnion', items }) },
}))
vi.mock('@/lib/superAdmin', () => ({ isSuperAdmin: () => false }))
vi.mock('@/lib/salesAgent/claudeHealth', () => ({ readClaudeHealth: async () => ({ alert: null }) }))
vi.mock('@/lib/salesAgent/designSamples', () => ({ sampleAlerts: async () => [] }))
vi.mock('@/lib/salesAgent/customerAgent', () => ({ draftAlerts: async () => [] }))
vi.mock('@/lib/salesAgent/botSwitch', () => ({ readBotEnabled: mocks.readBotEnabled }))
vi.mock('@/lib/salesAgent/whatsapp', () => ({
    DAILY_DIGEST_TEMPLATE: 'wt_daily_digest',
    sendWhatsAppTemplate: mocks.sendWhatsAppTemplate,
}))

const H = 3_600_000
const DAY = 24 * H
const call = () => import('@/app/api/sales-agent/digest/route').then(({ GET }) => GET(new Request('http://localhost/api/sales-agent/digest', {
    headers: { authorization: 'Bearer digest-cron-secret-fixture' },
}))).then(async response => ({ status: response.status, body: await response.json() }))

const lead = (extra = {}) => ({
    stage: 'engaged', profileName: 'דנה', lastInboundAt: Date.now() - 2 * DAY, createdAt: Date.now() - 9 * DAY,
    turns: [{ role: 'user', text: 'שלום, כמה זה עולה?', at: Date.now() - 2 * DAY }],
    review: {
        decision: 'owner', status: 'none', stale: false, handoff: false, fallback: false, message: '', blockedMessage: '',
        ownerQuestion: 'לשלוח לה את הדוגמה?', createdAtMs: Date.now() - 6 * H, plannedAtMs: Date.now() - 6 * H,
        basedOnInboundMs: Date.now() - 2 * DAY,
    },
    ...extra,
})

beforeEach(() => {
    // Only the date is faked: a start date before 22.12.2026 is refused by the settings reader.
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2027-01-05T08:30:00+02:00') })
    vi.resetModules()
    vi.clearAllMocks()
    mocks.docs.clear()
    mocks.booksDown.value = false
    process.env.CRON_SECRET = 'digest-cron-secret-fixture'
    process.env.SALES_AGENT_OWNER_PHONE = 'non-dialable-owner-fixture'
    mocks.readBotEnabled.mockResolvedValue(true)
    mocks.sendWhatsAppTemplate.mockResolvedValue({ accepted: true, providerMessageId: 'wamid-digest-fixture' })
    mocks.docs.set('admin_settings/leadReview', { mode: 'shadow' })
})

describe('the scheduled digest with a lead waiting for the owner', () => {
    it('sends the owner block in the template and records the accepted send in sales_runtime/digest', async () => {
        mocks.docs.set('sales_leads/972521110001', lead())

        const { status, body } = await call()

        expect(status).toBe(200)
        expect(body.counts.ownerWaiting).toBe(1)
        expect(body.text).toContain('מחכים לך: 1')
        expect(body.delivery).toMatchObject({ status: 'accepted', providerMessageId: 'wamid-digest-fixture' })
        const [, , lines] = mocks.sendWhatsAppTemplate.mock.calls[0]
        expect(lines).toHaveLength(4)
        expect(lines[0]).toContain('מחכים לך: 1')
        expect(lines.join(' ')).not.toContain('972521110001')
        // The first accepted send writes the health document, with metadata only.
        const health = mocks.docs.get('sales_runtime/digest')
        expect(health).toMatchObject({ status: 'digest_accepted', errorCode: null, updatedAt: 'SERVER_TIME' })
        expect(health.outboundId).toMatch(/^digest-/)
        expect(JSON.stringify(health)).not.toContain('972521110001')
    })

    it('reads the review settings the way the screen does: a held lead is not waiting, a switch that cannot be read is not fatal', async () => {
        mocks.docs.set('sales_leads/972521110001', lead({ reviewHold: { sinceMs: Date.now() - H } }))
        const held = await call()
        expect(held.body.counts.ownerWaiting).toBe(0)

        vi.resetModules()
        mocks.docs.clear()
        mocks.docs.set('sales_leads/972521110001', lead())
        mocks.readBotEnabled.mockRejectedValue(new Error('unreadable'))
        const unread = await call()
        expect(unread.status).toBe(200)
        expect(unread.body.counts.ownerWaiting).toBe(1)
    })

    it('hands the screen\'s own settings to the digest: a fallback draft the release would not send waits for the owner', async () => {
        const planned = { ...lead().review, decision: 'send', status: 'planned', message: 'טיוטה שלא תצא', ownerQuestion: '', fallback: true }
        mocks.docs.set('admin_settings/leadReview', { mode: 'send', sinceMs: Date.now() - 10 * DAY, allowFallback: false, templateTested: true })
        mocks.docs.set('sales_leads/972521110001', lead({ review: planned }))

        const { body } = await call()

        expect(body.counts.ownerWaiting).toBe(1)
        expect(body.text).not.toContain('טיוטה שלא תצא')
        const [, , lines] = mocks.sendWhatsAppTemplate.mock.calls[0]
        expect(lines.join(' ')).not.toContain('טיוטה שלא תצא')
    })

    it('reads the lead\'s own words, so a lead who said no is not asked about', async () => {
        mocks.docs.set('sales_leads/972521110001', lead({
            turns: [{ role: 'user', text: 'שלום', at: Date.now() - 3 * DAY }, { role: 'assistant', text: 'היי', at: Date.now() - 3 * DAY + 1000 }, { role: 'user', text: 'לא תודה', at: Date.now() - 2 * DAY }],
        }))

        const { body } = await call()

        expect(body.counts.ownerWaiting).toBe(0)
    })

    it('leaves out a lead who owns a book by phone, and the whole block when the books cannot be read', async () => {
        mocks.docs.set('sales_leads/972521110001', lead())
        mocks.docs.set('weddings/w-1', { ownerPhone: '0521110001', amountPaid: 690 })
        expect((await call()).body.counts.ownerWaiting).toBe(0)

        // Opened and not paid for: still a lead.
        mocks.docs.set('weddings/w-1', { ownerPhone: '0521110001', createdVia: 'self_serve' })
        expect((await call()).body.counts.ownerWaiting).toBe(1)

        mocks.docs.delete('weddings/w-1')
        mocks.booksDown.value = true
        const { status, body } = await call()
        expect(status).toBe(200)
        expect(body.counts.ownerWaiting).toBe(0)
    })

    it('sends nothing on a quiet day, and writes no health document', async () => {
        mocks.docs.set('sales_leads/972521110001', lead({ review: { decision: 'wait', status: 'none', ownerQuestion: '' } }))
        const { body } = await call()
        expect(body.delivery).toEqual({ status: 'skipped', reason: 'no_news' })
        expect(mocks.sendWhatsAppTemplate).not.toHaveBeenCalled()
        expect(mocks.docs.has('sales_runtime/digest')).toBe(false)
    })
})
