import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { eventDateIn, freePriceLine, startsFree, taliFreeTurn } from '../src/lib/salesAgent/taliFree'
import { openForLead } from '../src/lib/salesAgent/taliFreeRun'
import { dueMilestone, TALI_TEMPLATES } from '../src/lib/salesAgent/taliMilestones'
import { openLeadBook } from '../src/lib/server/openLeadBook'
import { offersPrint, shortOf } from '../src/lib/printPayment'
import { isLeadBook } from '../src/lib/payAtEnd'
import { nudgeBlock } from '../src/lib/salesAgent/leadNudgeCore'
import { reviewBlock } from '../src/lib/salesAgent/leadReviewCore'
import { isDueFollowUpCandidate } from '../src/lib/salesAgent/followupPolicy'

vi.mock('@/lib/firebaseAdmin', () => ({ adminDb: {}, adminAuth: {}, adminStorage: {} }))

const NOW = Date.parse('2026-12-27T12:00:00+02:00')
const LATER = Date.parse('2027-02-02T12:00:00+02:00')
const FIRST = 'היי, מעניין אותי ספר ברכות לבר מצווה'

const turn = (text, tali) => taliFreeTurn({ lead: tali ? { tali } : { isNew: true }, text, nowMs: NOW })

describe('the free road in the chat', () => {
    it('starts only on a new bar or bat mitzvah lead', () => {
        expect(startsFree({ lead: { isNew: true }, text: FIRST })).toBe(true)
        expect(startsFree({ lead: { isNew: true }, text: 'ספר ברכות לחתונה' })).toBe(false)
        expect(startsFree({ lead: { isNew: false }, text: FIRST })).toBe(false)
        expect(startsFree({ lead: { isNew: true, tali: { seen: true } }, text: FIRST })).toBe(false)
    })

    it('asks the name, shows the cover, asks the date and then opens the book', () => {
        const first = turn(FIRST)
        expect(first.message).toContain('איך קוראים לבן, ומתי בר המצווה?')
        expect(first.message).not.toContain('₪')
        const named = turn('נועם', first.tali)
        expect(named.photo).toEqual({ name: 'נועם', eventType: 'bar_mitzvah' })
        expect(named.message).toContain('מתי הבר מצווה?')
        const dated = turn('ב-14.3', named.tali)
        expect(dated.open).toEqual({ name: 'נועם', eventType: 'bar_mitzvah', weddingDate: '2027-03-14' })
        expect(turn('עוד לא סגרנו', named.tali).open.weddingDate).toBeNull()
    })

    it('opens the free book at once when one answer holds the name and the date', () => {
        const both = turn('עידו, 14.3', turn(FIRST).tali)
        expect(both.open).toEqual({ name: 'עידו', eventType: 'bar_mitzvah', weddingDate: '2027-03-14' })
        const dateFirst = turn('14.3', turn(FIRST).tali)
        expect(dateFirst.message).toContain('איך קוראים לבן?')
        expect(turn('עידו', dateFirst.tali).open).toEqual({ name: 'עידו', eventType: 'bar_mitzvah', weddingDate: '2027-03-14' })
    })

    it('answers «יקר» with paying only at the end, and promises no discount', () => {
        const named = turn('נועם', turn(FIRST).tali)
        const dear = turn('זה קצת יקר לי, יש משהו שאפשר להוזיל?', named.tali)
        expect(dear.message).toContain('מבינה לגמרי')
        expect(dear.message).toContain('משלמים רק בסוף')
        expect(dear.message).toContain('אבדוק עם הצוות')
        expect(dear.teamNote || dear.handoffReason).toBeTruthy()
    })

    it('says the price only when asked, in the owner\'s words', () => {
        const named = turn('נועם', turn(FIRST).tali)
        const price = turn('כמה זה עולה?', named.tali)
        expect(price.message).toContain('פותחים בחינם, ומשלמים רק כשהספר מלא וראית אותו: 690 ₪. כריכה קשה ומשלוח עד הבית.')
        expect(price.message).toContain('מתי הבר מצווה?')
        expect(freePriceLine()).toContain('690 ₪.')
        expect(freePriceLine({ locked: 792 })).toContain('792 ₪.')
    })

    it('reads a day written in figures, the next one when no year is given', () => {
        expect(eventDateIn('ב 3/1', NOW)).toBe('2027-01-03')
        expect(eventDateIn('12.12.27', NOW)).toBe('2027-12-12')
        expect(eventDateIn('31.2', NOW)).toBeNull()
        expect(eventDateIn('בקיץ', NOW)).toBeNull()
    })

    it('never speaks of a printed code, stands, a shop link or a deposit', () => {
        const source = readFileSync(new URL('../src/lib/salesAgent/taliFree.js', import.meta.url), 'utf8')
            + readFileSync(new URL('../src/lib/salesAgent/taliFreeRun.js', import.meta.url), 'utf8')
            + readFileSync(new URL('../src/lib/salesAgent/taliMilestones.js', import.meta.url), 'utf8')
        expect(source.replace(/^\s*\/\/.*$/gm, '')).not.toMatch(/\bQR\b|ברקוד|מעמד|checkout|wt20bar|מקדמה/)
    })

    it('sends the links after the book exists, and hands to a person when it does not', async () => {
        const wanted = { message: '', open: { name: 'נועם', eventType: 'bar_mitzvah', weddingDate: null }, tali: { flow: 'free' } }
        const done = await openForLead(wanted, '972500000000', {
            open: async () => ({ weddingId: 'w1', slug: 'abc', priceLocked: 690 }),
            link: async () => 'https://app.weddingtales.co.il/manage/t',
        })
        expect(done.photo.caption).toContain('/w/abc')
        expect(done.photo.caption).not.toContain('/manage/')
        expect(done.message).toContain('/manage/t')
        expect(done.message).not.toContain('/w/abc')
        expect(done.tali).toMatchObject({ bookId: 'w1', priceLocked: 690 })
        const failed = await openForLead(wanted, '972500000000', { open: async () => { throw new Error('x') }, link: vi.fn() })
        expect(failed).toMatchObject({ handoff: true, stage: 'handoff' })
        expect(failed.message).not.toContain('http')
    })
})

// just enough of Firestore for one collection of books and the number's own record
function fakeDb() {
    const data = new Map()
    let made = 0
    const snap = (key, id) => ({ id, exists: data.has(key), data: () => data.get(key) })
    const collection = name => ({ doc: (id = `auto${++made}`) => ({ id, key: `${name}/${id}`, get: async () => snap(`${name}/${id}`, id) }) })
    return {
        data,
        collection,
        runTransaction: async work => work({ get: async ref => snap(ref.key, ref.id), set: (ref, value) => data.set(ref.key, value) }),
    }
}

describe('the book itself', () => {
    const wanted = { name: 'נועם', eventType: 'bar_mitzvah', weddingDate: null }
    const none = async () => ({ weddingId: null, why: 'none' })

    it('is opened once per number, on the number, with the price of that day', async () => {
        const db = fakeDb()
        const first = await openLeadBook('0500000000', wanted, { db, match: none, nowMs: NOW })
        const second = await openLeadBook('+972500000000', wanted, { db, match: none, nowMs: LATER })
        expect(first).toMatchObject({ created: true, priceLocked: 690 })
        expect(second).toMatchObject({ created: false, weddingId: first.weddingId, priceLocked: 690 })
        const book = db.data.get(`weddings/${first.weddingId}`)
        expect(book).toMatchObject({ plan: 'free', ownerId: null, celebrantName: 'נועם', openedBy: 'tali' })
        expect(book).not.toHaveProperty('ownerEmail')
        // the number is the lead's, and is not on the book that anyone can read
        expect(book).not.toHaveProperty('ownerPhone')
        expect(db.data.get(`wedding_contacts/${first.weddingId}`)).toEqual({ ownerPhone: '972500000000' })
        expect(book.coverDesign.coverTitle).toBe('נועם')
    })

    it('takes up only a book she opened herself', async () => {
        const db = fakeDb()
        db.data.set('weddings/hers', { openedBy: 'tali', slug: 'h', price_locked: 690 })
        db.data.set('weddings/paid', { slug: 'p', paymentStage: 'paid' })
        const found = id => async () => ({ weddingId: id, why: undefined })
        expect(await openLeadBook('0500000000', wanted, { db, match: found('hers') })).toMatchObject({ weddingId: 'hers', created: false })
        expect(await openLeadBook('0500000000', wanted, { db, match: found('paid') })).toBeNull()
    })

    it('keeps its owner a lead until it is paid, with none of the older follow-ups', () => {
        expect(isLeadBook({ openedBy: 'tali' })).toBe(true)
        expect(isLeadBook({ openedBy: 'tali', paymentStage: 'paid' })).toBe(false)
        expect(isLeadBook({})).toBe(false)
        const lead = { tali: { flow: 'free' } }
        expect(nudgeBlock(lead, { nowMs: NOW, sinceMs: 1 })).not.toBeNull()
        expect(reviewBlock(lead, { nowMs: NOW })).not.toBeNull()
        expect(isDueFollowUpCandidate(lead, '2026-12-27', NOW)).toBe(false)
    })

    it('is left to a person when the number has several books', async () => {
        const db = fakeDb()
        expect(await openLeadBook('0500000000', wanted, { db, match: async () => ({ weddingId: null, why: 'several' }) })).toBeNull()
        expect(db.data.size).toBe(0)
    })

    it('prints from ten blessings, at the price locked on it', () => {
        const book = { plan: 'free', price_locked: 690 }
        expect(offersPrint(book, 9)).toBe(false)
        expect(offersPrint(book, 10)).toBe(true)
        expect(offersPrint({ plan: 'free' }, 1)).toBe(true)
        expect(shortOf(book, 690, LATER)).toBe(0)
        expect(shortOf({ plan: 'free' }, 690, LATER)).toBe(300)
    })
})

describe('the five messages', () => {
    const base = { createdMs: NOW - 3 * 86400000, nowMs: NOW }

    it('gives an empty book one message only', () => {
        expect(dueMilestone({ ...base })).toBe('empty')
        expect(dueMilestone({ ...base, sent: { empty: NOW } })).toBeNull()
    })

    it('follows the blessings and the event', () => {
        expect(dueMilestone({ ...base, blessings: 1 })).toBe('m1')
        expect(dueMilestone({ ...base, blessings: 10, sent: { m1: NOW } })).toBe('m2')
        expect(dueMilestone({ ...base, blessings: 4, sent: { m1: NOW }, eventDate: '2026-12-30' })).toBe('m3')
        expect(dueMilestone({ ...base, blessings: 12, sent: { m1: NOW, m2: NOW }, eventDate: '2026-12-26' })).toBe('m4')
        expect(dueMilestone({ ...base, blessings: 12, sent: { m4: NOW - 8 * 86400000 }, eventDate: '2026-12-18' })).toBe('m5')
        expect(dueMilestone({ ...base, blessings: 12, paid: true, eventDate: '2026-12-26' })).toBeNull()
    })

    it('has no approved template yet', () => {
        expect(Object.values(TALI_TEMPLATES).join('')).toBe('')
    })
})
