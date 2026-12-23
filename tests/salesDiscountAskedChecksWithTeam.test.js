// 22.12.2026, the owner: the bot must not write "there are no discounts or deals, the price is the same for
// everyone". Asked about a discount, a deal or a special price it says in one line that it will check with
// the team, and hands the chat over. It still never offers or promises one.
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/firebaseAdmin', () => ({ adminDb: {}, adminStorage: {} }))

import { buildSystemPrompt } from '../src/lib/salesAgent/prompt'
import { MITZVAH_OFFER } from '../src/lib/salesAgent/mitzvah'

const mitzvahLead = { offer: MITZVAH_OFFER, eventType: 'bar_mitzvah', stage: 'engaged', turns: [] }
const otherLead = { eventType: 'wedding', stage: 'engaged', turns: [] }

describe.each([
    ['a bar mitzvah lead', mitzvahLead],
    ['any other lead', otherLead],
])('the system prompt for %s', (_name, lead) => {
    const prompt = buildSystemPrompt(lead, '2026-12-22')

    it('never tells the model to say there are no discounts or that the price is the same for everyone', () => {
        expect(prompt).not.toMatch(/אין הנחות ואין מבצעים/)
        expect(prompt).not.toMatch(/^- אין הנחות/m)
        expect(prompt).toMatch(/לא אומרים שאין הנחות/)
        expect(prompt).toMatch(/לא אומרים שהמחיר אחיד לכולם/)
    })

    it('sends a question about a discount, a deal or a special price to the team', () => {
        expect(prompt).toMatch(/הנחה, מבצע או מחיר מיוחד/)
        expect(prompt).toMatch(/בודקים את זה עם הצוות/)
    })

    it('still forbids offering or promising one', () => {
        expect(prompt).toMatch(/לא מציעים ולא מבטיחים/)
    })
})
