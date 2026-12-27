// 1.12.2026, the owner: a birthday book is written from home through a link. A paid
// birthday order opens on the "straight into the book" blessing page; other events
// open as before.
import { createHmac } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const store = vi.hoisted(() => ({ sets: [], mails: [] }))
vi.mock('nodemailer', () => ({ default: { createTransport: () => ({ sendMail: async mail => { store.mails.push(mail) } }) } }))
vi.mock('firebase-admin/firestore', () => ({ FieldValue: { serverTimestamp: () => 'now', arrayUnion: (...v) => v, delete: () => 'DELETE' } }))
vi.mock('@/lib/salesAgent/leads', () => ({ closeLeadOnPurchase: async () => {} }))
vi.mock('@/lib/firebaseAdmin', () => {
    const none = { exists: false, data: () => undefined }
    const doc = path => ({
        path,
        get: async () => none,
        set: async value => { store.sets.push({ path, value }) },
    })
    const collection = name => {
        const query = { limit: () => query, get: async () => ({ empty: true, docs: [] }) }
        return { doc: id => doc(`${name}/${id}`), where: () => query, get: query.get }
    }
    return {
        adminDb: { collection, runTransaction: async fn => fn({ get: async () => none, set: () => {} }) },
        adminAuth: { getUserByEmail: async () => ({ uid: 'owner-1' }) },
    }
})

import { POST } from '@/app/api/createWedding/route'

async function order(event) {
    const body = JSON.stringify({
        id: 7001,
        status: 'processing',
        total: '190',
        currency: 'ILS',
        billing: { email: 'buyer@example.test', first_name: 'Test', last_name: 'Buyer', phone: '0500000003' },
        meta_data: [{ key: 'wt_event', value: event }, { key: 'wt_name1', value: 'רות' }],
    })
    const signature = createHmac('sha256', 'hook-test').update(Buffer.from(body)).digest('base64')
    const response = await POST(new Request('http://localhost/api/createWedding', { method: 'POST', body, headers: { 'x-wc-webhook-signature': signature } }))
    expect(response.status).toBe(200)
    return store.sets.find(s => s.path === 'weddings/7001' && s.value.createdVia === 'order').value
}

beforeEach(() => {
    store.sets.length = 0
    store.mails.length = 0
    process.env.WC_WEBHOOK_SECRET = 'hook-test'
    vi.spyOn(console, 'log').mockImplementation(() => {})
})
afterEach(() => { vi.restoreAllMocks() })

describe('the event a paid order opens', () => {
    it('keeps the buyer\'s number and e-mail apart from the book, which anyone can read', async () => {
        await order('birthday')

        expect(store.sets.find(s => s.path === 'wedding_contacts/7001').value).toEqual({ ownerPhone: '0500000003', ownerEmail: 'buyer@example.test' })
        const onBook = store.sets.filter(s => s.path === 'weddings/7001')
        expect(JSON.stringify(onBook)).not.toContain('0500000003')
        expect(JSON.stringify(onBook)).not.toContain('buyer@example.test')
    })

    it('opens a birthday on the page where the guest writes straight into the book', async () => {
        const wedding = await order('birthday')

        expect(wedding.eventType).toBe('birthday')
        expect(wedding.designVariant).toBe('book')
        // the owner can still pick another look in the studio, which clears the variant
        expect(wedding.guestDesign).toBeTruthy()
    })

    it.each(['bar', 'bat', 'wedding'])('opens a %s order on the same page', async event => {
        const wedding = await order(event)

        expect(wedding.designVariant).toBe('book')
    })
})
