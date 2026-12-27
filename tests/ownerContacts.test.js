// The phone numbers of a book are kept apart from the book, which anyone can read.
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/firebaseAdmin', () => ({ adminDb: {} }))

import { booksOfPhone, noPublic, withContact } from '@/lib/server/ownerContacts'

const fakeDb = data => ({
    collection: name => {
        const snap = id => ({ id, exists: data.has(`${name}/${id}`), data: () => data.get(`${name}/${id}`) })
        const ids = () => [...data.keys()].filter(key => key.startsWith(`${name}/`)).map(key => key.slice(name.length + 1))
        return {
            doc: id => ({ get: async () => snap(id) }),
            where: (field, _op, values) => ({ get: async () => ({ docs: ids().map(snap).filter(doc => values.includes(doc.data()[field])) }) }),
        }
    },
})
const phone = '972500000001'
const variants = [phone, '0500000001']

describe('the books of a number', () => {
    it('finds a book whose number is kept apart, and one written before the move', async () => {
        const db = fakeDb(new Map([
            ['weddings/new', { slug: 'n' }], ['wedding_contacts/new', { ownerPhone: phone }],
            ['weddings/old', { slug: 'o', ownerPhone: '0500000001' }],
        ]))
        const books = await booksOfPhone(variants, { db })
        expect(books.map(book => book.id).sort()).toEqual(['new', 'old'])
        expect(books.every(book => variants.includes(book.data().ownerPhone))).toBe(true)
    })

    it('counts a book once, and drops a number since changed or cleared', async () => {
        const db = fakeDb(new Map([
            ['weddings/both', { ownerPhone: phone }], ['wedding_contacts/both', { ownerPhone: phone }],
            ['weddings/changed', { ownerPhone: phone }], ['wedding_contacts/changed', { ownerPhone: '972500000009' }],
            ['weddings/cleared', { ownerPhone: phone }], ['wedding_contacts/cleared', { ownerPhone: '' }],
        ]))
        expect((await booksOfPhone(variants, { db })).map(book => book.id)).toEqual(['both'])
    })

    it('puts the details back where the server reads them, and takes them off a book write', () => {
        const shipping = { city: 'x', phone: '0500000002' }
        const book = withContact({ printOrder: { luluStatus: 'CREATED' } }, { ownerPhone: phone, ownerEmail: 'a@example.test', shipping })
        expect(book).toEqual({ ownerPhone: phone, ownerEmail: 'a@example.test', printOrder: { luluStatus: 'CREATED', shippingAddress: shipping } })
        expect(Object.keys(noPublic('ownerPhone', 'ownerEmail'))).toEqual(['ownerPhone', 'phoneNormalized', 'ownerEmail'])
    })
})
