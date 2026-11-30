// The door the PC knocks on. It carries no words and no number: only the id of a
// package that was already approved in the database.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ deliverOutbox: vi.fn() }))
vi.mock('@/lib/salesAgent/outbox', () => ({ deliverOutbox: mocks.deliverOutbox }))

import { POST } from '@/app/api/sales-agent/outbox/route'

const call = async body => {
    const response = await POST(new Request('http://localhost/api/sales-agent/outbox', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }))
    return { status: response.status, body: await response.json() }
}
const refused = code => Object.assign(new Error('no'), { code })

beforeEach(() => {
    vi.clearAllMocks()
    mocks.deliverOutbox.mockResolvedValue({ status: 'sent', sent: 4, total: 4 })
})

describe('POST /api/sales-agent/outbox', () => {
    it('delivers the package it is given and nothing else from the request', async () => {
        const result = await call({ id: 'a1b2c3d4e5f6', phone: '972500000000', text: 'ignored' })
        expect(result).toEqual({ status: 200, body: { ok: true, status: 'sent', sent: 4, total: 4 } })
        expect(mocks.deliverOutbox).toHaveBeenCalledWith('a1b2c3d4e5f6')
    })
    it.each(['not json', {}, { id: 7 }, { id: '../sales_leads/x' }, { id: 'short' }])('refuses %j', async body => {
        expect((await call(body)).status).toBe(400)
        expect(mocks.deliverOutbox).not.toHaveBeenCalled()
    })
    it.each(['NOT_FOUND', 'NOT_APPROVED', 'LEAD_NOT_FOUND', 'EMPTY'])('says no more than "not sendable" for %s', async code => {
        mocks.deliverOutbox.mockRejectedValue(refused(code))
        expect(await call({ id: 'a1b2c3d4e5f6' })).toEqual({ status: 409, body: { ok: false, error: 'NOT_SENDABLE' } })
    })
    it.each(['WINDOW_CLOSED', 'LEAD_CLOSED'])('names %s', async code => {
        mocks.deliverOutbox.mockRejectedValue(refused(code))
        expect(await call({ id: 'a1b2c3d4e5f6' })).toEqual({ status: 409, body: { ok: false, error: code } })
    })
    it('reports a send that did not go through', async () => {
        mocks.deliverOutbox.mockResolvedValue({ status: 'failed', sent: 1, total: 4, errorCode: 131053 })
        expect(await call({ id: 'a1b2c3d4e5f6' })).toEqual({ status: 502, body: { ok: false, status: 'failed', sent: 1, total: 4, errorCode: 131053 } })
    })
    it('answers 500 for anything else, without details', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        mocks.deliverOutbox.mockRejectedValue(new Error('database exploded with 972501234567'))
        expect(await call({ id: 'a1b2c3d4e5f6' })).toEqual({ status: 500, body: { ok: false, error: 'FAILED' } })
    })
})
