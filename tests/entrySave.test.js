import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { saveEntryUpdate, entrySaveMessage, applyEntryFields } from '@/lib/entrySave'

const user = { getIdToken: async () => 'dummy-token' }
const answer = (status, data) => async () => new Response(typeof data === 'string' ? data : JSON.stringify(data), { status })
const save = (fetchImpl, extra = {}) =>
    saveEntryUpdate({ weddingId: 'w1', entryId: 'e1', patch: { name: 'x' }, user, fetchImpl, ...extra })

describe('saveEntryUpdate', () => {
    it('sends the edit to the server with the signed-in user', async () => {
        const fetchImpl = vi.fn(answer(200, { ok: true, fields: { name: 'x' } }))
        await expect(save(fetchImpl)).resolves.toEqual({ name: 'x' })
        const [path, init] = fetchImpl.mock.calls[0]
        expect(path).toBe('/api/entries/update')
        expect(init.method).toBe('POST')
        expect(init.headers.Authorization).toBe('Bearer dummy-token')
        expect(JSON.parse(init.body)).toEqual({ weddingId: 'w1', entryId: 'e1', patch: { name: 'x' } })
    })

    it.each([
        [403, { error: 'Forbidden' }, 'Forbidden'],
        [400, { ok: false, error: 'text-too-long' }, 'text-too-long'],
        [200, { ok: false, error: 'update-failed' }, 'update-failed'],
        [200, {}, 'save-failed-200'],
        [500, '<html>', 'save-failed-500'],
    ])('fails on a %s answer %j', async (status, data, code) => {
        await expect(save(answer(status, data))).rejects.toMatchObject({ code })
    })

    it('fails when the request never gets through', async () => {
        await expect(save(async () => { throw new TypeError('offline') })).rejects.toThrow('offline')
    })

    it('fails without a signed-in user and sends nothing', async () => {
        const fetchImpl = vi.fn()
        await expect(save(fetchImpl, { user: null })).rejects.toMatchObject({ code: 'not-signed-in' })
        expect(fetchImpl).not.toHaveBeenCalled()
    })

    it('sends one save at a time, in the order they were made', async () => {
        const seen = []
        let release
        const gate = new Promise(r => (release = r))
        const fetchImpl = async (_, init) => {
            const { patch } = JSON.parse(init.body)
            seen.push(patch.name)
            if (patch.name === 'first') await gate
            return new Response(JSON.stringify({ ok: true, fields: patch }))
        }
        const a = save(fetchImpl, { patch: { name: 'first' } })
        const b = save(fetchImpl, { patch: { name: 'second' } })
        await new Promise(r => setTimeout(r, 20))
        expect(seen).toEqual(['first'])
        release()
        await Promise.all([a, b])
        expect(seen).toEqual(['first', 'second'])
    })
})

describe('entrySaveMessage', () => {
    const say = code => entrySaveMessage(Object.assign(new Error(code), { code }))

    it('always says the change was not saved', () => {
        for (const code of ['text-too-long', 'name-too-long', 'Forbidden', 'Unauthorized', 'not-signed-in', 'entry-not-found', 'whatever', undefined]) {
            expect(say(code), String(code)).toContain('לא נשמר')
        }
        expect(entrySaveMessage(null)).toContain('לא נשמר')
    })

    it('names the limit that was passed', () => {
        expect(say('text-too-long')).toContain('4000')
        expect(say('name-too-long')).toContain('120')
    })

    it('tells a signed-out person to sign in and a stale page to reload', () => {
        expect(say('Unauthorized')).toContain('התחברו')
        expect(say('entry-not-found')).toContain('רעננו')
    })
})

describe('applyEntryFields: the card after a save', () => {
    const guest = { id: 'e1', name: 'a', imageUrl: 'guest.jpg', imgAspect: 1.5 }

    it('takes plain fields as they are', () => {
        expect(applyEntryFields(guest, { name: 'b', forceSplit: true })).toEqual({ ...guest, name: 'b', forceSplit: true })
    })

    it('shows the new photo and remembers the guest photo, also the second time', () => {
        const once = applyEntryFields(guest, { imageUrlOverride: 'one.jpg', imgAspectOverride: 0.5 })
        expect(once).toMatchObject({ imageUrl: 'one.jpg', imgAspect: 0.5, originalImageUrl: 'guest.jpg' })
        const twice = applyEntryFields(once, { imageUrlOverride: 'two.jpg', imgAspectOverride: null })
        expect(twice).toMatchObject({ imageUrl: 'two.jpg', imgAspect: null, originalImageUrl: 'guest.jpg' })
    })

    it('does not invent a guest photo for a blessing that had none', () => {
        const first = applyEntryFields({ id: 'e2', text: 't' }, { imageUrlOverride: 'one.jpg', imgAspectOverride: 1 })
        const second = applyEntryFields(first, { imageUrlOverride: 'two.jpg', imgAspectOverride: 1 })
        expect(second).toMatchObject({ imageUrl: 'two.jpg', originalImageUrl: null })
    })

    it('leaves a replaced photo replaced when only words change', () => {
        const replaced = applyEntryFields(guest, { imageUrlOverride: 'one.jpg', imgAspectOverride: 0.5 })
        expect(applyEntryFields(replaced, { name: 'b' })).toEqual({ ...replaced, name: 'b' })
    })
})

describe('the manage page', () => {
    const source = readFileSync('src/app/wedding/[weddingId]/admin/page.js', 'utf8')

    it('writes no blessing from the browser: the database rules refuse it', () => {
        expect(source).not.toContain('updateDoc')
    })
})
