// The admin's messages to an owner carry the one link of the book, made only for one that goes out.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const LINK = `https://app.weddingtales.co.il/manage/${'T'.repeat(43)}`
const store = vi.hoisted(() => ({ books: {}, link: vi.fn(), mails: [], writes: [], contacts: [] }))
vi.mock('@/lib/server/ownerLink', () => ({ ownerManageLink: store.link }))
vi.mock('nodemailer', () => ({ default: { createTransport: () => ({ sendMail: async mail => { store.mails.push(mail) } }) } }))
vi.mock('firebase-admin/firestore', () => ({ FieldValue: { serverTimestamp: () => 'NOW', arrayUnion: (...v) => v, delete: () => 'DELETE' } }))
vi.mock('@/lib/superAdmin', () => ({ isSuperAdmin: () => true }))
vi.mock('@/lib/firebaseAdmin', () => ({
    adminAuth: { verifyIdToken: async () => ({ email: 'admin@example.test' }) },
    adminDb: {
        collection: name => ({
            get: async () => ({ docs: name === 'weddings' ? Object.entries(store.books).map(([id, b]) => ({ id, data: () => b })) : [] }),
            add: async value => { store.writes.push(value) },
            doc: id => ({
                get: async () => ({ id, exists: name === 'weddings' && Boolean(store.books[id]), data: () => store.books[id] }),
                set: async value => { (name === 'wedding_contacts' ? store.contacts : store.writes).push(value) },
            }),
        }),
    },
}))

import { POST } from '@/app/api/admin/email/route'
import { DEFAULT_TEMPLATES } from '@/lib/emailEngine'

const op = async body => (await POST(new Request('http://x/api/admin/email', {
    method: 'POST', headers: { authorization: 'Bearer t', 'content-type': 'application/json' }, body: JSON.stringify(body),
}))).json()
const book = extra => ({ ownerName: 'דנה', celebrantName: 'נועם', slug: 'noam', digitalTokens: ['view'], ownerPhone: '0500000001', ownerEmail: 'owner@example.test', greetingsCount: 3, ...extra })
const PORTAL = { subject: 'שלום', body: 'הנה: {{portalButton}} {{portalLink}}' }
const all = { type: 'all' }

beforeEach(() => {
    store.books = { w1: book() }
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

describe('the preview of a quick message', () => {
    it.each([
        ['with the number of the owner', {}, true],
        ['with only the old phone field', { ownerPhone: '', phone: '0500000002' }, false],
        ['with no number', { ownerPhone: '' }, true],
        ['in another language', { locale: 'en' }, true],
        ['with the number of the owner before this one', { ownerPhoneUnconfirmed: true }, false],
    ])('is what is mailed, for a book %s', async (_, extra, asked) => {
        store.books.w1 = book(extra)
        if (extra.locale) store.link.mockRejectedValue(new Error('not a Hebrew book'))
        for (const kind of ['details', 'arrived', 'shipped']) {
            const preview = await op({ op: 'quickPreview', weddingId: 'w1', kind })
            await op({ op: 'quickSend', weddingId: 'w1', kind })
            const mail = store.mails.at(-1)
            expect({ subject: preview.subject, html: preview.html, to: preview.to }).toEqual({ subject: mail.subject, html: mail.html, to: mail.to })
        }
        expect(store.mails).toHaveLength(3)
        if (!asked) expect(store.link).not.toHaveBeenCalled()
    })
})

describe('a book that changed owner', () => {
    it('gives no link to its number until a phone is saved', async () => {
        store.books.w1 = book({ ownerPhoneUnconfirmed: true })
        const { text, waLink } = await op({ op: 'quickPreview', weddingId: 'w1', kind: 'details' })
        expect(text + waLink).not.toContain('manage')
        await op({ op: 'setPhone', weddingId: 'w1', phone: ' ' })
        await op({ op: 'setPhone', weddingId: 'w1', phone: '0500000009' })
        // the number is kept apart, and none is left on the public book
        expect(store.contacts).toEqual([{ ownerPhone: '' }, { ownerPhone: '0500000009' }])
        expect(store.writes).toEqual([{ ownerPhone: 'DELETE', phoneNormalized: 'DELETE' }, { ownerPhone: 'DELETE', phoneNormalized: 'DELETE', ownerPhoneUnconfirmed: false }])
    })
})

describe('the mails to many', () => {
    // Their words are saved in the database, and speak of filling in details and choosing a design.
    it.each(['הקמה — יום-יומיים אחרי הרכישה', 'המדריך המלא — כל ההוראות והקישורים'])('«%s» opens the personal area it speaks of', async name => {
        const { subject, body } = DEFAULT_TEMPLATES.find(template => template.name === name)
        expect((await op({ op: 'send', segment: all, subject, body })).result).toMatchObject({ sent: 1, failed: 0 })
        expect(store.mails[0].html).toContain('/wedding/w1/portal')
        expect(store.mails[0].html).toContain('לעמוד הניהול שלכם')
        expect(store.mails[0].html).not.toContain('/manage/')
        expect(store.link).not.toHaveBeenCalled()
    })

    it('make no link on a preview or on a test send', async () => {
        expect((await op({ op: 'preview', segment: all, ...PORTAL })).preview.html).toContain('/wedding/sample/portal')
        await op({ op: 'sendTest', to: 'admin@example.test', ...PORTAL })
        expect(store.link).not.toHaveBeenCalled()
        expect(store.mails.at(-1).html).toContain('/wedding/sample/portal')
    })

    it('list WhatsApp messages with the personal area too', async () => {
        const { items } = await op({ op: 'waRecipients', segment: all, ...PORTAL })
        expect(decodeURIComponent(items[0].waLink)).toContain('/wedding/w1/portal')
        expect(store.link).not.toHaveBeenCalled()
    })
})
