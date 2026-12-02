import { describe, expect, it } from 'vitest'
import { mediaTurns } from '../src/lib/salesAgent/leadsCore'

// 2.12.2026: a lead sent something the bot cannot read and got a handoff and a
// "someone will get back to you" line, but the chat record held neither, so the
// person opening the lead saw nothing and the outbox thought the window was shut.
describe('what the chat record keeps of an unreadable message', () => {
    it('records what arrived and the line the bot answered with', () => {
        expect(mediaTurns({ messageType: 'audio', ack: 'קיבלתי את ההודעה הקולית.', nowMs: 5 })).toEqual([
            { role: 'user', text: '[הודעה קולית]', at: 5 },
            { role: 'assistant', text: 'קיבלתי את ההודעה הקולית.', at: 5 },
        ])
    })

    it('names a message type WhatsApp does not pass on', () => {
        const [arrived] = mediaTurns({ messageType: 'text', providerType: 'unsupported', ack: 'קיבלתי', nowMs: 1 })
        expect(arrived).toEqual({ role: 'user', text: '[הודעה שלא נקראה: unsupported]', at: 1 })
    })

    it('does not invent an answer that was not sent', () => {
        expect(mediaTurns({ messageType: 'image', ack: '', nowMs: 1 })).toEqual([{ role: 'user', text: '[תמונה]', at: 1 }])
    })
})
