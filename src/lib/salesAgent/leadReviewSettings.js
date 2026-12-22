// admin_settings/leadReview: whether a plan goes out at all, as the customers screen and the morning digest
// both read it, so the two say the same thing about who is waiting. Server only. Throws when unreadable;
// the caller decides what an unread setting means (the safe reading is `off`).

import { adminDb } from '@/lib/firebaseAdmin'
import { readBotEnabled } from './botSwitch'

const REVIEW_MODES = new Set(['off', 'shadow', 'send'])

export async function readReviewSettings() {
    const data = (await adminDb.collection('admin_settings').doc('leadReview').get()).data() || {}
    return {
        mode: REVIEW_MODES.has(data.mode) ? data.mode : 'off', sinceMs: Number(data.sinceMs) > 0 ? Number(data.sinceMs) : null,
        // The two switches the release also holds a plan on.
        allowFallback: data.allowFallback === true, templateTested: !!data.templateTested,
    }
}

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
