// 8.12.2026, the owner wants a funnel nobody works in: a book opened free is paid for from
// inside the book, at the full price, and the payment marks that book instead of opening a new one.
import { createHmac } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const store = vi.hoisted(() => ({ docs: {}, sets: [], mails: [], closed: [] }))
vi.mock('nodemailer', () => ({ default: { createTransport: () => ({ sendMail: async mail => { store.mails.push(mail) } }) } }))
vi.mock('firebase-admin/firestore', () => ({ FieldValue: { serverTimestamp: () => 'now', arrayUnion: (...v) => v } }))
vi.mock('@/lib/salesAgent/leads', () => ({ closeLeadOnPurchase: async sale => { store.closed.push(sale) } }))
vi.mock('@/lib/firebaseAdmin', () => {
    const snap = path => ({ exists: path in store.docs, data: () => store.docs[path] })
    const doc = path => ({
        path,
        get: async () => snap(path),
        set: async value => { store.sets.push({ path, value }); if (path in store.docs) store.docs[path] = { ...store.docs[path], ...value } },
    })
    const collection = name => {
        const query = { limit: () => query, get: async () => ({ empty: true, docs: [] }) }
        return { doc: id => doc(`${name}/${id}`), where: () => query }
    }
    return {
        adminDb: { collection, runTransaction: async fn => fn({ get: async () => snap('none'), set: () => {} }) },
        adminAuth: { getUserByEmail: async () => ({ uid: 'owner-1' }) },
    }
})

import { POST } from '@/app/api/createWedding/route'
import { isFreeBook, offersPrint, printCheckoutUrl, shortOf } from '@/lib/printPayment'
import { printPrice } from '@/lib/onboarding'
import { ownerWeddingView } from '@/lib/server/ownerViews'

async function pay(forId, total) {
    const body = JSON.stringify({
        id: 8001,
        status: 'processing',
        total,
        currency: 'ILS',
        billing: { email: 'buyer@example.test', first_name: 'Test', phone: '0500000000' },
        meta_data: [{ key: 'wt_balance_for', value: forId }],
    })
    const signature = createHmac('sha256', 'hook-test').update(Buffer.from(body)).digest('base64')
    const response = await POST(new Request('http://localhost/api/createWedding', { method: 'POST', body, headers: { 'x-wc-webhook-signature': signature } }))
    expect(response.status).toBe(200)
    return store.sets.find(s => s.path === `weddings/${forId}`)?.value
}
const toOwner = () => store.mails.find(mail => mail.to === 'shop@example.test')
const toCustomer = () => store.mails.find(mail => mail.to === 'owner@example.test')

beforeEach(() => {
    store.docs = {
        'weddings/freebook': { plan: 'free', ownerId: 'u1', ownerEmail: 'owner@example.test', celebrantName: 'נועם' },
        'weddings/deposit': { paymentStage: 'deposit', balanceDue: 600, ownerId: 'u2', ownerEmail: 'owner@example.test' },
    }
    store.sets.length = 0
    store.mails.length = 0
    store.closed.length = 0
    process.env.WC_WEBHOOK_SECRET = 'hook-test'
    process.env.MAIL_USER = 'shop@example.test'
    vi.spyOn(console, 'log').mockImplementation(() => {})
})
afterEach(() => { vi.restoreAllMocks() })

describe('the pay link of a free book', () => {
    it('names the book and asks the shop for the full price', () => {
        expect(printCheckoutUrl('ab_12')).toBe('https://weddingtales.co.il/checkout/?add-to-cart=6271&wt_bal=ab_12&wt_full=1')
    })

    it('is for books opened free, not for shop orders or deposits', () => {
        expect(isFreeBook({ plan: 'free' })).toBe(true)
        expect(isFreeBook({ createdVia: 'order' })).toBe(false)
        expect(isFreeBook({ plan: 'free', paymentStage: 'deposit' })).toBe(false)
        expect(isFreeBook(null)).toBe(false)
    })

    it('has its own button once a blessing is in, until it is paid', () => {
        expect(offersPrint({ plan: 'free' }, 1)).toBe(true)
        expect(offersPrint({ plan: 'free' }, 0)).toBe(false)
        expect(offersPrint({ plan: 'free', paymentStage: 'paid' }, 5)).toBe(false)
        expect(offersPrint({ createdVia: 'order' }, 5)).toBe(false)
    })

    it('the personal area is told the book is a free one', () => {
        expect(ownerWeddingView({ plan: 'free' }).plan).toBe('free')
    })

    it('knows what is missing from a payment', () => {
        const launch = Date.parse('2027-01-15T12:00:00+02:00')
        const after = Date.parse('2027-02-01T00:00:00+02:00')
        expect(shortOf({ plan: 'free' }, '600', launch)).toBe(192)
        expect(shortOf({ plan: 'free' }, '792.00', launch)).toBe(0)
        expect(shortOf({ plan: 'free' }, '792', after)).toBe(198)
        expect(shortOf({ plan: 'free' }, '990', after)).toBe(0)
        expect(shortOf({ paymentStage: 'deposit', balanceDue: 800 }, '600')).toBe(200)
        expect(shortOf({ paymentStage: 'deposit' }, '600')).toBe(0)
        expect(shortOf({ plan: 'free' }, undefined)).toBe(0)
    })
})

describe('the payment of a free book', () => {
    it('marks that book paid and counts as a sale', async () => {
        const written = await pay('freebook', String(printPrice()))

        expect(written).toMatchObject({ paymentStage: 'paid', balanceDue: 0, balanceOrderId: '8001' })
        expect(written.balanceShort).toBeUndefined()
        expect(store.closed).toEqual([expect.objectContaining({ phone: '0500000000', orderId: '8001', weddingId: 'freebook', amount: printPrice() })])
        expect(toOwner().subject).toContain('ספר שנפתח בחינם שולם')
        expect(toCustomer().subject).toContain('התשלום התקבל')
        expect(`${toCustomer().subject} ${toCustomer().text} ${toCustomer().html}`).not.toContain('יתרה')
    })

    it('says so when less than the price arrived', async () => {
        const written = await pay('freebook', '600')

        expect(written.balanceShort).toBe(printPrice() - 600)
        expect(toOwner().subject).toContain('שולם פחות מהמחיר')
        expect(toOwner().text).toContain(`חסרים ${printPrice() - 600} ₪`)
    })

    it('answers a repeated delivery of the same order without writing or mailing again', async () => {
        await pay('freebook', String(printPrice()))
        const mails = store.mails.length
        await pay('freebook', String(printPrice()))

        expect(store.mails).toHaveLength(mails)
        expect(store.sets.filter(s => s.path === 'weddings/freebook')).toHaveLength(1)
        // closeLeadOnPurchase keeps one marker per order id, so naming the same order again is not a second sale
        expect(new Set(store.closed.map(sale => sale.orderId))).toEqual(new Set(['8001']))
    })

    it('leaves the balance of a deposit as it was: no second sale, the same words', async () => {
        const written = await pay('deposit', '600')

        expect(written).toMatchObject({ paymentStage: 'paid' })
        expect(store.closed).toEqual([])
        expect(toOwner().subject).toContain('יתרה שולמה')
        expect(toCustomer().subject).toContain('היתרה שולמה')
    })
})
