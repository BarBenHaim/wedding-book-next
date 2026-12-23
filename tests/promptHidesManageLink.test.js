import { describe, expect, it } from 'vitest'
import { buildSystemPrompt } from '@/lib/salesAgent/prompt'
import { decideSalesTurn } from '@/lib/salesAgent/decisionPolicy'

// The message just received is quoted into the system prompt, apart from the chat messages.
describe('a manage link a lead pastes', () => {
    const token = 'Q'.repeat(43)
    it.each(['manage', 'arrange'])('does not reach the model inside the quote of a /%s address', path => {
        const incomingText = `הקישור לא נפתח https://app.weddingtales.co.il/${path}/${token}`
        const lead = { stage: 'engaged', turns: [] }
        const turnDecision = decideSalesTurn({ lead, incomingText, todayISO: '2026-12-23' })
        const prompt = buildSystemPrompt(lead, '2026-12-23', { turnDecision, incomingText })
        // The quote is there; only the address is gone from it.
        expect(JSON.stringify(prompt)).toContain('מה שהוא כתב הרגע')
        expect(JSON.stringify(prompt)).not.toContain(token.slice(0, 12))
    })
})
