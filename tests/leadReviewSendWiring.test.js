// The production wiring of the release: the default settings reader, store, template name, status reader
// and senders, together. Only the database and the network are replaced, so nothing can leave.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ docs: new Map(), unreadable: new Set(), listMedia: vi.fn(), readSalesSettings: vi.fn() }))

vi.mock('@/lib/firebaseAdmin', () => {
    const snap = path => ({ id: path.split('/')[1], exists: mocks.docs.has(path), data: () => mocks.docs.get(path) })
    // Dotted paths are kept as they are written: this file only asks what was sent.
    const ref = path => ({
        path,
        get: async () => {
            if (mocks.unreadable.has(path)) throw new Error('unavailable')
            return snap(path)
        },
        set: async value => { mocks.docs.set(path, value) },
        update: async patch => { mocks.docs.set(path, { ...mocks.docs.get(path), ...patch }) },
    })
    return {
        adminAuth: {},
        adminDb: {
            collection: name => ({
                doc: id => ref(`${name}/${id}`),
                select: () => ({ get: async () => ({ docs: [...mocks.docs.keys()].filter(path => path.startsWith(`${name}/`)).map(snap) }) }),
                get: async () => ({ docs: [...mocks.docs.keys()].filter(path => path.startsWith(`${name}/`)).map(snap) }),
                where: () => ({ limit: () => ({ get: async () => ({
                    docs: [...mocks.docs.keys()].filter(path => path.startsWith(`${name}/`)).map(snap),
                }) }) }),
            }),
            runTransaction: async fn => fn({ get: r => r.get(), update: (r, patch) => r.update(patch) }),
        },
    }
})
vi.mock('@/lib/salesAgent/leads', async importOriginal => ({ ...(await importOriginal()), listMedia: mocks.listMedia }))
vi.mock('@/lib/salesAgent/settingsStore', () => ({ readSalesSettings: mocks.readSalesSettings }))

import { OPT_OUT_LINE, readReviewMode, releaseDue } from '@/lib/salesAgent/leadReviewSend'

const H = 3600 * 1000
const now = Date.parse('2027-01-05T09:30:00+02:00')
const MESSAGE = 'היי, רציתי לבדוק אם נשארה שאלה על הספר'
const ENV = {
    WHATSAPP_TOKEN: 'token-fixture', WHATSAPP_PHONE_ID: 'phone-id-fixture', WHATSAPP_WABA_ID: 'waba-fixture',
    SALES_FOLLOWUP_TEMPLATE_NAME: 'wt_followup', SALES_AGENT_OWNER_PHONE: '972520000000',
}
let templateStatus

const lead = hoursAgo => ({
    stage: 'offer_sent', lastInboundAt: now - hoursAgo * H,
    turns: [{ role: 'user', text: 'שלום, מעוניין בספר' }, { role: 'assistant', text: 'היי, אשמח לעזור', at: now - hoursAgo * H }],
    review: { status: 'planned', decision: 'send', message: MESSAGE, whenMs: null, plannedAtMs: now - 4 * H, basedOnInboundMs: now - hoursAgo * H },
})
const posts = () => fetch.mock.calls.filter(([, init]) => init.method === 'POST').map(([, init]) => JSON.parse(init.body))
const reads = () => fetch.mock.calls.filter(([, init]) => init.method === 'GET')

beforeEach(() => {
    for (const [name, value] of Object.entries(ENV)) vi.stubEnv(name, value)
    templateStatus = 'APPROVED'
    mocks.docs.clear()
    mocks.unreadable.clear()
    mocks.docs.set('admin_settings/leadReview', { mode: 'send', sinceMs: Date.parse('2026-12-22T00:00:00Z'), templateTested: true })
    mocks.listMedia.mockResolvedValue([])
    mocks.readSalesSettings.mockResolvedValue({ enabled: true })
    vi.stubGlobal('fetch', vi.fn(async (_url, init) => ({
        ok: true,
        json: async () => (init.method === 'GET'
            ? { data: [{ name: 'wt_followup', language: 'he', status: templateStatus }] }
            : { messages: [{ id: 'wamid-fixture' }] }),
    })))
})
afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
})

describe('the release as production runs it', () => {
    it('reads the mode from the settings document', async () => {
        expect(await readReviewMode()).toBe('send')
        mocks.docs.delete('admin_settings/leadReview')
        expect(await readReviewMode()).toBe('off')
    })

    it('sends plain text inside the window', async () => {
        mocks.docs.set('sales_leads/972501110001', lead(5))
        expect(await releaseDue({ nowMs: now })).toMatchObject({ status: 'ran', sent: 1 })
        expect(posts()).toEqual([expect.objectContaining({ to: '972501110001', type: 'text', text: { body: MESSAGE, preview_url: true } })])
        expect(reads()).toEqual([])
    })

    it('sends the template outside it, after asking for its status', async () => {
        mocks.docs.set('sales_leads/972501110001', lead(30))
        expect(await releaseDue({ nowMs: now })).toMatchObject({ sent: 1 })
        expect(reads()).toHaveLength(1)
        expect(posts()).toHaveLength(1)
        expect(posts()[0]).toMatchObject({ type: 'template', template: { name: 'wt_followup' } })
        expect(posts()[0].template.components[0].parameters).toEqual([{ type: 'text', text: `${MESSAGE} ${OPT_OUT_LINE}` }])
    })

    it.each([
        ['the template is not approved', () => { templateStatus = 'PENDING' }],
        ['the default template is active', () => vi.stubEnv('SALES_FOLLOWUP_TEMPLATE_NAME', '')],
        ['the WhatsApp account is not configured', () => vi.stubEnv('WHATSAPP_WABA_ID', '')],
    ])('holds and posts nothing when %s', async (_name, arrange) => {
        arrange()
        mocks.docs.set('sales_leads/972501110001', lead(30))
        expect(await releaseDue({ nowMs: now })).toMatchObject({ sent: 0, held: 1 })
        expect(posts()).toEqual([])
    })

    it.each([
        ['the bot is switched off', () => mocks.readSalesSettings.mockResolvedValue({ enabled: false })],
        ['the mode is shadow', () => mocks.docs.set('admin_settings/leadReview', { mode: 'shadow', sinceMs: 1, templateTested: true })],
        ['the lead is the owner', () => mocks.docs.set('sales_leads/972520000000', lead(5)) && mocks.docs.delete('sales_leads/972501110001')],
        ['the lead owns a paid book by phone only', () => mocks.docs.set('weddings/book1', { ownerPhone: '050-111-0001', amountPaid: 690 })],
    ])('asks the network nothing when %s', async (_name, arrange) => {
        mocks.docs.set('sales_leads/972501110001', lead(5))
        arrange()
        expect(await releaseDue({ nowMs: now })).toMatchObject({ sent: 0 })
        expect(fetch).not.toHaveBeenCalled()
    })
})

describe('nothing leaves because the code was uploaded', () => {
    const SETTINGS = 'admin_settings/leadReview'
    const START = Date.parse('2026-12-22T00:00:00Z')
    // One plan of each kind the release would send: by text, by template, and one the owner approved.
    const ready = () => {
        mocks.docs.set('sales_leads/972501110001', lead(5))
        mocks.docs.set('sales_leads/972501110002', lead(30))
        const approved = lead(5)
        mocks.docs.set('sales_leads/972501110003', { ...approved, review: { ...approved.review, status: 'approved', approvedAtMs: now - H } })
    }

    it('would send all three with the switch on, so the cases below prove something', async () => {
        ready()
        expect(await releaseDue({ nowMs: now })).toMatchObject({ sent: 3 })
    })

    it.each([
        ['the mode is off', { mode: 'off', sinceMs: START, templateTested: true }],
        ['the mode is shadow', { mode: 'shadow', sinceMs: START, templateTested: true }],
        ['there is no settings document', null],
        ['the settings document is empty', {}],
        ['the mode is send and there is no start', { mode: 'send', templateTested: true }],
        ['the mode is send and the start is null', { mode: 'send', sinceMs: null, templateTested: true }],
        ['the mode is send and the start is in seconds', { mode: 'send', sinceMs: START / 1000, templateTested: true }],
    ])('sends nothing, asks the network nothing and touches no lead when %s', async (_name, settings) => {
        ready()
        if (settings) mocks.docs.set(SETTINGS, settings)
        else mocks.docs.delete(SETTINGS)
        const leads = () => [...mocks.docs].filter(([path]) => path.startsWith('sales_leads/'))
        const before = structuredClone(leads())
        expect(await releaseDue({ nowMs: now })).toMatchObject({ sent: 0, failed: 0 })
        expect(fetch).not.toHaveBeenCalled()
        expect(leads()).toEqual(before)
    })

    it('sends nothing when the settings cannot be read', async () => {
        ready()
        mocks.unreadable.add(SETTINGS)
        await expect(releaseDue({ nowMs: now })).rejects.toThrow('unavailable')
        await expect(readReviewMode()).rejects.toThrow('unavailable')
        expect(fetch).not.toHaveBeenCalled()
    })
})
