// A test chat must leave the business untouched (30.11.2026): no follow-up to
// the test number, nothing in the owner's report, and state that closes cleanly.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const db = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn(), update: vi.fn(), delete: vi.fn(), deleteLeads: vi.fn(), order: [] }))
vi.mock('@/lib/firebaseAdmin', () => ({
    adminDb: { collection: () => ({ doc: () => ({ get: db.get, set: db.set, update: db.update, delete: db.delete }) }) },
}))
vi.mock('@/lib/salesAgent/leads', () => ({ deleteLeads: db.deleteLeads }))

import { ownerTestActive, startOwnerTest, stopOwnerTest, touchOwnerTest } from '@/lib/salesAgent/ownerTest'
import { OWNER_TEST_PHONE } from '@/lib/salesAgent/ownerTestCore'
import { isDueFollowUpCandidate } from '@/lib/salesAgent/followupPolicy'
import { findStaleHandoffs } from '@/lib/salesAgent/sweep'
import { buildDigest } from '@/lib/salesAgent/digest'

beforeEach(() => {
    vi.clearAllMocks()
    db.order.length = 0
    db.deleteLeads.mockImplementation(async () => db.order.push('lead'))
    db.set.mockImplementation(async () => db.order.push('set'))
    db.delete.mockImplementation(async () => db.order.push('state'))
})

describe('the state of a test', () => {
    it('opens on a clean first contact', async () => {
        await startOwnerTest(1000)
        expect(db.deleteLeads).toHaveBeenCalledWith([OWNER_TEST_PHONE])
        expect(db.set).toHaveBeenCalledWith({ startedAtMs: 1000, lastAtMs: 1000 })
        expect(db.order).toEqual(['lead', 'set'])
    })
    it('closes the state before removing the test lead', async () => {
        await stopOwnerTest()
        expect(db.order).toEqual(['state', 'lead'])
    })
    it('is extended only while it exists, so a late message cannot reopen it', async () => {
        await touchOwnerTest(2000)
        expect(db.update).toHaveBeenCalledWith({ lastAtMs: 2000 })
        expect(db.set).not.toHaveBeenCalled()
    })
    it('is open only with a recent state document', async () => {
        db.get.mockResolvedValue({ exists: false })
        expect(await ownerTestActive(5000)).toBe(false)
        db.get.mockResolvedValue({ exists: true, data: () => ({ lastAtMs: 4000 }) })
        expect(await ownerTestActive(5000)).toBe(true)
    })
})

describe('a test lead that is still around', () => {
    const now = Date.parse('2026-11-30T12:00:00Z')
    const real = '972501234567'

    it('is never due a follow-up', () => {
        const lead = { stage: 'engaged', followUpAt: '2026-11-29', followUpCount: 0, lastInboundAt: now - 20 * 3600 * 1000, turns: [{ role: 'user', text: 'כמה עולה' }] }
        expect(isDueFollowUpCandidate({ ...lead, phone: real }, '2026-11-30', now)).toBe(true)
        expect(isDueFollowUpCandidate({ ...lead, phone: OWNER_TEST_PHONE }, '2026-11-30', now)).toBe(false)
    })
    it('is not listed as a handoff waiting for the owner', () => {
        const lead = { stage: 'engaged', human: true, humanSince: now - 100 * 3600 * 1000 }
        const found = findStaleHandoffs([{ ...lead, phone: real }, { ...lead, phone: OWNER_TEST_PHONE }], { nowMs: now })
        expect(found.map(l => l.phone)).toEqual([real])
    })
    it('is not in the report', () => {
        const item = { attention: 'handoff', name: 'x', lastInboundMs: now - 1000, createdAtMs: now - 1000 }
        const report = phones => buildDigest(phones.map(phone => ({ ...item, phone })), { todayISO: '2026-11-30', nowMs: now })
        expect(report([real, OWNER_TEST_PHONE])).toEqual(report([real]))
        expect(report([OWNER_TEST_PHONE])).toEqual(report([]))
    })
})
