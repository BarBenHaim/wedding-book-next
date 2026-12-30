// 30.12.2026, BOOK_DEPOSIT: /start keeps the book aside until the deposit is paid. No book, link or e-mail.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const made = vi.hoisted(() => ({ mails: [], writes: {} }))
vi.mock('nodemailer', () => ({ default: { createTransport: () => ({ sendMail: async mail => { made.mails.push(mail) } }) } }))
vi.mock('@/lib/server/ownerLink', () => ({ ownerManageLink: async () => '' }))
vi.mock('@/lib/firebaseAdmin', () => {
    const collection = name => ({
        doc: id => ({ id: id || 'w1', set: async d => { made.writes[name] = d }, get: async () => ({ exists: false }), collection: () => ({ add: async () => {} }) }),
        where: () => ({ get: async () => ({ docs: [], size: 0 }), limit: () => ({ get: async () => ({ empty: true }) }) }),
    })
    return { adminDb: { collection }, adminAuth: { verifyIdToken: async () => ({ uid: 'u1', email: 'owner@example.test' }) }, adminStorage: {} }
})

beforeEach(() => {
    made.mails.length = 0
    made.writes = {}
    process.env.BOOK_DEPOSIT = 'true'
    process.env.MAIL_USER = 'shop@example.test'
    process.env.MAIL_PASS = 'x'
    vi.spyOn(console, 'log').mockImplementation(() => {})
})
afterEach(() => { delete process.env.BOOK_DEPOSIT; vi.restoreAllMocks() })

describe('a book opened at /start while the deposit is on', () => {
    it('waits in pendingBooks and sends the owner to the shop', async () => {
        const { POST } = await import('@/app/api/onboarding/create-event/route')
        const res = await POST(new Request('http://x/api/onboarding/create-event', {
            method: 'POST',
            headers: { authorization: 'Bearer t', 'content-type': 'application/json' },
            body: JSON.stringify({ eventType: 'bar_mitzvah', celebrantName: 'נועם' }),
        }))
        expect(res.status).toBe(200)
        expect(await res.json()).toEqual({ weddingId: 'w1', checkoutUrl: 'https://weddingtales.co.il/checkout/?add-to-cart=6271&wt_dep=1&wt_open=w1' })
        expect(made.writes.pendingBooks).toMatchObject({ ownerEmail: 'owner@example.test', book: { ownerId: 'u1', price_locked: 690 } })
        expect(made.writes.pendingBooks.book).not.toHaveProperty('ownerEmail')
        expect(made.writes).not.toHaveProperty('weddings')
        expect(made.writes).not.toHaveProperty('wedding_contacts')
        expect(made.mails).toHaveLength(0)
    })
})
