// The owner tries the bot as a lead from their own phone (30.11.2026).
import { describe, expect, it } from 'vitest'
import { OWNER_TEST_IDLE_MS, OWNER_TEST_PHONE, ownerTestRunning, parseOwnerTestCommand } from '@/lib/salesAgent/ownerTestCore'
import { isTestPhone, parseOwnerCommand } from '@/lib/salesAgent/leadsCore'

describe('the two words', () => {
    it.each([['בדיקה', 'start'], [' בדיקה! ', 'start'], ['סיום', 'stop'], ['סיום.', 'stop']])('reads %s', (text, command) => {
        expect(parseOwnerTestCommand(text)).toBe(command)
    })
    it.each(['', null, 'דוח', 'מצב', 'בדיקה של הספר', 'סיום האירוע', 'סיכום'])('does not read %s', text => {
        expect(parseOwnerTestCommand(text)).toBeNull()
    })
    it('does not collide with the other owner commands', () => {
        expect(parseOwnerCommand('בדיקה')).toBeNull()
        expect(parseOwnerCommand('סיום')).toBeNull()
    })
})

describe('the test lead', () => {
    it('lives on a number the customer list and the test sweep already treat as a test', () => {
        expect(isTestPhone(OWNER_TEST_PHONE)).toBe(true)
    })
    it('closes by itself after two quiet hours, so the owner commands come back', () => {
        const now = 1_800_000_000_000
        expect(OWNER_TEST_IDLE_MS).toBe(2 * 60 * 60 * 1000)
        expect(ownerTestRunning({ lastAtMs: now - OWNER_TEST_IDLE_MS + 1000 }, now)).toBe(true)
        expect(ownerTestRunning({ lastAtMs: now - OWNER_TEST_IDLE_MS }, now)).toBe(false)
        expect(ownerTestRunning(null, now)).toBe(false)
        expect(ownerTestRunning({}, now)).toBe(false)
    })
})
