// 23.12.2026: after a purchase the customer gets one link, /manage/<token>, in both e-mails. A paid order
// never fails over it: without a link the e-mails say what they said before.
import { createHmac } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const store = vi.hoisted(() => ({ docs: {}, mails: [], link: null, existing: [] }))
vi.mock('nodemailer', () => ({ default: { createTransport: () => ({ sendMail: async mail => { store.mails.push(mail) } }) } }))
vi.mock('firebase-admin/firestore', () => ({ FieldValue: { serverTimestamp: () => 'now', arrayUnion: (...v) => v, delete: () => 'DELETE' } }))
vi.mock('@/lib/salesAgent/leads', () => ({ closeLeadOnPurchase: async () => {} }))
vi.mock('@/lib/server/ownerLink', () => ({ ownerManageLink: (...args) => store.link(...args) }))
vi.mock('@/lib/firebaseAdmin', () => {
    const doc = path => ({
        id: path.split('/')[1],
        get: async () => ({ exists: path in store.docs, data: () => store.docs[path] }),
        set: async value => { store.docs[path] = { ...store.docs[path], ...value } },
    })
    const collection = name => {
        const query = field => ({ limit: () => query(field), get: async () => ({ empty: field !== 'orderId' || !store.existing.length, docs: store.existing }) })
        return { doc: id => doc(`${name}/${id}`), where: field => query(field) }
    }
    return {
        adminDb: { collection, runTransaction: async fn => fn({ get: async ref => ref.get(), set: () => {} }) },
        adminAuth: { getUserByEmail: async () => ({ uid: 'owner-1' }) },
    }
})

import { POST } from '@/app/api/createWedding/route'

const LINK = `https://app.weddingtales.co.il/manage/${'T'.repeat(43)}`

async function order(meta) {
    const body = JSON.stringify({
        id: 7001, status: 'processing', total: '690', currency: 'ILS',
        billing: { email: 'buyer@example.test', first_name: 'Test' },
        meta_data: meta,
    })
    const signature = createHmac('sha256', 'hook-test').update(Buffer.from(body)).digest('base64')
    return POST(new Request('http://localhost/api/createWedding', { method: 'POST', body, headers: { 'x-wc-webhook-signature': signature } }))
}
const newOrder = () => order([{ key: 'wt_event', value: 'birthday' }, { key: 'wt_name1', value: 'רות' }])
const mailTo = address => store.mails.find(mail => mail.to === address)

beforeEach(() => {
    store.docs = { 'weddings/w1': { plan: 'free', ownerId: 'u1', ownerEmail: 'owner@example.test', celebrantName: 'נועם' } }
    store.mails.length = 0
    store.existing = []
    store.link = vi.fn(async () => LINK)
    process.env.WC_WEBHOOK_SECRET = 'hook-test'
    process.env.MAIL_USER = 'shop@example.test'
    vi.spyOn(console, 'log').mockImplementation(() => {})
})
afterEach(() => { vi.restoreAllMocks() })

describe('the e-mails after a purchase', () => {
    it('the first one carries the one link, for the book that was just opened', async () => {
        expect((await newOrder()).status).toBe(200)

        const mail = mailTo('buyer@example.test')
        expect(mail.html).toContain(`href="${LINK}"`)
        expect(mail.text).toContain(LINK)
        expect(mail.html).not.toMatch(/\/w\/|\/login|\/enter|\/book\/|wa\.me\/\?text/)
        expect(store.link).toHaveBeenCalledWith('7001', expect.objectContaining({ by: 'order' }))
        // the event document is readable by anyone
        expect(JSON.stringify(store.docs['weddings/7001'])).not.toContain('TTT')
    })

    it('a first e-mail sent late carries the same link', async () => {
        const wedding = { ownerEmail: 'owner@example.test', ownerId: 'u1', slug: 's', digitalTokens: ['v'] }
        store.existing = [{ id: 'w7', data: () => wedding }]
        store.docs['ordersLocks/7001'] = { status: 'failed' }

        expect((await newOrder()).status).toBe(200)

        expect(mailTo('owner@example.test').html).toContain(`href="${LINK}"`)
        expect(store.link).toHaveBeenCalledWith('w7', expect.objectContaining({ by: 'order' }))
    })

    it('the payment one opens the same link, and goes to the owner of the book and not to whoever paid', async () => {
        await order([{ key: 'wt_balance_for', value: 'w1' }])

        const mail = mailTo('owner@example.test')
        expect(mail.html).toContain(`href="${LINK}"`)
        expect(mail.html).toContain('לניהול הספר')
        expect(mail.html).not.toContain('כניסה לאזור האישי')
        expect(store.mails.filter(m => JSON.stringify(m).includes('TTT'))).toEqual([mail])
    })

    it('go out with what they link today when there is no link, and the order is still done', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        store.link = vi.fn(async () => { throw new Error('down') })

        expect((await newOrder()).status).toBe(200)
        await order([{ key: 'wt_balance_for', value: 'w1' }])

        expect(mailTo('buyer@example.test').html).toContain('שליחה לאורחים בוואטסאפ')
        expect(mailTo('buyer@example.test').html).toContain('/wedding/7001/portal?view=poster')
        expect(mailTo('owner@example.test').html).toContain('כניסה לאזור האישי')
        expect(store.docs['ordersLocks/7001'].status).toBe('done')
        expect(warn).toHaveBeenCalled()
    })
})
