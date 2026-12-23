// admin_settings/leadReview: whether a plan goes out at all, as the customers screen and the morning digest
// both read it, so the two say the same thing about who is waiting. Server only. Throws when unreadable;
// the caller decides what an unread setting means (the safe reading is `off`).

import { adminDb } from '@/lib/firebaseAdmin'
import { readBotEnabled } from './botSwitch'

const REVIEW_MODES = new Set(['off', 'shadow', 'send'])

// The day this feature was made. A start date before it is a mistake (seconds instead of milliseconds, a
// zero, a string), and would let every old lead be written to without the owner's yes: it counts as none.
export const EARLIEST_SINCE_MS = Date.parse('2026-12-22T00:00:00Z')

// The one reading of the document, for the runs and for the screen. Anything unclear is the closed answer.
export const parseReviewSettings = data => ({
    mode: REVIEW_MODES.has(data?.mode) ? data.mode : 'off',
    sinceMs: Number.isFinite(data?.sinceMs) && data.sinceMs >= EARLIEST_SINCE_MS ? data.sinceMs : null,
    // Reviews a fallback provider wrote may go out.
    allowFallback: data?.allowFallback === true,
    // A test message in the template reached the owner's phone.
    templateTested: data?.templateTested === true,
})

export const readReviewSettings = async () =>
    parseReviewSettings((await adminDb.collection('admin_settings').doc('leadReview').get()).data())

// The settings with the bot's own switch, as the screen hands them to reviewOf. A part that cannot be read
// is left out, never guessed: with no settings this is undefined (the caller reads that as `off`), and an
// unread bot switch counts as off, the way the screen counts it.
export async function readReviewContext() {
    const [settings, bot] = await Promise.all([
        readReviewSettings().catch(() => null),
        readBotEnabled().catch(() => null),
    ])
    return settings ? { ...settings, agentEnabled: bot === true } : undefined
}
