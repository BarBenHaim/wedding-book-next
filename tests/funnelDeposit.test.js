// 30.12.2026, the funnel audit: the three holes of the deposit road, before the free opening closes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ writes: {}, mine: [] }))
vi.mock('nodemailer', () => ({ default: { createTransport: () => ({ sendMail: async () => {} }) } }))
vi.mock('@/lib/server/ownerLink', () => ({ ownerManageLink: async () => '' }))
vi.mock('@/lib/firebaseAdmin', () => {
    const collection = name => ({
        doc: id => ({ id: id || 'w1', set: async d => { state.writes[name] = d }, get: async () => ({ exists: false }), collection: () => ({ add: async () => {} }) }),
        where: () => ({ get: async () => ({ docs: state.mine.map(d => ({ data: () => d })), size: state.mine.length }), limit: () => ({ get: async () => ({ empty: true }) }) }),
    })
    return { adminDb: { collection }, adminAuth: { verifyIdToken: async () => ({ uid: 'u1', email: 'owner@example.test' }) }, adminStorage: {} }
})

import { openPaidBook } from '@/lib/server/openPaidBook'

const open = async (headers = {}) => {
    const { POST } = await import('@/app/api/onboarding/create-event/route')
    return POST(new Request('http://x/api/onboarding/create-event', {
        method: 'POST',
        headers: { authorization: 'Bearer t', 'content-type': 'application/json', ...headers },
        body: JSON.stringify({ eventType: 'bar_mitzvah', celebrantName: 'נועם' }),
    }))
}

beforeEach(() => { state.writes = {}; state.mine = []; process.env.BOOK_DEPOSIT = 'true'; vi.spyOn(console, 'log').mockImplementation(() => {}) })
afterEach(() => { delete process.env.BOOK_DEPOSIT; vi.restoreAllMocks() })

describe('opening a book while the deposit is on', () => {
    it('tells the phone app, which cannot pay, to open on the site', async () => {
        const res = await open({ 'x-wt-client': 'app' })
        expect(res.status).toBe(402)
        expect((await res.json()).message).toContain('app.weddingtales.co.il/start')
        expect(state.writes).toEqual({})
    })

    it('lets the owner of a free book open a paid one', async () => {
        state.mine = [{ plan: 'free' }]
        expect((await open()).status).toBe(200)
        expect(state.writes.pendingBooks).toBeTruthy()
    })

    it('still stops at the most books an account may hold', async () => {
        state.mine = [{ plan: 'free' }, { plan: 'free' }, { plan: 'free' }]
        expect((await open()).status).toBe(403)
    })
})

describe('the phone of the deposit order', () => {
    const run = async phone => {
        const written = {}
        const db = {
            collection: name => ({ doc: id => ({ path: `${name}/${id}` }) }),
            runTransaction: fn => fn({
                get: async ref => (ref.path.startsWith('pendingBooks/')
                    ? { exists: true, data: () => ({ book: { slug: 's' }, ownerEmail: 'o@example.test' }) }
                    : { exists: false }),
                set: (ref, data) => { written[ref.path] = data },
                delete: () => {},
            }),
        }
        await openPaidBook({ db, pendingId: 'p1', orderId: '7', total: '190', phone })
        return written['wedding_contacts/p1']
    }
    it('is kept with the owner, not on the book', async () => {
        expect(await run(' 0500000000 ')).toEqual({ ownerEmail: 'o@example.test', ownerPhone: '0500000000' })
    })
    it('does not wipe a kept number when the order has none', async () => {
        expect(await run('')).toEqual({ ownerEmail: 'o@example.test' })
    })
})
