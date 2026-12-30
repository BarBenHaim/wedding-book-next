// 30.12.2026: 190 ₪ opens a book (not refunded), 500 ₪ before print, 690 ₪ in all. Under BOOK_DEPOSIT.
import { createHmac } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const store = vi.hoisted(() => ({ docs: {}, mails: [] }))
vi.mock('nodemailer', () => ({ default: { createTransport: () => ({ sendMail: async mail => { store.mails.push(mail) } }) } }))
vi.mock('firebase-admin/firestore', () => ({ FieldValue: { serverTimestamp: () => 'now', arrayUnion: (...v) => v, delete: () => 'DELETE' } }))
vi.mock('@/lib/salesAgent/leads', () => ({ closeLeadOnPurchase: async () => {} }))
vi.mock('@/lib/server/ownerLink', () => ({ ownerManageLink: async () => '' }))
vi.mock('@/lib/firebaseAdmin', () => {
    const set = (path, value, options) => { store.docs[path] = options?.merge ? { ...store.docs[path], ...value } : value }
    const doc = path => ({
        path,
        get: async () => ({ exists: path in store.docs, data: () => store.docs[path] }),
        set: async (value, options) => set(path, value, options),
    })
    const collection = name => {
        const query = (field, value) => ({
            limit: () => query(field, value),
            get: async () => {
                const docs = Object.entries(store.docs).filter(([path, data]) => path.startsWith(`${name}/`) && data[field] === value)
                    .map(([path, data]) => ({ id: path.split('/')[1], data: () => data }))
                return { empty: !docs.length, docs }
            },
        })
        return { doc: id => doc(`${name}/${id}`), where: (field, _op, value) => query(field, value) }
    }
    const runTransaction = async fn => fn({ get: async ref => ref.get(), set: (ref, value, options) => set(ref.path, value, options), delete: ref => { delete store.docs[ref.path] } })
    return { adminDb: { collection, runTransaction }, adminAuth: { getUserByEmail: async () => { if (store.buyer) return { uid: store.buyer }; throw new Error('the owner is already known') }, createUser: async () => { throw new Error('no new user') } } }
})

const { POST } = await import('@/app/api/createWedding/route')
const { GET } = await import('@/app/api/print-price/[weddingId]/route')
const { depositFields, depositCheckoutUrl, shopBalance } = await import('@/lib/bookDeposit')
const { shortOf, offersPrint } = await import('@/lib/printPayment')

async function order(meta, { id = 9001, total = '190', status = 'processing' } = {}) {
    const body = JSON.stringify({ id, status, total, currency: 'ILS', billing: { email: 'payer@example.test', first_name: 'Test' }, meta_data: meta })
    const signature = createHmac('sha256', 'hook-test').update(Buffer.from(body)).digest('base64')
    const res = await POST(new Request('http://localhost/api/createWedding', { method: 'POST', body, headers: { 'x-wc-webhook-signature': signature } }))
    return [res.status, await res.json()]
}
const open = [{ key: 'wt_open', value: 'p1' }, { key: 'wt_deposit', value: '1' }, { key: 'wt_balance_due', value: '500' }]
const to = address => store.mails.filter(mail => mail.to === address)
const ask = async id => (await GET(null, { params: Promise.resolve({ weddingId: id }) })).json()

beforeEach(() => {
    store.docs = { 'pendingBooks/p1': { ownerEmail: 'owner@example.test', book: { plan: 'free', ownerId: 'u1', slug: 's1', celebrantName: 'נועם', eventType: 'bar_mitzvah', digitalTokens: ['v1'], price_locked: 690 } } }
    store.mails.length = 0
    process.env.WC_WEBHOOK_SECRET = 'hook-test'
    process.env.MAIL_USER = 'shop@example.test'
    vi.spyOn(console, 'log').mockImplementation(() => {})
})
afterEach(() => { vi.restoreAllMocks(); delete process.env.BOOK_DEPOSIT })

describe('the deposit order opens the waiting book', () => {
    it('opens it under its own id, records the deposit and leaves 500', async () => {
        expect((await order(open))[1]).toMatchObject({ success: true, weddingId: 'p1' })
        expect(store.docs['weddings/p1']).toMatchObject({ ownerId: 'u1', paymentStage: 'deposit', balanceDue: 500, orderId: '9001', price_locked: 690, deposit: { amount: 190, orderId: '9001' } })
        expect(store.docs['pendingBooks/p1']).toBeUndefined()
        expect(store.docs['weddings/p1']).not.toHaveProperty('ownerEmail')
        expect(store.docs['wedding_contacts/p1']).toMatchObject({ ownerEmail: 'owner@example.test' })
        expect(to('owner@example.test')).toHaveLength(1)
    })

    it('a repeated delivery changes nothing and mails nobody twice', async () => {
        await order(open)
        const before = JSON.stringify(store.docs['weddings/p1'])
        await order(open)
        expect(JSON.stringify(store.docs['weddings/p1'])).toBe(before)
        expect(to('owner@example.test')).toHaveLength(1)
    })

    it('a second paid order for the same book goes to a person', async () => {
        await order(open)
        expect((await order(open, { id: 9002 }))[1]).toMatchObject({ reason: 'paid_twice' })
        expect(store.docs['weddings/p1'].orderId).toBe('9001')
        expect(to('shop@example.test').at(-1).subject).toContain('9002')
    })

    it('stays closed when less than the deposit was paid, or the order is not paid', async () => {
        expect((await order(open, { total: '90' }))[1]).toMatchObject({ reason: 'short' })
        await order(open, { id: 9003, status: 'pending' })
        expect(store.docs['weddings/p1']).toBeUndefined()
        expect(store.docs['pendingBooks/p1']).toBeDefined()
    })
})

describe('what is owed before print', () => {
    it('is what the book says, so an older 90 ₪ deposit still owes its 600', async () => {
        await order(open)
        expect(await ask('p1')).toMatchObject({ balance: 500 })
        store.docs['weddings/old'] = { plan: 'free', paymentStage: 'deposit', balanceDue: 600 }
        expect(await ask('old')).toMatchObject({ balance: 600 })
        store.docs['weddings/free'] = { plan: 'free' }
        expect(await ask('free')).toMatchObject({ balance: null })
        expect(shopBalance({ paymentStage: 'paid', balanceDue: 0 })).toBeNull()
    })

    it('a balance payment of 500 is whole, and the book is then not asked again', async () => {
        await order(open)
        const book = store.docs['weddings/p1']
        expect(shortOf(book, '500')).toBe(0)
        expect(shortOf(book, '400')).toBe(100)
        expect(offersPrint(book, 20)).toBe(false)
    })
})

describe('the pieces', () => {
    it('name the pending book in the shop link and refuse a short sum', () => {
        expect(depositCheckoutUrl('p1')).toBe('https://weddingtales.co.il/checkout/?add-to-cart=6271&wt_dep=1&wt_open=p1')
        expect(depositFields('1', '189')).toBeNull()
        expect(depositFields('1', undefined)).toBeNull()
    })
    it('the guest line quotes 690 while the deposit is on', async () => {
        process.env.BOOK_DEPOSIT = 'true'
        expect(await ask('nothing')).toMatchObject({ next: 690 })
    })
})

// The road every ad takes: the album page, then the shop's 190 ₪ order with no waiting book.
describe('a deposit order from the album page', () => {
    const album = (ev, one, two) => [
        { key: 'wt_deposit', value: '1' }, { key: 'wt_balance_due', value: '500' },
        { key: 'wt_event', value: ev }, { key: 'wt_name1', value: one }, ...(two ? [{ key: 'wt_name2', value: two }] : []),
    ]
    beforeEach(() => { store.buyer = 'u2' })
    afterEach(() => { delete store.buyer })
    it.each([
        ['bar', { eventType: 'bar_mitzvah', celebrantName: 'נועם' }],
        ['bat', { eventType: 'bat_mitzvah', celebrantName: 'נועם' }],
        ['birthday', { eventType: 'birthday', celebrantName: 'נועם' }],
        ['wedding', { eventType: 'wedding', brideName: 'נועם', groomName: 'איתי' }],
    ])('opens a %s book under the typed name, owing 500', async (ev, expected) => {
        await order(album(ev, 'נועם', ev === 'wedding' ? 'איתי' : ''), { id: 9100 })
        expect(store.docs['weddings/9100']).toMatchObject({ ...expected, paymentStage: 'deposit', balanceDue: 500 })
    })
})
