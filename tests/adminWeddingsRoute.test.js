import { beforeEach, describe, expect, it, vi } from 'vitest'

const harness = vi.hoisted(() => {
    const weddings = new Map()
    const setCalls = []
    const verifyIdToken = vi.fn(async () => ({ email: 'admin@example.test' }))
    const reconcileWeddingSale = vi.fn(async () => ({ action: 'closed' }))
    const ref = id => ({
        get: vi.fn(async () => ({ exists: weddings.has(id), data: () => weddings.get(id) })),
        set: vi.fn(async (value, options) => {
            const current = weddings.get(id) || {}
            weddings.set(id, options?.merge ? { ...current, ...value } : value)
            setCalls.push({ id, value, options })
        }),
    })
    const contacts = new Map()
    const contact = id => ({
        get: async () => ({ exists: contacts.has(id), data: () => contacts.get(id) }),
        set: async value => { contacts.set(id, { ...contacts.get(id), ...value }) },
    })
    return {
        weddings, setCalls, verifyIdToken, reconcileWeddingSale,
        contacts,
        db: { collection: vi.fn(name => ({ doc: name === 'wedding_contacts' ? contact : ref })) },
        reset() {
            weddings.clear()
            contacts.clear()
            setCalls.length = 0
            verifyIdToken.mockClear()
            reconcileWeddingSale.mockReset()
            reconcileWeddingSale.mockResolvedValue({ action: 'closed' })
        },
    }
})

vi.mock('@/lib/firebaseAdmin', () => ({
    adminDb: harness.db,
    adminAuth: { verifyIdToken: harness.verifyIdToken },
}))
vi.mock('@/lib/superAdmin', () => ({ isSuperAdmin: () => true }))
vi.mock('@/lib/salesAgent/weddingSalesReconciliation', () => ({
    reconcileWeddingSale: harness.reconcileWeddingSale,
}))
vi.mock('@/lib/salesAgent/leads', () => ({ closeLeadOnPurchase: vi.fn() }))
vi.mock('firebase-admin/firestore', () => ({ FieldValue: { serverTimestamp: () => 'SERVER_TIME', delete: () => 'DELETE' } }))

import { PATCH } from '@/app/api/admin/weddings/route'

function request(body, token = 'admin-token') {
    return new Request('http://localhost/api/admin/weddings', {
        method: 'PATCH',
        headers: token ? { authorization: `Bearer ${token}`, 'content-type': 'application/json' } : { 'content-type': 'application/json' },
        body: JSON.stringify(body),
    })
}

beforeEach(() => {
    harness.reset()
    harness.weddings.set('wed-test-one', {
        ownerName: 'שם ישן', ownerPhone: '0526618184', ownerEmail: 'old@example.test',
        amountPaid: 990, currency: 'ILS', eventType: 'bar_mitzvah', celebrantName: 'אריאל',
    })
})

describe('admin wedding payment reconciliation', () => {
    it('persists owner name and updatedAt, then reconciles the complete stored wedding', async () => {
        const response = await PATCH(request({ weddingId: 'wed-test-one', patch: { ownerName: ' דנה כהן ' } }))
        expect(response.status).toBe(200)
        expect(harness.weddings.get('wed-test-one')).toMatchObject({ ownerName: 'דנה כהן', updatedAt: 'SERVER_TIME' })
        expect(harness.reconcileWeddingSale).toHaveBeenCalledWith('wed-test-one', expect.objectContaining({
            ownerName: 'דנה כהן', ownerPhone: '0526618184', amountPaid: 990, celebrantName: 'אריאל',
        }), expect.objectContaining({ closeLeadOnPurchase: expect.any(Function) }))
        await expect(response.json()).resolves.toEqual({
            success: true, updated: ['ownerName'], reconciliation: 'closed',
        })
    })

    it('keeps a saved number apart from the book, which anyone can read', async () => {
        await PATCH(request({ weddingId: 'wed-test-one', patch: { ownerPhone: '0500000007' } }))
        expect(harness.contacts.get('wed-test-one')).toMatchObject({ ownerPhone: '0500000007' })
        const written = harness.setCalls.find(call => call.id === 'wed-test-one').value
        expect(written).toMatchObject({ ownerPhone: 'DELETE', phoneNormalized: 'DELETE' })
        expect(JSON.stringify(written)).not.toContain('500000007')
    })

    it('does not clear a number for an empty box, only when asked to', async () => {
        const save = patch => PATCH(request({ weddingId: 'wed-test-one', patch }))
        await save({ ownerPhone: '', ownerEmail: 'a@example.test' })
        expect(harness.contacts.get('wed-test-one')).toEqual({ ownerEmail: 'a@example.test' })
        await save({ ownerEmail: '', ownerName: 'x' })
        expect(harness.contacts.get('wed-test-one')).toEqual({ ownerEmail: 'a@example.test' })
        await save({ ownerPhone: '', ownerPhoneClear: true })
        expect(harness.contacts.get('wed-test-one')).toMatchObject({ ownerPhone: '' })
    })

    describe('the phone of a book that changed owner', () => {
        const save = async patch => (await PATCH(request({ weddingId: 'wed-test-one', patch }))).json()
        const mark = () => harness.weddings.get('wed-test-one').ownerPhoneUnconfirmed
        beforeEach(() => { harness.weddings.set('wed-test-one', { ownerPhone: '050-0000001', ownerPhoneUnconfirmed: true, eventType: 'bar_mitzvah' }) })

        it('is confirmed when another one is saved, and the answer says so', async () => {
            expect(await save({ ownerPhone: '0500000002' })).toMatchObject({ success: true, ownerPhoneUnconfirmed: false })
            expect(mark()).toBe(false)
        })

        it('is confirmed when the same one is saved on purpose', async () => {
            await save({ ownerPhone: '0500000001', ownerPhoneConfirmed: true })
            expect(mark()).toBe(false)
            expect(harness.weddings.get('wed-test-one')).not.toHaveProperty('ownerPhoneConfirmed')
        })

        it.each([
            ['another field', { adminNotes: 'x' }],
            ['the same number along with another field', { ownerPhone: '0500000001', adminNotes: 'x' }],
            ['no number', { ownerPhone: '', ownerPhoneConfirmed: true }],
        ])('is not confirmed by saving %s', async (_, patch) => {
            expect(await save(patch)).not.toHaveProperty('ownerPhoneUnconfirmed')
            expect(mark()).toBe(true)
        })

        it('leaves an ordinary book without a mark', async () => {
            harness.weddings.set('wed-test-one', { ownerPhone: '0500000001' })
            await save({ ownerPhone: '0500000002' })
            expect(harness.weddings.get('wed-test-one')).not.toHaveProperty('ownerPhoneUnconfirmed')
        })
    })

    it('keeps the saved edit when reconciliation is temporarily unavailable', async () => {
        harness.reconcileWeddingSale.mockRejectedValueOnce(new Error('private provider body'))
        const response = await PATCH(request({ weddingId: 'wed-test-one', patch: { amountPaid: 1090 } }))
        expect(response.status).toBe(200)
        expect(harness.weddings.get('wed-test-one').amountPaid).toBe(1090)
        await expect(response.json()).resolves.toEqual({
            success: true, updated: ['amountPaid'], reconciliation: 'deferred',
        })
    })

    it('does not write or reconcile an unauthenticated request', async () => {
        const response = await PATCH(request({ weddingId: 'wed-test-one', patch: { amountPaid: 1090 } }, null))
        expect(response.status).toBe(403)
        expect(harness.setCalls).toHaveLength(0)
        expect(harness.reconcileWeddingSale).not.toHaveBeenCalled()
    })
})

// The viewer saves the super-admin's design changes here: the database rules let only
// the couple write their own event from the browser.
describe('admin design saves', () => {
    const stored = () => harness.weddings.get('wed-test-one')
    const save = patch => PATCH(request({ weddingId: 'wed-test-one', patch }))
    const cover = { coverImage: 'https://files.example.test/o/cover-1.png', coverImageScale: 128, coverTitle: 'ספר הברכות', coverSubtitle: null }

    it('saves the cover as sent, and says so', async () => {
        const response = await save({ coverDesign: cover })
        expect(response.status).toBe(200)
        expect(stored().coverDesign).toEqual(cover)
        expect((await response.json()).updated).toEqual(['coverDesign'])
        expect(harness.setCalls[0].options).toEqual({ merge: true })
    })

    it('saves a book design together with its preset link, and can clear the link', async () => {
        await save({ bookDesign: { template: 'classic' }, bookDesignPresetId: 'studio_abc123' })
        expect(stored()).toMatchObject({ bookDesign: { template: 'classic' }, bookDesignPresetId: 'studio_abc123' })
        const response = await save({ bookDesign: { template: 'classic', fontColor: '#111111' }, bookDesignPresetId: null })
        expect(stored().bookDesignPresetId).toBe(null)
        expect((await response.json()).updated).toEqual(['bookDesign', 'bookDesignPresetId'])
    })

    it('refuses a picture that was never uploaded, and a cover that is not a design', async () => {
        for (const bad of [{ coverImage: 'data:image/png;base64,AAAA' }, 'dark', [cover], null, { coverTitle: 'א'.repeat(13000) }]) {
            const response = await save({ coverDesign: bad })
            expect(response.status).toBe(400)
        }
        expect(harness.setCalls).toHaveLength(0)
    })

    it('never moves the preset link for a book design it did not save', async () => {
        const response = await save({ bookDesign: { note: 'x'.repeat(13000) }, bookDesignPresetId: null })
        expect(response.status).toBe(400)
        expect(harness.setCalls).toHaveLength(0)
    })

    it('does not touch the sales lead for a design change', async () => {
        const response = await save({ coverDesign: cover, bookDesign: { template: 'classic' }, bookDesignPresetId: null })
        expect(harness.reconcileWeddingSale).not.toHaveBeenCalled()
        expect((await response.json()).reconciliation).toBe('not_applicable')
    })

    it('still reconciles when a payment detail changes along with a design', async () => {
        await save({ coverDesign: cover, amountPaid: 1090 })
        expect(harness.reconcileWeddingSale).toHaveBeenCalledTimes(1)
    })
})
