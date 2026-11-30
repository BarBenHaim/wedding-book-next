import { beforeEach, describe, expect, it, vi } from 'vitest'

// Dummy documents only: every Firebase operation is in memory.
const h = vi.hoisted(() => {
    const weddings = new Map()
    const entries = new Map()
    const writes = []
    const failing = { update: false }
    const verifyIdToken = vi.fn(async token => {
        if (token === 'invalid') throw new Error('invalid dummy token')
        if (token === 'admin') return { uid: 'admin', email: 'admin@example.test' }
        return { uid: token, email: `${token}@example.test` }
    })
    const entryDoc = (wid, id) => ({
        get: async () => ({ exists: entries.get(wid)?.has(id) || false, data: () => entries.get(wid)?.get(id) }),
        update: async patch => {
            if (failing.update) throw new Error('dummy outage')
            if (!entries.get(wid)?.has(id)) throw new Error('NOT_FOUND')
            writes.push({ wid, id, patch })
            entries.get(wid).set(id, { ...entries.get(wid).get(id), ...patch })
        },
    })
    const db = {
        collection: vi.fn(() => ({
            doc: wid => ({
                get: async () => ({ exists: weddings.has(wid), data: () => weddings.get(wid) }),
                collection: () => ({ doc: id => entryDoc(wid, id) }),
            }),
        })),
    }
    return { weddings, entries, writes, failing, verifyIdToken, db }
})

vi.mock('@/lib/firebaseAdmin', () => ({ adminDb: h.db, adminAuth: { verifyIdToken: h.verifyIdToken } }))
vi.mock('@/lib/superAdmin', () => ({ isSuperAdmin: email => email === 'admin@example.test' }))

import { POST } from '@/app/api/entries/update/route'

const photo = wid => `https://firebasestorage.googleapis.com/v0/b/dummy/o/${encodeURIComponent(`weddings/${wid}/photo-9.jpg`)}?alt=media&token=t`
const call = (body, token) =>
    POST(
        new Request('http://localhost/api/entries/update', {
            method: 'POST',
            headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
            body: typeof body === 'string' ? body : JSON.stringify(body),
        }),
    )
const body = (patch = { name: 'Changed' }, extra = {}) => ({ weddingId: 'event-a', entryId: 'entry-a', patch, ...extra })
const stored = (id = 'entry-a') => h.entries.get('event-a').get(id)

beforeEach(() => {
    h.weddings.clear(); h.entries.clear(); h.writes.length = 0; h.failing.update = false
    h.db.collection.mockClear()
    h.weddings.set('event-a', { ownerId: 'owner-a' })
    h.weddings.set('event-b', { ownerId: 'owner-b' })
    h.entries.set('event-a', new Map([
        ['entry-a', { name: 'Guest', text: 'Original', imageUrl: 'https://dummy.test/guest.jpg', orderIndex: 1 }],
        ['leaf', { kind: 'blank' }],
    ]))
    h.entries.set('event-b', new Map([['entry-b', { name: 'Other' }]]))
})

describe('POST /api/entries/update', () => {
    it.each([
        ['missing', undefined, 401],
        ['invalid', 'invalid', 401],
        ['foreign', 'owner-b', 403],
    ])('writes nothing for %s credentials', async (_, token, status) => {
        expect((await call(body(), token)).status).toBe(status)
        expect(h.writes).toEqual([])
    })

    it.each(['owner-a', 'admin'])('saves the words for %s', async token => {
        const res = await call(body({ name: 'Changed', text: 'New words', preserveLineBreaks: true }), token)
        expect(res.status).toBe(200)
        expect(await res.json()).toEqual({ ok: true, fields: { name: 'Changed', text: 'New words', preserveLineBreaks: true } })
        expect(stored()).toMatchObject({ name: 'Changed', text: 'New words', preserveLineBreaks: true, orderIndex: 1 })
    })

    it.each([
        [{ photoPosition: '10% 90%', photoRotation: 90 }],
        [{ forceSplit: true }],
        [{ preserveLineBreaks: false }],
    ])('saves %j for the owner', async patch => {
        expect((await call(body(patch), 'owner-a')).status).toBe(200)
        expect(h.writes).toEqual([{ wid: 'event-a', id: 'entry-a', patch }])
    })

    it('saves a replaced photo and leaves the guest photo in place', async () => {
        const res = await call(body({ photo: { url: photo('event-a'), aspect: 1.5 } }), 'owner-a')
        expect(res.status).toBe(200)
        expect(stored()).toMatchObject({
            imageUrl: 'https://dummy.test/guest.jpg',
            imageUrlOverride: photo('event-a'),
            imgAspectOverride: 1.5,
        })
    })

    it('never writes injected fields', async () => {
        await call(body({ name: 'Changed', orderIndex: 99, ownerId: 'x', guestEditTokenHash: 'y', imageUrl: 'z' }), 'owner-a')
        expect(h.writes.map(w => w.patch)).toEqual([{ name: 'Changed' }])
    })

    it.each([
        [{ text: 'a'.repeat(4001) }, 'text-too-long'],
        [{ photo: { url: photo('event-b') } }, 'photo-url-not-allowed'],
        [{ photoRotation: 12 }, 'bad-photo-rotation'],
        [{ ownerId: 'x' }, 'nothing-to-change'],
    ])('answers 400 and writes nothing for %j', async (patch, error) => {
        const res = await call(body(patch), 'owner-a')
        expect(res.status).toBe(400)
        expect(await res.json()).toEqual({ ok: false, error })
        expect(h.writes).toEqual([])
    })

    it('does not create a page for a blessing that is gone', async () => {
        const res = await call(body({ name: 'Changed' }, { entryId: 'deleted' }), 'owner-a')
        expect(res.status).toBe(404)
        expect(h.entries.get('event-a').has('deleted')).toBe(false)
        expect(h.writes).toEqual([])
    })

    it('does not reach another event through the entry id', async () => {
        expect((await call(body({ name: 'x' }, { entryId: 'entry-b' }), 'owner-a')).status).toBe(404)
        expect(h.writes).toEqual([])
    })

    it.each(['', 'a/b/c', 'a\\b', '..', 'a'.repeat(200)])('refuses the entry id %j', async entryId => {
        expect((await call(body({ name: 'x' }, { entryId }), 'owner-a')).status).toBe(400)
        expect(h.writes).toEqual([])
    })

    it('refuses a malformed wedding id before reading anything', async () => {
        expect((await call({ ...body(), weddingId: 'a/b' }, 'owner-a')).status).toBe(400)
        expect(h.db.collection).not.toHaveBeenCalled()
    })

    it('leaves blank pages alone', async () => {
        expect((await call(body({ name: 'x' }, { entryId: 'leaf' }), 'admin')).status).toBe(403)
        expect(h.writes).toEqual([])
    })

    it('answers 400 to a body that is not JSON', async () => {
        expect((await call('{', 'owner-a')).status).toBe(400)
    })

    it('reports a failed write as a failure', async () => {
        h.failing.update = true
        const res = await call(body(), 'owner-a')
        expect(res.status).toBe(502)
        expect(await res.json()).toEqual({ ok: false, error: 'update-failed' })
    })
})
