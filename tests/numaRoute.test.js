import { afterEach, describe, expect, it, vi } from 'vitest'

const openWebBook = vi.fn()
vi.mock('@/lib/firebaseAdmin', () => ({ adminDb: {}, adminAuth: {}, adminStorage: {} }))
vi.mock('@/lib/server/numaOpen', () => ({ openWebBook }))

afterEach(() => { vi.unstubAllEnvs(); openWebBook.mockReset() })

describe('POST /api/numa/open', () => {
    it('is not there while pay at the end is off, and opens nothing', async () => {
        vi.stubEnv('TALI_PAY_AT_END', 'false')
        const { POST } = await import('@/app/api/numa/open/route')
        const res = await POST(new Request('http://x/api/numa/open', { method: 'POST', body: '{}' }))
        expect(res.status).toBe(404)
        expect(openWebBook).not.toHaveBeenCalled()
    })
})
