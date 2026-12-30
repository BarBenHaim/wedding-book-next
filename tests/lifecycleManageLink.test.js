// The reminder mails carry the one link of the book, made only for a mail that really goes out.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const LINK = `https://app.weddingtales.co.il/manage/${'T'.repeat(43)}`
const store = vi.hoisted(() => ({ book: null, entries: 0, link: vi.fn(), mails: [], sets: [] }))
vi.mock('@/lib/server/ownerLink', () => ({ ownerManageLink: store.link }))
vi.mock('@/lib/salesAgent/designSamples', () => ({ purgeOldSamples: async () => 0 }))
vi.mock('@/lib/customerFollowupsRunner', () => ({ runCustomerFollowups: async () => ({ enabled: false, due: [], sent: 0, failed: 0 }) }))
vi.mock('nodemailer', () => ({ default: { createTransport: () => ({ sendMail: async mail => { store.mails.push(mail) } }) } }))
vi.mock('firebase-admin/firestore', () => ({ Timestamp: { fromMillis: ms => ms } }))
vi.mock('@/lib/firebaseAdmin', () => {
    const count = () => ({ get: async () => ({ data: () => ({ count: store.entries }) }) })
    const ref = { collection: () => ({ count, where: () => ({ count }) }), set: async value => { store.sets.push(value) } }
    const weddings = () => ({ docs: [{ id: 'w1', ref, data: () => store.book }] })
    const query = name => ({ get: async () => (name === 'weddings' ? weddings() : { docs: [] }), where: () => query(name), select: () => query(name) })
    return { adminDb: { collection: query } }
})

import { GET } from '@/app/api/cron/lifecycle/route'

const NOW = Date.parse('2026-12-23T10:00:00Z')
const ms = value => ({ toMillis: () => value })
const book = extra => ({
    createdVia: 'order', ownerId: 'u1', ownerEmail: 'owner@example.test', createdAt: ms(NOW - 20 * 86_400_000), celebrantName: 'נועם',
    eventType: 'bar_mitzvah', slug: 'noam', paymentStage: 'paid', amountPaid: 990, ...extra,
})
const run = async (query = '') => (await GET(new Request(`http://x/api/cron/lifecycle${query}`, { headers: { authorization: 'Bearer c' } }))).json()
const customerMail = () => store.mails.find(mail => mail.to === 'owner@example.test')

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(NOW))
    process.env.CRON_SECRET = 'c'
    process.env.LIFECYCLE_CUSTOMER_MAILS = 'on'
    process.env.MAIL_USER = 'shop@example.test'
    store.mails.length = 0
    store.sets.length = 0
    store.entries = 5
    store.link.mockReset().mockResolvedValue(LINK)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); delete process.env.LIFECYCLE_CUSTOMER_MAILS })

describe('the reminder mails', () => {
    it('before the event ask to send the link, with no sign and no QR', async () => {
        store.book = book({ weddingDate: '2026-12-25' })
        const out = await run()
        expect(out.due[0].kind).toBe('eve')
        expect(customerMail().html).toContain(LINK)
        expect(customerMail().html).not.toMatch(/QR|שלט|\/sign/)
        expect(customerMail().html).not.toContain('/portal')
        expect(store.link).toHaveBeenCalledWith('w1', expect.objectContaining({ by: 'reminder' }))
        expect(JSON.stringify([out, store.sets])).not.toContain('/manage/')
    })

    it('open the book from the one link, under its own name', async () => {
        store.book = book({ weddingDate: '2026-12-22' })
        const out = await run()
        expect(out.due[0].kind).toBe('post1')
        expect(customerMail().text).toContain(`לניהול הספר: ${LINK}`)
        expect(customerMail().text).not.toContain('כניסה לאזור האישי')
    })

    it('ask to review the book in the personal area: only there can it be designed and approved', async () => {
        store.book = book({ weddingDate: '2026-12-18' })
        const out = await run()
        expect(out.due[0].kind).toBe('review')
        expect(customerMail().text).toContain('באזור האישי אפשר לראות כל ברכה')
        expect(customerMail().text).toMatch(/כניסה לאזור האישי: .*(\/enter\?|\/portal)/)
        expect(customerMail().html).not.toContain('/manage/')
        expect(store.link).not.toHaveBeenCalled()
    })

    it('go out with today\'s links when the link cannot be made', async () => {
        store.link.mockRejectedValue(new Error('down'))
        store.book = book({ weddingDate: '2026-12-22' })
        const out = await run()
        expect(out).toMatchObject({ sent: 1, failed: 0 })
        expect(customerMail().text).toMatch(/כניסה לאזור האישי: .*(\/enter\?|\/portal)/)
    })

    it.each([['a dry run', '?dry=1', 'on'], ['paused mails', '', 'off']])('make no link on %s', async (_, query, mails) => {
        process.env.LIFECYCLE_CUSTOMER_MAILS = mails
        store.book = book({ weddingDate: '2026-12-25' })
        expect((await run(query)).due).toHaveLength(1)
        expect(store.link).not.toHaveBeenCalled()
    })

    it('make no link for a mail that only sends the guests\' one', async () => {
        store.entries = 0
        store.book = book({ createdAt: ms(NOW - 3 * 86_400_000) })
        expect((await run()).due[0].kind).toBe('nudge')
        expect(store.link).not.toHaveBeenCalled()
        expect(customerMail().html).not.toContain('/manage/')
    })
})
