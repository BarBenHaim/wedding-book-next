import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/superAdmin', () => ({ isSuperAdmin: email => email === 'admin@example.test' }))

import { coverUploadPath, saveQueue, writeDesign } from '@/lib/designSave'

const payload = { coverDesign: { coverImageScale: 128 } }
const admin = { email: 'admin@example.test', getIdToken: async () => 'admin-token' }
const couple = { email: 'couple@example.test', getIdToken: async () => 'couple-token' }
const answer = (status, body) => vi.fn(async () => new Response(JSON.stringify(body), { status }))

describe('saving a design from the viewer', () => {
    let writeDirect
    beforeEach(() => { writeDirect = vi.fn(async () => {}) })

    it('sends the super-admin through the server, because the rules refuse that browser write', async () => {
        const fetchImpl = answer(200, { success: true, updated: ['coverDesign'] })
        await writeDesign({ weddingId: 'wed-1', payload, user: admin, fetchImpl, writeDirect })
        expect(writeDirect).not.toHaveBeenCalled()
        const [url, init] = fetchImpl.mock.calls[0]
        expect(url).toBe('/api/admin/weddings')
        expect(init.method).toBe('PATCH')
        expect(init.headers).toEqual({ 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' })
        expect(JSON.parse(init.body)).toEqual({ weddingId: 'wed-1', patch: payload })
    })

    it('keeps the couple writing their own event directly', async () => {
        const fetchImpl = vi.fn()
        await writeDesign({ weddingId: 'wed-1', payload, user: couple, fetchImpl, writeDirect })
        expect(writeDirect).toHaveBeenCalledWith(payload)
        expect(fetchImpl).not.toHaveBeenCalled()
    })

    it('sends the super-admin saves one after another, so an older one never lands last', async () => {
        const landed = []
        const fetchImpl = vi.fn(async (url, init) => {
            const { patch } = JSON.parse(init.body)
            if (patch.coverDesign.coverImageScale === 100) await new Promise(done => setTimeout(done, 20))
            landed.push(patch.coverDesign.coverImageScale)
            return new Response(JSON.stringify({ updated: ['coverDesign'] }), { status: 200 })
        })
        const save = scale => writeDesign({ weddingId: 'wed-1', payload: { coverDesign: { coverImageScale: scale } }, user: admin, fetchImpl, writeDirect })
        await Promise.all([save(100), save(128)])
        expect(landed).toEqual([100, 128])
    })

    it('never holds a direct write behind another one: offline, Firestore queues them itself', async () => {
        const started = []
        const stuck = data => { started.push(data); return new Promise(() => {}) }
        writeDesign({ weddingId: 'wed-1', payload: { n: 1 }, user: couple, fetchImpl: vi.fn(), writeDirect: stuck })
        writeDesign({ weddingId: 'wed-1', payload: { n: 2 }, user: couple, fetchImpl: vi.fn(), writeDirect: stuck })
        await Promise.resolve()
        expect(started).toEqual([{ n: 1 }, { n: 2 }])
    })

    it('fails when the server refuses', async () => {
        await expect(writeDesign({ weddingId: 'wed-1', payload, user: admin, fetchImpl: answer(403, { error: 'Forbidden' }), writeDirect }))
            .rejects.toThrow('403')
    })

    it('fails when the server saved something else but not the design', async () => {
        const fetchImpl = answer(200, { success: true, updated: ['bookDesignPresetId'] })
        await expect(writeDesign({ weddingId: 'wed-1', payload: { bookDesign: {}, bookDesignPresetId: null }, user: admin, fetchImpl, writeDirect }))
            .rejects.toThrow('bookDesign')
    })

    it('passes on a refused direct write', async () => {
        const refused = vi.fn(async () => { throw new Error('permission-denied') })
        await expect(writeDesign({ weddingId: 'wed-1', payload, user: couple, fetchImpl: vi.fn(), writeDirect: refused }))
            .rejects.toThrow('permission-denied')
    })
})

describe('where an uploaded cover is stored', () => {
    it('gets a new name every time: the storage rules refuse writing over a file', () => {
        const first = coverUploadPath('wed-1', 'image/png', 1000)
        const second = coverUploadPath('wed-1', 'image/png', 2000)
        expect(first).toMatch(/^weddings\/wed-1\/cover-1000-[a-z0-9]+\.png$/)
        expect(second).not.toBe(first)
        expect(coverUploadPath('wed-1', 'image/png', 1000)).not.toBe(first)
    })

    it('takes the ending from the picture type', () => {
        expect(coverUploadPath('wed-1', 'image/jpeg', 1)).toMatch(/\.jpeg$/)
        expect(coverUploadPath('wed-1', '', 1)).toMatch(/\.jpeg$/)
        expect(coverUploadPath('wed-1', 'image/svg+xml', 1)).toMatch(/\.svg$/)
    })
})

describe('saves that follow each other', () => {
    it('land in the order they were made, even when the first one is slow', async () => {
        const run = saveQueue()
        const landed = []
        const slow = run(() => new Promise(done => setTimeout(() => { landed.push('older'); done() }, 20)))
        const fast = run(async () => { landed.push('newer') })
        await Promise.all([slow, fast])
        expect(landed).toEqual(['older', 'newer'])
    })

    it('still runs the next one after a failure, and reports each on its own', async () => {
        const run = saveQueue()
        const failed = run(async () => { throw new Error('offline') })
        const next = run(async () => 'ok')
        await expect(failed).rejects.toThrow('offline')
        await expect(next).resolves.toBe('ok')
    })
})
