import { describe, expect, it, vi } from 'vitest'

// 650 leads by phone number: the admin screen used to stop at the first 500.
const docs = Array.from({ length: 650 }, (_, i) => ({ id: `9725${String(i).padStart(8, '0')}`, data: () => ({ stage: 'new' }) }))
vi.mock('@/lib/firebaseAdmin', () => ({
    adminDb: {
        collection: () => ({
            get: async () => ({ docs }),
            limit: n => ({ get: async () => ({ docs: docs.slice(0, n) }) }),
        }),
    },
    adminAuth: {}, adminStorage: {},
}))

import { listLeads } from '../src/lib/salesAgent/leads'

describe('the lead list', () => {
    it('reads every lead when no limit is wanted', async () => {
        expect(await listLeads({ limit: null })).toHaveLength(650)
    })
    it('keeps the earlier default for the other callers', async () => {
        expect(await listLeads()).toHaveLength(500)
    })
})
