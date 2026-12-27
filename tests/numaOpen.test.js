import { describe, expect, it, vi } from 'vitest'
import { guestInvite, isNumaBook, mobileNumber, numaCover, wornCover } from '../src/lib/numa'
import { OPENS_PER_ADDRESS, keepPhone, openWebBook } from '../src/lib/server/numaOpen'
import { offersPrint } from '../src/lib/printPayment'
import { printPrice } from '../src/lib/onboarding'

vi.mock('@/lib/firebaseAdmin', () => ({ adminDb: {}, adminAuth: {}, adminStorage: {} }))

const NOW = Date.parse('2026-12-27T12:00:00+02:00')

// documents by path; a transaction reads and writes the same map
function fakeDb(seed = {}) {
    const data = new Map(Object.entries(seed))
    let n = 0
    const snap = path => ({ exists: data.has(path), data: () => data.get(path) })
    const write = (path, value, options) => data.set(path, options?.merge ? { ...data.get(path), ...value } : value)
    const collection = name => ({
        doc: (id = `id${++n}`) => ({
            id,
            path: `${name}/${id}`,
            get: async () => snap(`${name}/${id}`),
            set: async (value, options) => write(`${name}/${id}`, value, options),
        }),
    })
    return {
        data,
        collection,
        runTransaction: async work => work({
            get: async ref => snap(ref.path),
            set: (ref, value, options) => write(ref.path, value, options),
        }),
    }
}

const ask = (over = {}) => ({ name: 'איתי', eventType: 'bar_mitzvah', cover: 'night', weddingDate: '2027-03-14', ...over })
const books = db => [...db.data].filter(([path]) => path.startsWith('weddings/')).map(([, value]) => value)

describe('opening a book on the site, with no account', () => {
    it('opens a free book with the price of the day on it and nobody\'s details', async () => {
        const db = fakeDb()
        const made = await openWebBook(ask(), { db, address: '1.2.3.4', nowMs: NOW })
        expect(made.ok).toBe(true)
        const [book] = books(db)
        expect(book).toMatchObject({ plan: 'free', screens: 'numa', openedBy: 'web', price_locked: printPrice(NOW), celebrantName: 'איתי', weddingDate: '2027-03-14', blessingMaxChars: 400 })
        expect(book.ownerId).toBeNull()
        expect(book).not.toHaveProperty('ownerEmail')
        expect(book).not.toHaveProperty('ownerPhone')
        expect(book.coverDesign.coverTexture).toBe('/numa/covers/night.jpg')
        expect(isNumaBook(book)).toBe(true)
    })

    it('is offered for print only from ten blessings', async () => {
        const db = fakeDb()
        await openWebBook(ask(), { db, address: 'a', nowMs: NOW })
        const [book] = books(db)
        expect(offersPrint(book, 9)).toBe(false)
        expect(offersPrint(book, 10)).toBe(true)
    })

    it('takes two names for a wedding and refuses one', async () => {
        const db = fakeDb()
        const one = await openWebBook(ask({ eventType: 'wedding' }), { db, address: 'a', nowMs: NOW })
        expect(one.ok).toBe(false)
        const two = await openWebBook(ask({ eventType: 'wedding', name: 'שיר', name2: 'עומר' }), { db, address: 'a', nowMs: NOW })
        expect(two.title).toBe('שיר ועומר')
        expect(books(db)).toHaveLength(1)
    })

    it('stops one address after a few books a day', async () => {
        const db = fakeDb()
        for (let i = 0; i < OPENS_PER_ADDRESS; i++) expect((await openWebBook(ask(), { db, address: 'a', nowMs: NOW })).ok).toBe(true)
        expect(await openWebBook(ask(), { db, address: 'a', nowMs: NOW })).toMatchObject({ ok: false, error: 'limit' })
        expect((await openWebBook(ask(), { db, address: 'b', nowMs: NOW })).ok).toBe(true)
        expect(books(db)).toHaveLength(OPENS_PER_ADDRESS + 1)
    })

    it('keeps a typed phone apart from the numbers the bot trusts', async () => {
        const db = fakeDb()
        const made = await openWebBook(ask(), { db, address: 'a', nowMs: NOW })
        expect(await keepPhone(made.weddingId, '050-000 0000', { db })).toBe('972500000000')
        expect(db.data.get(`wedding_contacts/${made.weddingId}`)).toEqual({ unverifiedPhone: '972500000000' })
        expect(await keepPhone(made.weddingId, '123', { db })).toBeNull()
    })

    it('does not take a phone for a book that was not opened on the site', async () => {
        const db = fakeDb({ 'weddings/old': { slug: 's' } })
        expect(await keepPhone('old', '0500000000', { db })).toBeNull()
        expect(db.data.has('wedding_contacts/old')).toBe(false)
    })
})

describe('the small rules of the screens', () => {
    it('reads an Israeli mobile number', () => {
        expect(mobileNumber('+972 50-000-0000')).toBe('972500000000')
        expect(mobileNumber('0500000000')).toBe('972500000000')
        expect(mobileNumber('03-5000000')).toBeNull()
    })

    it('knows which of the three covers a book still wears', () => {
        expect(wornCover(numaCover({ fontClass: 'x' }, 'cream', 'תמר'))).toBe('cream')
        expect(wornCover({ coverTexture: '/covers/named/bar_mitzvah.webp' })).toBeNull()
        expect(numaCover({ coverImage: 'https://x/y.jpg' }, 'sky', 'תמר').coverImage).toBe('')
    })

    it('writes the invitation with the link and the event', () => {
        expect(guestInvite({ name: 'תמר', eventType: 'bat_mitzvah', link: 'L' })).toContain('לכבוד הבת מצווה')
    })
})

describe('the owner screen of a Numa book', () => {
    it('gets its own facts, and another book gets none of them', async () => {
        const { homeView } = await import('@/lib/ownerHome')
        const numa = homeView('w1', { screens: 'numa', price_locked: 792, eventType: 'bar_mitzvah', brideName: 'איתי' }, 3)
        expect(numa.screens).toBe('numa')
        expect(numa.minPrint).toBe(10)
        expect(numa.paid).toBe(false)
        expect(numa.print).toBe(null)
        const other = homeView('w2', { eventType: 'bar_mitzvah', brideName: 'איתי' }, 3)
        expect(other).not.toHaveProperty('screens')
    })
})

describe('what the Numa owner screen reads', () => {
    it('is in the answers the manage link gives', async () => {
        const { publicManageEntry } = await import('@/lib/manageLinks')
        const { homeView } = await import('@/lib/ownerHome')
        const entry = publicManageEntry({ id: 'e1', name: 'אבא', text: 'מזל טוב', imageUrl: 'https://x.invalid/a.jpg' })
        expect(entry).toMatchObject({ id: 'e1', kind: null, name: 'אבא', text: 'מזל טוב', imageUrl: 'https://x.invalid/a.jpg' })
        const home = homeView('w1', { screens: 'numa', eventType: 'bat_mitzvah', brideName: 'נועה', weddingDate: '2027-05-01' }, 1)
        expect(home.wedding).toMatchObject({ id: 'w1', eventType: 'bat_mitzvah' })
        expect(home.sign.weddingDate).toBe('2027-05-01')
    })
})
