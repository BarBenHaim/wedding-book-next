// The lead-review route: the same three doors as the digest, and an answer with counts only.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
    verifyIdToken: vi.fn(),
    isSuperAdmin: vi.fn(),
    runLeadReviews: vi.fn(),
}))
vi.mock('@/lib/firebaseAdmin', () => ({ adminAuth: { verifyIdToken: mocks.verifyIdToken } }))
vi.mock('@/lib/superAdmin', () => ({ isSuperAdmin: mocks.isSuperAdmin }))
vi.mock('@/lib/salesAgent/leadReviewRun', () => ({ runLeadReviews: mocks.runLeadReviews }))

import { GET, maxDuration } from '@/app/api/sales-agent/lead-review/route'

const request = headers => new Request('https://example.test/api/sales-agent/lead-review', { headers })

beforeEach(() => {
    vi.clearAllMocks()
    vi.unstubAllEnvs()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.runLeadReviews.mockResolvedValue({ mode: 'shadow', status: 'ran', reviewed: 2, skipped: 3, failed: 0, stoppedBy: null })
    mocks.isSuperAdmin.mockReturnValue(false)
})

describe('GET /api/sales-agent/lead-review', () => {
    it('allows a minute for a run', () => {
        expect(maxDuration).toBe(60)
    })

    it('refuses a caller without any door and runs nothing', async () => {
        vi.stubEnv('CRON_SECRET', 'cron-secret')
        vi.stubEnv('SALES_AGENT_SECRET', 'shared-secret')
        for (const headers of [{}, { authorization: 'Bearer wrong' }, { 'x-wt-secret': 'wrong' }]) {
            mocks.verifyIdToken.mockRejectedValue(new Error('bad token'))
            expect((await GET(request(headers))).status).toBe(401)
        }
        expect(mocks.runLeadReviews).not.toHaveBeenCalled()
    })

    it('refuses everyone when no secret is configured and the token is not a super admin', async () => {
        mocks.verifyIdToken.mockResolvedValue({ email: 'someone@example.test' })
        expect((await GET(request({ authorization: 'Bearer abc' }))).status).toBe(401)
        expect(mocks.runLeadReviews).not.toHaveBeenCalled()
    })

    it.each([
        ['the cron secret', { authorization: 'Bearer cron-secret' }],
        ['the shared secret', { 'x-wt-secret': 'shared-secret' }],
    ])('runs for %s', async (_name, headers) => {
        vi.stubEnv('CRON_SECRET', 'cron-secret')
        vi.stubEnv('SALES_AGENT_SECRET', 'shared-secret')
        const response = await GET(request(headers))
        expect(response.status).toBe(200)
        expect(await response.json()).toEqual({ ok: true, mode: 'shadow', status: 'ran', reviewed: 2, skipped: 3, failed: 0, stoppedBy: null })
        expect(mocks.runLeadReviews).toHaveBeenCalledTimes(1)
    })

    it('runs for a super-admin token', async () => {
        mocks.verifyIdToken.mockResolvedValue({ email: 'owner@example.test' })
        mocks.isSuperAdmin.mockReturnValue(true)
        expect((await GET(request({ authorization: 'Bearer token' }))).status).toBe(200)
        expect(mocks.runLeadReviews).toHaveBeenCalledTimes(1)
    })

    it('answers 500 with a code and nothing else when the run breaks', async () => {
        vi.stubEnv('CRON_SECRET', 'cron-secret')
        mocks.runLeadReviews.mockRejectedValue(new Error('detail that must not leak 972501110001'))
        const response = await GET(request({ authorization: 'Bearer cron-secret' }))
        expect(response.status).toBe(500)
        expect(await response.json()).toEqual({ ok: false, error: 'run-failed' })
    })
})
