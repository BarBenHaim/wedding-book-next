import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/firebaseAdmin', () => ({ adminDb: null }))
vi.mock('firebase-admin/firestore', () => ({ FieldValue: { serverTimestamp: () => 'NOW', arrayUnion: (...v) => v } }))

import { bookOfPhone, existingManageLinks, isForeignBook, matchBookOfPhone, ownerManageLink, revokeManageLinks } from '@/lib/server/ownerLink'

const PHONE = '972500000001'
const OLD = 'A'.repeat(43)
const NEW = 'B'.repeat(43)
const at = ms => ({ toMillis: () => ms })

// Transactions run one after the other, as they do on a document both of them read and write.
function fakeDb(seed) {
    const rows = new Map(Object.entries(seed))
    const ref = path => ({
        path,
        get: async () => ({ id: path.split('/')[1], exists: rows.has(path), data: () => rows.get(path) }),
        update: async value => { rows.set(path, { ...rows.get(path), ...value }) },
    })
    const collection = name => ({
        doc: id => ref(`${name}/${id}`),
        where: (field, op, value) => ({
            get: async () => ({
                docs: [...rows].filter(([path, row]) => path.startsWith(`${name}/`) && (op === 'in' ? value.includes(row[field]) : row[field] === value))
                    .map(([path, row]) => ({ id: path.split('/')[1], data: () => row })),
            }),
        }),
    })
    let queue = Promise.resolve()
    return {
        rows,
        collection,
        runTransaction: work => {
            const run = queue.then(async () => {
                const writes = []
                const result = await work({
                    get: target => target.get(),
                    set: (target, value) => writes.push([target.path, value]),
                    update: (target, value) => writes.push([target.path, { ...rows.get(target.path), ...value }]),
                })
                for (const [path, value] of writes) rows.set(path, value)
                return result
            })
            queue = run.catch(() => {})
            return run
        },
    }
}
const links = db => [...db.rows].filter(([path]) => path.startsWith('arrange_links/')).map(([path, row]) => ({ token: path.split('/')[1], ...row }))
const book = extra => ({ ownerPhone: '050-0000001', digitalTokens: ['view'], ...extra })

beforeEach(() => {
    vi.restoreAllMocks()
    delete process.env.NEXT_PUBLIC_BASE_URL
})

describe('the link of a book', () => {
    it('is the newest active manage link, and nothing is written', async () => {
        const db = fakeDb({
            'weddings/w1': book(),
            [`arrange_links/${OLD}`]: { weddingId: 'w1', scope: 'manage', createdAt: at(1) },
            [`arrange_links/${NEW}`]: { weddingId: 'w1', scope: 'manage', createdAt: at(5) },
            [`arrange_links/${'C'.repeat(43)}`]: { weddingId: 'w1', scope: 'manage', createdAt: at(9), revokedAt: at(10) },
            [`arrange_links/${'D'.repeat(43)}`]: { weddingId: 'w1', createdAt: at(9) },
            [`arrange_links/${'E'.repeat(43)}`]: { weddingId: 'w2', scope: 'manage', createdAt: at(9) },
        })
        const before = structuredClone([...db.rows.keys()])

        expect(await ownerManageLink('w1', { by: 'bot', db })).toBe(`https://app.weddingtales.co.il/manage/${NEW}`)
        expect([...db.rows.keys()]).toEqual(before)
        expect(db.rows.get('weddings/w1')).toEqual(book())
    })

    it('is made once when there is none, even for two messages at once', async () => {
        const db = fakeDb({ 'weddings/w1': book() })

        const [a, b] = await Promise.all([ownerManageLink('w1', { by: 'bot', db }), ownerManageLink('w1', { by: 'bot', db })])

        expect(a).toBe(b)
        expect(links(db)).toEqual([{
            token: a.split('/manage/')[1], weddingId: 'w1', scope: 'manage', createdAt: 'NOW', createdBy: 'bot',
            revokedAt: null, lastUsedAt: null, saves: 0,
        }])
    })

    it('leaves only a time on the book, which anyone can read', async () => {
        const db = fakeDb({ 'weddings/w1': book() })
        const url = await ownerManageLink('w1', { by: 'order', db })

        expect(db.rows.get('weddings/w1')).toEqual({ ...book(), manageLinkMadeAt: 'NOW' })
        expect(JSON.stringify(db.rows.get('weddings/w1'))).not.toContain(url.split('/manage/')[1])
    })

    it('is still given when the view token cannot be made, without naming it in the log', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const db = fakeDb({ 'weddings/w1': book({ digitalTokens: [] }) })
        const collection = db.collection
        db.collection = name => ({ ...collection(name), doc: id => ({ ...collection(name).doc(id), update: async () => { throw new Error('down') } }) })

        const url = await ownerManageLink('w1', { by: 'bot', db })

        expect(url).toContain('/manage/')
        expect(JSON.stringify(warn.mock.calls)).not.toContain(url.split('/manage/')[1])
    })

    it('is not given for a book in another language, whose owner cannot read the page', async () => {
        const db = fakeDb({ 'weddings/w1': book({ locale: 'en' }), [`arrange_links/${OLD}`]: { weddingId: 'w1', scope: 'manage', createdAt: at(1) } })
        await expect(ownerManageLink('w1', { by: 'order', db })).rejects.toThrow('not a Hebrew book')
        const hebrew = fakeDb({ 'weddings/w1': book({ locale: 'he' }) })
        expect(await ownerManageLink('w1', { by: 'order', db: hebrew })).toContain('/manage/')
    })

    it('is not made for a book that does not exist, or after the time is up', async () => {
        const db = fakeDb({ 'weddings/w1': book() })
        await expect(ownerManageLink('gone', { by: 'bot', db })).rejects.toThrow()
        await expect(ownerManageLink('w1', { by: 'bot', deadlineAtMs: Date.now() - 1, db })).rejects.toThrow()
        expect(links(db)).toEqual([])
    })
})

describe('ending the links of a book', () => {
    const seed = () => fakeDb({
        'weddings/w1': book(),
        [`arrange_links/${OLD}`]: { weddingId: 'w1', scope: 'manage', createdAt: at(1) },
        [`arrange_links/${NEW}`]: { weddingId: 'w1', scope: 'manage', createdAt: at(5) },
        [`arrange_links/${'C'.repeat(43)}`]: { weddingId: 'w1', scope: 'manage', createdAt: at(9), revokedAt: 'THEN' },
        [`arrange_links/${'E'.repeat(43)}`]: { weddingId: 'w2', scope: 'manage', createdAt: at(9) },
    })

    it('ends every active one of this book and no other, and the next one is new', async () => {
        const db = seed()
        expect(await revokeManageLinks('w1', { by: 'admin@example.test', db })).toBe(2)
        const row = token => db.rows.get(`arrange_links/${token}`)
        for (const token of [OLD, NEW]) expect(row(token)).toMatchObject({ weddingId: 'w1', revokedAt: 'NOW', revokedBy: 'admin@example.test' })
        expect(row('C'.repeat(43)).revokedAt).toBe('THEN')
        expect(row('E'.repeat(43)).revokedAt).toBeUndefined()
        const next = await ownerManageLink('w1', { by: 'mail', db })
        for (const token of [OLD, NEW]) expect(next).not.toContain(token)
    })

    it('marks the phone in the same step: it is the old owner\'s until one is saved', async () => {
        const db = seed()
        await revokeManageLinks('w1', { by: 'admin@example.test', db })
        expect(db.rows.get('weddings/w1')).toEqual({ ...book(), ownerPhoneUnconfirmed: true })
        await expect(ownerManageLink('w1', { by: 'bot', byPhone: true, db })).rejects.toMatchObject({ code: 'PHONE_UNCONFIRMED' })
        expect(links(db).filter(link => link.weddingId === 'w1' && !link.revokedAt)).toEqual([])
        // the new owner's mail
        expect(await ownerManageLink('w1', { by: 'transfer', db })).toContain('/manage/')
    })

    it('counts a change of owner from before there was a mark, until a phone is saved', async () => {
        const ask = extra => ownerManageLink('w1', { by: 'bot', byPhone: true, db: fakeDb({ 'weddings/w1': book(extra) }) })
        await expect(ask({ ownerChangedAt: at(1) })).rejects.toMatchObject({ code: 'PHONE_UNCONFIRMED' })
        expect(await ask({ ownerChangedAt: at(1), ownerPhoneUnconfirmed: false })).toContain('/manage/')
        expect(await ask()).toContain('/manage/')
    })

    it('throws when it did not work', async () => {
        await expect(revokeManageLinks('w1', { by: 'x', db: { collection: seed().collection, runTransaction: async () => { throw new Error('down') } } })).rejects.toThrow()
    })
})

describe('the links there are already, for a screen that goes over the books', () => {
    it('gives the newest active one of each book, and writes nothing', async () => {
        const db = fakeDb({
            [`arrange_links/${OLD}`]: { weddingId: 'w1', scope: 'manage', createdAt: at(1) },
            [`arrange_links/${NEW}`]: { weddingId: 'w1', scope: 'manage', createdAt: at(5) },
            [`arrange_links/${'C'.repeat(43)}`]: { weddingId: 'w2', scope: 'manage', createdAt: at(9), revokedAt: at(10) },
            [`arrange_links/${'D'.repeat(43)}`]: { weddingId: 'w3', scope: 'arrange', createdAt: at(9) },
        })
        const before = structuredClone([...db.rows.keys()])
        expect([...await existingManageLinks({ db })]).toEqual([['w1', `https://app.weddingtales.co.il/manage/${NEW}`]])
        expect([...db.rows.keys()]).toEqual(before)
    })

    it('gives none when they cannot be read', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        expect((await existingManageLinks({ db: { collection: () => { throw new Error('down') } } })).size).toBe(0)
    })
})

describe('whose book it is', () => {
    const find = books => matchBookOfPhone(PHONE, { db: fakeDb(Object.fromEntries(books.map((b, i) => [`weddings/w${i}`, b]))) })

    it.each(['0500000001', '050-0000001', '+972500000001', '972500000001'])('finds the one book of %s', async ownerPhone => {
        expect(await find([book({ ownerPhone }), book({ ownerPhone: '0500000002' })])).toEqual({ weddingId: 'w0', foreign: false })
    })

    it('does not choose between two books', async () => {
        expect(await find([book(), book({ ownerPhone: '0500000001' })])).toEqual({ weddingId: null, why: 'several', foreign: false })
    })

    it('does not count demo books', async () => {
        expect(await find([book({ isDemo: true }), book({ createdVia: 'demo' }), book()])).toEqual({ weddingId: 'w2', foreign: false })
        expect(await find([book({ isDemo: true })])).toEqual({ weddingId: null, why: 'none' })
    })

    it('says when every book of the number is in another language', async () => {
        const en = book({ locale: 'en' })
        expect(await find([en])).toEqual({ weddingId: 'w0', foreign: true })
        expect(await find([en, en])).toEqual({ weddingId: null, why: 'several', foreign: true })
        expect(await find([en, book()])).toEqual({ weddingId: null, why: 'several', foreign: false })
        const db = fakeDb({ 'weddings/w1': en, 'weddings/w2': book() })
        expect([await isForeignBook('w1', { db }), await isForeignBook('w2', { db }), await isForeignBook('gone', { db })]).toEqual([true, false, undefined])
    })

    it('wants the whole number to be the same, not only one of its spellings', async () => {
        // a foreign number whose last digits, read as an Israeli one, belong to somebody else
        const db = fakeDb({ 'weddings/w1': book({ ownerPhone: '0500000001' }) })
        expect(await bookOfPhone('447500000001', { db })).toBeNull()
        expect(await bookOfPhone(PHONE, { db })).toBe('w1')
    })

    it('has nothing for a number it cannot read', async () => {
        expect(await bookOfPhone('', { db: fakeDb({}) })).toBeNull()
        expect(await bookOfPhone('12', { db: fakeDb({}) })).toBeNull()
    })
})
