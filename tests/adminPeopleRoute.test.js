import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
    verify: vi.fn(), leads: vi.fn(), books: vi.fn(), settings: vi.fn(), drafts: vi.fn(), samples: vi.fn(), reviewSettings: vi.fn(), salesSettings: vi.fn(), selected: [],
}))

vi.mock('next/server', () => ({
    NextResponse: { json: (body, init) => ({ status: init?.status || 200, json: async () => body }) },
}))
vi.mock('@/lib/firebaseAdmin', () => ({
    adminAuth: { verifyIdToken: mocks.verify },
    adminDb: {
        collection: name => ({
            select: (...fields) => {
                mocks.selected.push({ name, fields })
                return { get: mocks.leads }
            },
            doc: id => ({ get: () => mocks.reviewSettings(name, id) }),
        }),
    },
}))
vi.mock('@/lib/superAdmin', () => ({ isSuperAdmin: email => email === 'boss@example.com' }))
vi.mock('@/lib/customerData', () => ({ loadCustomerBooks: mocks.books, readFollowupSettings: mocks.settings }))
vi.mock('@/lib/salesAgent/customerAgent', () => ({ listDrafts: mocks.drafts }))
vi.mock('@/lib/salesAgent/designSamples', () => ({ listSamples: mocks.samples }))
// The one shared reader of the bot's switch (tests/botSwitch.test.js reads it through the real settings normalisation).
vi.mock('@/lib/salesAgent/botSwitch', () => ({ readBotEnabled: mocks.salesSettings }))

import { GET } from '@/app/api/admin/people/route'

const request = token => ({ headers: { get: name => (name === 'authorization' && token ? `Bearer ${token}` : null) } })
const doc = (id, data) => ({ id, data: () => data })

// The earliest start date the settings reader accepts.
const EARLIEST = Date.parse('2026-12-22T00:00:00Z')

beforeEach(() => {
    // Only the date is faked, to a morning after that start date.
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2027-01-05T08:00:00+02:00') })
    vi.clearAllMocks()
    mocks.selected.length = 0
    mocks.verify.mockResolvedValue({ email: 'boss@example.com' })
    mocks.leads.mockResolvedValue({ docs: [doc('972521111111', { stage: 'ready_to_pay', profileName: 'מיכל', lastInboundAt: Date.now(), turns: [{ role: 'user', text: 'secret-turn' }] })] })
    mocks.books.mockResolvedValue([])
    mocks.settings.mockResolvedValue({ enabled: false, enabledDay: null })
    mocks.drafts.mockResolvedValue([])
    mocks.samples.mockResolvedValue([])
    mocks.reviewSettings.mockResolvedValue({ data: () => ({ mode: 'send', sinceMs: EARLIEST }) })
    mocks.salesSettings.mockResolvedValue(true)
})

describe('GET /api/admin/people', () => {
    it('answers only the super admin', async () => {
        expect((await GET(request())).status).toBe(403)
        mocks.verify.mockResolvedValue({ email: 'someone@example.com' })
        expect((await GET(request('t'))).status).toBe(403)
        expect(mocks.leads).not.toHaveBeenCalled()
    })

    it('reads every lead once, without a limit, and never returns the transcripts', async () => {
        const body = await (await GET(request('t'))).json()

        expect(mocks.leads).toHaveBeenCalledTimes(1)
        expect(mocks.selected[0].name).toBe('sales_leads')
        expect(mocks.selected[0].fields).toContain('lastInboundAt')
        expect(mocks.books.mock.calls[0][0].leads).toHaveLength(1)
        expect(body.rows).toMatchObject([{ key: 'l:972521111111', next: { key: 'ready_to_pay' }, inToday: true }])
        expect(body.counts.today).toBe(1)
        expect(body.unread).toEqual([])
        expect(JSON.stringify(body)).not.toContain('secret-turn')
    })

    it('reads the review of every lead, and the switch, and gives the screen the review without its quarantined text', async () => {
        mocks.leads.mockResolvedValue({
            docs: [doc('972521111111', {
                stage: 'engaged', profileName: 'מיכל', lastInboundAt: Date.now() - 2 * 86_400_000,
                review: { decision: 'owner', status: 'none', standing: 'עומד ברור', ownerQuestion: 'שאלה לבדיקה בלבד', blockedMessage: 'חסום-לא-לחשוף', basedOnInboundMs: 1 },
            })],
        })
        const body = await (await GET(request('t'))).json()

        for (const field of ['review', 'reviewHold', 'reviewSends', 'reviewOptedOutAtMs']) expect(mocks.selected[0].fields).toContain(field)
        expect(mocks.reviewSettings).toHaveBeenCalledWith('admin_settings', 'leadReview')
        expect(body.rows[0].review).toMatchObject({ state: 'waiting', label: 'מחכה לך', standing: 'עומד ברור', question: 'שאלה לבדיקה בלבד' })
        expect(body.rows[0].inToday).toBe(true)
        expect(JSON.stringify(body)).not.toContain('חסום-לא-לחשוף')
    })

    it('reads the two switches a plan is also held on (template tested, backup model allowed)', async () => {
        const plan = {
            decision: 'send', status: 'planned', message: 'הודעה מתוכננת', fallback: true, plannedAtMs: Date.now() - 86_400_000, basedOnInboundMs: Date.now() - 2 * 86_400_000,
        }
        mocks.leads.mockResolvedValue({ docs: [doc('972521111111', { stage: 'engaged', lastInboundAt: { toMillis: () => plan.basedOnInboundMs }, review: plan })] })
        mocks.reviewSettings.mockResolvedValue({ data: () => ({ mode: 'send', sinceMs: EARLIEST, templateTested: false, allowFallback: false }) })
        const held = await (await GET(request('t'))).json()
        expect(held.rows[0].review).toMatchObject({ state: 'waiting', asks: true })

        mocks.reviewSettings.mockResolvedValue({ data: () => ({ mode: 'send', sinceMs: EARLIEST, templateTested: true, allowFallback: true }) })
        const open = await (await GET(request('t'))).json()
        expect(open.rows[0].review.label).toMatch(/^(תצא היום|מחכה עד)/)
    })

    it('promises no send time when the switch cannot be read', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        mocks.reviewSettings.mockRejectedValue(new Error('down'))
        mocks.leads.mockResolvedValue({
            docs: [doc('972521111111', {
                stage: 'engaged', lastInboundAt: Date.now() - 86_400_000,
                review: { decision: 'send', status: 'planned', message: 'הודעה מתוכננת', plannedAtMs: 1, basedOnInboundMs: 1 },
            })],
        })
        const body = await (await GET(request('t'))).json()
        expect(body.unread).toContain('הגדרות הסקירה')
        expect(JSON.stringify(body.rows)).not.toMatch(/תצא היום/)
    })

    describe("the bot's own switch", () => {
        const planned = () => {
            const inbound = Date.now() - 86_400_000
            mocks.leads.mockResolvedValue({
                docs: [doc('972521111111', {
                    stage: 'engaged', lastInboundAt: inbound,
                    review: { decision: 'send', status: 'planned', message: 'הודעה מתוכננת', plannedAtMs: Date.now() - 6 * 3_600_000, basedOnInboundMs: inbound },
                })],
            })
        }

        it('promises no send time while the bot is off', async () => {
            planned()
            mocks.reviewSettings.mockResolvedValue({ data: () => ({ mode: 'send', sinceMs: EARLIEST, templateTested: true }) })
            mocks.salesSettings.mockResolvedValue(false)
            const body = await (await GET(request('t'))).json()
            expect(body.rows[0].review).toMatchObject({ notSending: true, state: 'waiting' })
            expect(JSON.stringify(body.rows)).not.toMatch(/תצא היום/)
            expect(body.unread).toEqual([])
        })

        it('promises none either when it cannot be read, and says so', async () => {
            vi.spyOn(console, 'error').mockImplementation(() => {})
            planned()
            mocks.salesSettings.mockRejectedValue(new Error('down'))
            const body = await (await GET(request('t'))).json()
            expect(body.unread).toContain('הבוט')
            expect(JSON.stringify(body.rows)).not.toMatch(/תצא היום/)
        })

        it('still names the slot while the bot is on', async () => {
            planned()
            mocks.reviewSettings.mockResolvedValue({ data: () => ({ mode: 'send', sinceMs: EARLIEST, templateTested: true }) })
            const body = await (await GET(request('t'))).json()
            expect(body.rows[0].review.label).toMatch(/^(תצא היום|מחכה עד)/)
        })
    })

    it.each([
        ['leads', 'לידים'], ['books', 'ספרים'], ['drafts', 'בקשות לקוחות'], ['samples', 'דוגמאות שלט'], ['settings', 'הגדרות הודעות'], ['reviewSettings', 'הגדרות הסקירה'], ['salesSettings', 'הבוט'],
    ])('says which part it could not read: %s', async (part, name) => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        mocks[part].mockRejectedValue(new Error('down'))

        const response = await GET(request('t'))
        const body = await response.json()

        expect(response.status).toBe(200)
        expect(body.unread).toContain(name)
    })
})
