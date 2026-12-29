import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const books = new Map()
let broken = false
vi.mock('@/lib/firebaseAdmin', () => ({
    adminDb: { collection: () => ({ doc: id => ({ get: async () => { if (broken) throw new Error('down'); return { exists: books.has(id), data: () => books.get(id) } } }) }) },
}))

const { GET } = await import('@/app/api/print-price/[weddingId]/route')
const { newBookPrice, shopLockedPrice } = await import('@/lib/payAtEnd')
const { printCheckoutUrl, shortOf } = await import('@/lib/printPayment')

const ask = async id => { const res = await GET(null, { params: Promise.resolve({ weddingId: id }) }); return [res.status, await res.json()] }
const BEFORE = Date.parse('2026-12-28T12:00:00+02:00')
const AFTER = Date.parse('2027-02-02T12:00:00+02:00')

beforeEach(() => { books.clear(); broken = false; vi.useFakeTimers({ now: BEFORE }) })
afterEach(() => { vi.useRealTimers(); delete process.env.TALI_PAY_AT_END })

describe('what the shop is told to charge', () => {
    it('gives the price locked on the book, also after the launch price ends', async () => {
        books.set('b1', { eventType: 'bar_mitzvah', price_locked: 690 })
        expect((await ask('b1'))[1].locked).toBe(690)
        vi.setSystemTime(AFTER)
        expect((await ask('b1'))[1].locked).toBe(690)
    })

    it('still honours a book locked at the earlier 490', async () => {
        books.set('early', { eventType: 'bar_mitzvah', price_locked: 490 })
        expect((await ask('early'))[1].locked).toBe(490)
        expect(shortOf({ plan: 'free', price_locked: 490 }, 490)).toBe(0)
    })

    it('gives none for a book without one, for an unknown book, and for a price we never set', async () => {
        books.set('old', { eventType: 'bar_mitzvah' })
        books.set('edited', { price_locked: 1 })
        expect((await ask('old'))[1].locked).toBeNull()
        expect((await ask('nothing'))[1].locked).toBeNull()
        expect((await ask('edited'))[1].locked).toBeNull()
        expect(shopLockedPrice({ price_locked: '690' })).toBeNull()
    })

    it('refuses a bad id and says so when the database is down', async () => {
        expect((await ask('a/b'))[0]).toBe(400)
        broken = true
        expect((await ask('b1'))[0]).toBe(500)
    })
})

describe('the price of a new book', () => {
    it('is by the date while the flag is off', () => {
        expect(newBookPrice('bar_mitzvah', false, BEFORE)).toBe(792)
        expect(newBookPrice('bar_mitzvah', false, AFTER)).toBe(990)
    })
    it('is 690 for a mitzvah with the flag on, and by the date for anything else', async () => {
        expect(newBookPrice('bat_mitzvah', true, AFTER)).toBe(690)
        expect(newBookPrice('wedding', true, BEFORE)).toBe(792)
        expect(newBookPrice(null, true, BEFORE)).toBe(792)
        process.env.TALI_PAY_AT_END = 'true'
        books.set('host', { eventType: 'bar_mitzvah' })
        expect((await ask('host'))[1].next).toBe(690)
    })
})

describe('the pay link and the paid amount', () => {
    it('marks only a locked book for the shop to look up', () => {
        expect(printCheckoutUrl('a1', { price_locked: 690 })).toMatch(/&wt_full=1&wt_lock=1$/)
        expect(printCheckoutUrl('a1', {})).toMatch(/&wt_full=1$/)
        expect(printCheckoutUrl('a1')).toMatch(/&wt_full=1$/)
    })
    it('takes 690 as paid in full on a locked book', () => {
        expect(shortOf({ plan: 'free', price_locked: 690 }, 690)).toBe(0)
        expect(shortOf({ plan: 'free' }, 690)).toBe(102)
    })
})
