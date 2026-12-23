// The admin's messages to an owner carry the one link of the book, made only for one that goes out.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const LINK = `https://app.weddingtales.co.il/manage/${'T'.repeat(43)}`
const store = vi.hoisted(() => ({ books: {}, link: vi.fn(), existing: new Map(), mails: [], writes: [] }))
vi.mock('@/lib/server/ownerLink', () => ({ ownerManageLink: store.link, existingManageLinks: async () => store.existing }))
vi.mock('nodemailer', () => ({ default: { createTransport: () => ({ sendMail: async mail => { store.mails.push(mail) } }) } }))
vi.mock('firebase-admin/firestore', () => ({ FieldValue: { serverTimestamp: () => 'NOW', arrayUnion: (...v) => v } }))
vi.mock('@/lib/superAdmin', () => ({ isSuperAdmin: () => true }))
vi.mock('@/lib/firebaseAdmin', () => ({
    adminAuth: { verifyIdToken: async () => ({ email: 'admin@example.test' }) },
    adminDb: {
        collection: name => ({
            get: async () => ({ docs: name === 'weddings' ? Object.entries(store.books).map(([id, b]) => ({ id, data: () => b })) : [] }),
            add: async value => { store.writes.push(value) },
            doc: id => ({
                get: async () => ({ id, exists: name === 'weddings' && Boolean(store.books[id]), data: () => store.books[id] }),
                set: async value => { store.writes.push(value) },
            }),
        }),
    },
}))

import { POST } from '@/app/api/admin/email/route'

const op = async body => (await POST(new Request('http://x/api/admin/email', {
    method: 'POST', headers: { authorization: 'Bearer t', 'content-type': 'application/json' }, body: JSON.stringify(body),
}))).json()
const book = extra => ({ ownerName: 'דנה', celebrantName: 'נועם', slug: 'noam', digitalTokens: ['view'], ownerPhone: '0500000001', ownerEmail: 'owner@example.test', greetingsCount: 3, ...extra })
const PORTAL = { subject: 'שלום', body: 'הנה: {{portalButton}} {{portalLink}}' }
const all = { type: 'all' }

beforeEach(() => {
    store.books = { w1: book() }
    store.existing = new Map()
    store.mails.length = 0
    store.writes.length = 0
    store.link.mockReset().mockResolvedValue(LINK)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
})

describe('the quick messages', () => {
    it.each(['details', 'arrived'])('%s carries the one link, and neither the view nor the guest link', async kind => {
        const { text, waLink } = await op({ op: 'quickPreview', weddingId: 'w1', kind })
        expect(text).toContain(`לניהול הספר (${LINK})`)
        expect(text).toContain('בלי סיסמה')
        expect(text).toContain('לא לאורחים')
        expect(text).not.toMatch(/מספר הנייד|\/book\/view|\/w\/noam|\/portal/)
        expect(decodeURIComponent(waLink)).toContain(LINK)

        await op({ op: 'quickSend', weddingId: 'w1', kind })
        expect(store.mails[0]).toMatchObject({ to: 'owner@example.test', html: expect.stringContaining(`href="${LINK}"`) })
        expect(JSON.stringify(store.writes)).not.toContain('/manage/')
    })

    it.each(['details', 'arrived'])('%s says what it said when the link cannot be made', async kind => {
        store.link.mockRejectedValue(new Error('down'))
        const { text } = await op({ op: 'quickPreview', weddingId: 'w1', kind })
        expect(text).toContain('/wedding/w1/book/view')
        expect(text).not.toContain('לא לאורחים')
        if (kind === 'details') expect(text).toMatch(/מספר הנייד[\s\S]*\/wedding\/w1\/portal[\s\S]*\/w\/noam/)
    })

    it('makes no link for a message without one, or for a number the book does not name as the owner\'s', async () => {
        await op({ op: 'quickPreview', weddingId: 'w1', kind: 'shipped' })
        store.books.w1 = book({ ownerPhone: '', phone: '0500000002' })
        expect((await op({ op: 'quickPreview', weddingId: 'w1', kind: 'details' })).text).toContain('/portal')
        expect(store.link).not.toHaveBeenCalled()
    })
})

describe('the mails to many', () => {
    it('open the one link with the portal variables, and keep it out of the subject, which is recorded', async () => {
        await op({ op: 'send', segment: all, subject: 'כאן {{portalLink}}', body: PORTAL.body })
        expect(store.mails[0].html).toContain(`href="${LINK}"`)
        expect(store.mails[0].html).toContain('>לניהול הספר</a>')
        expect(store.mails[0].subject).toBe('כאן https://app.weddingtales.co.il/wedding/w1/portal')
        expect(JSON.stringify(store.writes)).not.toContain('/manage/')
    })

    it('go out with the portal when there is no link', async () => {
        store.link.mockRejectedValue(new Error('down'))
        expect((await op({ op: 'send', segment: all, ...PORTAL })).result).toMatchObject({ sent: 1, failed: 0 })
        expect(store.mails[0].html).toContain('/wedding/w1/portal')
        expect(store.mails[0].html).toContain('לעמוד הניהול שלכם')
    })

    it('make no link when they do not use it, on a preview, or on a test send', async () => {
        await op({ op: 'send', segment: all, subject: 'שלום', body: '{{guestLink}} {{loginLink}} {{viewButton}}' })
        expect((await op({ op: 'preview', segment: all, ...PORTAL })).preview.html).toContain('/wedding/sample/portal')
        await op({ op: 'sendTest', to: 'admin@example.test', ...PORTAL })
        expect(store.link).not.toHaveBeenCalled()
        expect(store.mails.at(-1).html).toContain('/wedding/sample/portal')
    })

    it('list WhatsApp messages with a link that is there already, and make none', async () => {
        store.books = { w1: book(), w2: book(), w3: book({ ownerPhone: '', phone: '0500000003' }), w4: book({ locale: 'en' }) }
        store.existing = new Map(['w1', 'w3', 'w4'].map(id => [id, LINK]))
        const { items } = await op({ op: 'waRecipients', segment: all, ...PORTAL })
        const text = id => decodeURIComponent(items.find(item => item.id === id).waLink)
        expect(text('w1')).toContain(LINK)
        for (const id of ['w2', 'w3', 'w4']) expect(text(id)).toContain(`/wedding/${id}/portal`)
        expect(store.link).not.toHaveBeenCalled()
    })
})
