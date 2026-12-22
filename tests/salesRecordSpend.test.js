// recordSpend books every call into the day and the running total; a call tagged as a lead review
// is also counted on its own field, which is what the review cap reads.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const writes = vi.hoisted(() => [])
vi.mock('@/lib/firebaseAdmin', () => ({
    adminDb: {
        collection: name => ({
            doc: id => ({ set: async (value, options) => { writes.push({ path: `${name}/${id}`, value, options }) } }),
        }),
    },
}))
vi.mock('firebase-admin/firestore', () => ({
    FieldValue: { increment: by => ({ inc: by }), serverTimestamp: () => 'ts', delete: () => 'del' },
}))

import { recordSpend } from '@/lib/salesAgent/leads'

const entry = { provider: 'anthropic', model: 'm', usd: 0.25, usage: { input_tokens: 10, output_tokens: 5 }, todayISO: '2026-12-01' }

beforeEach(() => { writes.length = 0 })

describe('recordSpend', () => {
    it('adds a reviews-tagged call to usd and to leadReviewUsd, on the day and in the totals', async () => {
        await recordSpend({ ...entry, purpose: 'leadReview' })
        expect(writes.map(w => w.path)).toEqual(['sales_usage/2026-12-01', 'sales_usage/_totals'])
        for (const write of writes) {
            expect(write.value.usd).toEqual({ inc: 0.25 })
            expect(write.value.leadReviewUsd).toEqual({ inc: 0.25 })
            expect(write.options).toEqual({ merge: true })
        }
    })

    it('adds an untagged call to usd only', async () => {
        await recordSpend(entry)
        for (const write of writes) {
            expect(write.value.usd).toEqual({ inc: 0.25 })
            expect(write.value).not.toHaveProperty('leadReviewUsd')
        }
    })

    it('ignores any other purpose', async () => {
        await recordSpend({ ...entry, purpose: 'something-else' })
        expect(writes[0].value).not.toHaveProperty('leadReviewUsd')
    })
})
