import { beforeEach, describe, expect, it, vi } from 'vitest'
import { coverFromLink, homeView } from '@/lib/ownerHome'
import { PRINT_PRICE } from '@/lib/onboarding'

const WID = '6172'
const pic = (name, wid = WID) => `https://firebasestorage.googleapis.com/v0/b/wt.appspot.com/o/weddings%2F${wid}%2F${name}?alt=media&token=x`
const pick = { look: 'depth', tone: 'wine', name: 'רות', art: pic('cover-look-1.jpg'), front: pic('cover-front-1.jpg') }
const handMade = { coverImage: 'https://x/by-hand.jpg', coverTexture: 'none', coverImageScale: 125 }
const book = { eventType: 'birthday', celebrantName: 'רות', plan: 'free', slug: 'ruth', coverDesign: handMade }

describe('a cover that came through the owner link', () => {
    it('is built from the pick, with its own pictures and nothing left of the one before', () => {
        const r = coverFromLink(WID, book, pick)
        expect(r.ok).toBe(true)
        expect(r.design).toMatchObject({ coverLook: 'depth', coverTone: 'wine', coverTitle: 'רות', coverTexture: pick.art, coverImage: '' })
        expect(r.design.coverFront).toMatchObject({ src: pick.front, over: pick.art })
    })

    it('takes nothing else from the request', () => {
        const r = coverFromLink(WID, book, { ...pick, coverImage: 'https://evil.example.com/x.jpg', ownerId: 'me' })
        expect(r.design.coverImage).toBe('')
        expect(r.design.ownerId).toBeUndefined()
    })

    it('keeps the page design of a book that never had a cover of its own', () => {
        const r = coverFromLink(WID, { ...book, coverDesign: undefined, bookDesign: { backgroundColor: '#fee' } }, pick)
        expect(r.design.backgroundColor).toBe('#fee')
    })

    it.each([
        ['another event picture', { art: pic('a.jpg', '9999') }],
        ['an outside address', { art: 'https://evil.example.com/a.jpg' }],
        ['no picture', { art: '' }],
        ['another event front picture', { front: pic('a.jpg', '9999') }],
        ['a look that is not offered', { look: 'letters' }],
        ['a painting', { look: 'kotel' }],
        ['an unknown colour', { tone: 'neon' }],
        ['no name', { name: '   ' }],
        ['a name too long', { name: 'א'.repeat(41) }],
        ['a name that is not words', { name: { a: 1 } }],
    ])('is refused with %s', (_, wrong) => {
        expect(coverFromLink(WID, book, { ...pick, ...wrong }).ok).toBe(false)
    })

    it('needs no front picture on a look that has none', () => {
        const r = coverFromLink(WID, book, { ...pick, look: 'arch', front: null })
        expect(r.ok).toBe(true)
        expect(r.design.coverFront).toBeNull()
    })
})

describe('the home of a book', () => {
    it('sends guests to the guest page and never to the owner link', () => {
        const home = homeView(WID, book, 3)
        expect(home.guestPath).toBe('/w/ruth')
        expect(home.guestMessage).toContain('רות')
        expect(homeView(WID, { ...book, slug: '' }, 3).guestPath).toBe('/wedding/6172')
    })

    it('asks a free book with blessings to pay the full price', () => {
        expect(homeView(WID, book, 3).print).toEqual({ price: PRINT_PRICE, url: expect.stringContaining('wt_bal=6172') })
    })

    it.each([
        ['paid', { paymentStage: 'paid' }, 3],
        ['on a deposit', { paymentStage: 'deposit' }, 3],
        ['not a free book', { plan: 'pro' }, 3],
        ['empty', {}, 0],
    ])('asks nothing of a book that is %s', (_, change, blessings) => {
        expect(homeView(WID, { ...book, ...change }, blessings).print).toBeNull()
    })

    it('lets a book on a deposit pay its balance, and no other book', () => {
        const pay = { url: 'https://weddingtales.co.il/checkout/?add-to-cart=6271&wt_bal=6172' }
        const deposit = { ...book, plan: undefined, paymentStage: 'deposit' }
        expect(homeView(WID, { ...deposit, balanceDue: 600 }, 0).balance).toEqual({ ...pay, due: 600 })
        expect(homeView(WID, deposit, 3).balance).toEqual({ ...pay, due: null })
        for (const change of [{ paymentStage: 'paid', balanceDue: 600 }, { paymentStage: undefined }, { plan: 'free', paymentStage: undefined }]) {
            expect(homeView(WID, { ...deposit, ...change }, 3).balance).toBeNull()
        }
    })

    it('shows the cover the book screen shows, and nothing private', () => {
        const home = homeView(WID, { ...book, ownerEmail: 'a@b.c', ownerId: 'u1', digitalTokens: ['t'] }, 2)
        expect(home.cover).toMatchObject(handMade)
        expect(JSON.stringify(home)).not.toMatch(/a@b\.c|"u1"/)
        expect(home.blessings).toBe(2)
    })

    it('carries what the event sign is drawn from', () => {
        const art = { url: pic('sign.jpg'), option: 'x' }
        expect(homeView(WID, { ...book, weddingDate: '2027-01-05', posterArt: art }, 1).sign)
            .toEqual({ weddingDate: '2027-01-05', guestLink: 'https://app.weddingtales.co.il/w/ruth?go=photo', artUrl: art.url })
        expect(homeView(WID, { ...book, slug: '' }, 1).sign)
            .toEqual({ weddingDate: '', guestLink: 'https://app.weddingtales.co.il/wedding/6172/photo', artUrl: '' })
    })

    it('offers the cover change to a Hebrew book only, and the way back once there is one', () => {
        expect(homeView(WID, book, 1)).toMatchObject({ canChangeCover: true, canUndoCover: false })
        expect(homeView(WID, { ...book, locale: 'en', coverDesignPrevious: handMade }, 1)).toMatchObject({ canChangeCover: false, canUndoCover: true })
    })
})

// ── The route ────────────────────────────────────────────────────────
const store = vi.hoisted(() => {
    const weddings = new Map()
    const links = new Map()
    const entries = new Map()
    const DELETE = { __delete: true }
    const apply = (current, value) => {
        const next = { ...current }
        for (const [k, v] of Object.entries(value)) {
            if (v === DELETE) delete next[k]
            else if (v && v.__union) next[k] = [...(next[k] || []), ...v.__union]
            else next[k] = v
        }
        return next
    }
    const weddingDoc = id => ({
        id,
        get: async () => ({ exists: weddings.has(id), data: () => weddings.get(id) }),
        update: async value => { weddings.set(id, apply(weddings.get(id), value)) },
        collection: () => ({ get: async () => ({ docs: (entries.get(id) || []).map((d, i) => ({ id: `e${i}`, data: () => d })) }) }),
    })
    const linkDoc = token => ({
        id: token,
        get: async () => ({ exists: links.has(token), data: () => links.get(token) }),
        set: async value => { links.set(token, { ...links.get(token), ...value }) },
    })
    const db = {
        collection: name => ({ doc: name === 'weddings' ? weddingDoc : linkDoc }),
        runTransaction: async work => work({ get: ref => ref.get(), update: (ref, value) => ref.update(value) }),
    }
    return { weddings, links, entries, DELETE, db }
})

vi.mock('@/lib/firebaseAdmin', () => ({ adminDb: store.db, adminAuth: {} }))
vi.mock('firebase-admin/firestore', () => ({
    FieldValue: {
        serverTimestamp: () => 'NOW',
        increment: n => ({ __inc: n }),
        delete: () => store.DELETE,
        arrayUnion: (...v) => ({ __union: v }),
    },
}))
vi.mock('@/lib/server/entryOrder', () => ({ writeEntryOrder: vi.fn() }))

const { GET, POST } = await import('@/app/api/manage/[token]/route')

const TOKEN = 'A'.repeat(43)
const ARRANGE = 'B'.repeat(43)
const REVOKED = 'C'.repeat(43)
const params = token => ({ params: Promise.resolve({ token }) })
const home = (token = TOKEN) => GET(new Request(`https://app.test/api/manage/${token}?home=1`), params(token))
const send = (body, token = TOKEN) => POST(new Request('https://app.test/x', { method: 'POST', body: JSON.stringify(body) }), params(token))

beforeEach(() => {
    store.weddings.clear(); store.links.clear(); store.entries.clear()
    store.weddings.set(WID, structuredClone(book))
    store.entries.set(WID, [{ name: 'a', text: 'b' }, { kind: 'blank' }])
    store.links.set(TOKEN, { weddingId: WID, scope: 'manage' })
    store.links.set(ARRANGE, { weddingId: WID })
    store.links.set(REVOKED, { weddingId: WID, scope: 'manage', revokedAt: 'THEN' })
})

describe('/api/manage home and cover', () => {
    it('reads the home and counts blessings, not blank pages', async () => {
        const body = await (await home()).json()
        expect(body).toMatchObject({ ok: true, blessings: 1, guestPath: '/w/ruth' })
    })

    it('makes the view link once, when the book has none', async () => {
        const first = await (await home()).json()
        const second = await (await home()).json()
        expect(store.weddings.get(WID).digitalTokens).toHaveLength(1)
        expect(first.bookPath).toBe(`/b/${store.weddings.get(WID).digitalTokens[0]}`)
        expect(second.bookPath).toBe(first.bookPath)
    })

    it.each([['an arrange link', ARRANGE], ['a revoked link', REVOKED], ['an unknown link', 'D'.repeat(43)]])('gives %s nothing', async (_, token) => {
        expect((await home(token)).status).toBe(404)
        expect((await send({ action: 'cover', ...pick }, token)).status).toBe(404)
        expect((await send({ action: 'coverUndo' }, token)).status).toBe(404)
        expect(store.weddings.get(WID).coverDesign).toEqual(handMade)
    })

    it('writes nothing for a refused cover', async () => {
        const res = await send({ action: 'cover', ...pick, art: pic('a.jpg', '9999') })
        expect(res.status).toBe(400)
        expect(store.weddings.get(WID)).toEqual(book)
    })

    it('puts back the cover from before the first change, however many followed', async () => {
        await send({ action: 'cover', ...pick })
        await send({ action: 'cover', ...pick, look: 'bleed', front: null })
        expect(store.weddings.get(WID).coverDesign.coverLook).toBe('bleed')
        const res = await send({ action: 'coverUndo' })
        expect((await res.json()).canUndoCover).toBe(false)
        expect(store.weddings.get(WID).coverDesign).toEqual(handMade)
        expect(store.weddings.get(WID).coverDesignPrevious).toBeUndefined()
    })

    it('puts a book that had no cover back to having none', async () => {
        const { coverDesign, ...bare } = book
        store.weddings.set(WID, bare)
        await send({ action: 'cover', ...pick })
        await send({ action: 'coverUndo' })
        expect(store.weddings.get(WID).coverDesign).toBeUndefined()
    })

    it('says so when there is nothing to put back', async () => {
        expect((await send({ action: 'coverUndo' })).status).toBe(404)
    })
})
