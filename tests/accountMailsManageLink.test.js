// The two mails the admin's account actions send, and what a change of owner does to the links of a book.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const LINK = `https://app.weddingtales.co.il/manage/${'T'.repeat(43)}`
const store = vi.hoisted(() => ({ order: [], book: null, users: {}, link: vi.fn(), revoke: vi.fn(), mails: [] }))
vi.mock('@/lib/server/ownerLink', () => ({ ownerManageLink: store.link, revokeManageLinks: store.revoke }))
vi.mock('nodemailer', () => ({ default: { createTransport: () => ({ sendMail: async mail => { store.mails.push(mail) } }) } }))
vi.mock('firebase-admin/firestore', () => ({ FieldValue: { serverTimestamp: () => 'NOW', arrayUnion: (...v) => v, delete: () => 'DELETE' } }))
vi.mock('@/lib/superAdmin', () => ({ isSuperAdmin: () => true }))
vi.mock('@/lib/firebaseAdmin', () => {
    const none = { limit: () => ({ get: async () => ({ empty: true }) }) }
    return {
        adminAuth: {
            verifyIdToken: async () => ({ email: 'admin@example.test' }),
            getUserByEmail: async email => { if (!store.users[email]) throw Object.assign(new Error('none'), { code: 'auth/user-not-found' }); return store.users[email] },
            createUser: async () => ({ uid: 'fresh' }),
        },
        adminDb: { collection: name => (name === 'wedding_contacts' ? { doc: () => ({ get: async () => ({ exists: false }), set: async () => {} }) } : {
            where: () => none,
            doc: () => ({ id: 'w1', get: async () => ({ exists: Boolean(store.book), data: () => store.book }), set: async value => { store.order.push('moved'); store.book = { ...store.book, ...value } } }),
        }) },
    }
})

import { POST as transfer } from '@/app/api/admin/transfer-owner/route'
import { POST as createUser } from '@/app/api/admin/create-user/route'

const call = async (route, body) => (await route(new Request('http://x/api', {
    method: 'POST', headers: { authorization: 'Bearer t', 'content-type': 'application/json' }, body: JSON.stringify(body),
}))).json()
const move = extra => call(transfer, { weddingId: 'w1', email: 'new@example.test', ...extra })
let said

beforeEach(() => {
    store.order.length = 0
    store.mails.length = 0
    store.users = {}
    store.book = { ownerId: 'old', ownerEmail: 'old@example.test', celebrantName: 'נועם' }
    store.link.mockReset().mockImplementation(async () => { store.order.push('made'); return LINK })
    store.revoke.mockReset().mockImplementation(async () => { store.order.push('revoked'); return 1 })
    said = ['log', 'warn', 'error'].map(level => vi.spyOn(console, level).mockImplementation(() => {}))
})
const quiet = answer => expect(JSON.stringify([answer, store.book, said.map(spy => spy.mock.calls)])).not.toContain('/manage/')

describe('a change of owner', () => {
    it('ends the old links first, and only then makes one for the new owner', async () => {
        const answer = await move()
        expect(store.order).toEqual(['revoked', 'moved', 'made'])
        expect(store.revoke).toHaveBeenCalledWith('w1', { by: 'admin@example.test' })
        expect(answer).toMatchObject({ ok: true, oldLinksRevoked: true, emailSent: true })
        expect(store.mails[0]).toMatchObject({ to: 'new@example.test', html: expect.stringContaining(`href="${LINK}"`) })
        expect(store.mails[0].html).toContain('סיסמה:')
        expect(store.mails[0].html).not.toContain('/login')
        quiet(answer)
    })

    it('keeps the phone, and marks it as not confirmed for the new owner', async () => {
        store.book.ownerPhone = '0500000001'
        for (const revoke of [async () => 1, async () => { throw new Error('down') }]) {
            store.revoke.mockImplementation(revoke)
            delete store.book.ownerPhoneUnconfirmed
            await move({ notify: false })
            expect(store.book).toMatchObject({ ownerPhone: '0500000001', ownerPhoneUnconfirmed: true })
            // the new owner's address is not written on the book, which anyone can read
            expect(store.book.ownerEmail).toBe('DELETE')
        }
    })

    it('gives the new owner no link when the old ones could not be ended, and says so', async () => {
        store.revoke.mockRejectedValue(new Error('down'))
        const answer = await move()
        expect(answer).toMatchObject({ ok: true, oldLinksRevoked: false })
        expect(store.link).not.toHaveBeenCalled()
        expect(store.mails[0].html).toContain('/login')
    })

    it('ends the old links without a mail too, and makes none', async () => {
        expect(await move({ notify: false })).toMatchObject({ oldLinksRevoked: true, emailSent: false })
        expect(store.revoke).toHaveBeenCalled()
        expect(store.link).not.toHaveBeenCalled()
    })

    it('leaves the links alone when nothing moves', async () => {
        store.users['old@example.test'] = { uid: 'old' }
        expect(await move({ email: 'old@example.test' })).toMatchObject({ ok: false, code: 'same-owner' })
        expect(store.revoke).not.toHaveBeenCalled()
    })

    it('sends the sign-in page when a new link cannot be made', async () => {
        store.link.mockRejectedValue(new Error('down'))
        expect(await move()).toMatchObject({ ok: true, emailSent: true })
        expect(store.mails[0].html).toContain('/login')
    })
})

describe('an account the admin opens', () => {
    it('gets the one link in place of the sign-in line, and keeps the password line', async () => {
        const answer = await call(createUser, { email: 'New@example.test', brideName: 'דנה' })
        expect(store.mails[0].to).toBe('new@example.test')
        expect(store.mails[0].html).toContain(`href="${LINK}"`)
        expect(store.mails[0].html).toContain('<b>סיסמה:</b>')
        expect(store.mails[0].html).not.toContain('/login')
        quiet(answer)
    })

    it('gets the sign-in line when there is no link', async () => {
        store.link.mockRejectedValue(new Error('down'))
        expect(await call(createUser, { email: 'new@example.test' })).toMatchObject({ success: true })
        expect(store.mails[0].html).toContain('להתחברות למערכת')
    })
})
