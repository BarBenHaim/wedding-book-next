// The owner tries the bot as a lead from their own phone: "בדיקה" opens the
// test, "סיום" closes it. Pure rules; the state lives in ownerTest.js.

// In the 972500000 9XX range, which the customer list leaves out and the
// "delete test leads" sweep removes (leadsCore.isTestPhone).
export const OWNER_TEST_PHONE = '972500000999'

// A test that was never closed must not swallow the owner commands for good.
export const OWNER_TEST_IDLE_MS = 2 * 60 * 60 * 1000

// The whole message must be the word: "בדיקה של הספר" is a message, not a command.
const COMMANDS = Object.freeze({ בדיקה: 'start', סיום: 'stop' })

export function parseOwnerTestCommand(text) {
    const word = String(text || '').replace(/[^\p{L}\p{N}\s]/gu, '').trim()
    return Object.hasOwn(COMMANDS, word) ? COMMANDS[word] : null
}

export function ownerTestRunning(state, nowMs = Date.now()) {
    const lastAt = Number(state?.lastAtMs) || 0
    return lastAt > 0 && nowMs - lastAt < OWNER_TEST_IDLE_MS
}
