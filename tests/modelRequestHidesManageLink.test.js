import { afterEach, describe, expect, it, vi } from 'vitest'
import { callAnthropic, callClaude } from '@/lib/salesAgent/agent'

// The last gate before a provider: whatever a caller forgot, the address does not leave.
describe('a manage link inside a model request', () => {
    const token = 'Q'.repeat(43)
    const link = path => `https://app.weddingtales.co.il/${path}/${token}`
    const input = {
        system: `כתב: ${link('manage')}`,
        messages: [
            { role: 'user', content: `זה לא נפתח ${link('arrange')}` },
            { role: 'assistant', content: [{ type: 'text', text: `הנה ${link('manage')}` }] },
            { role: 'user', content: 'תודה' },
        ],
    }

    afterEach(() => {
        vi.unstubAllGlobals()
        vi.unstubAllEnvs()
    })

    const sent = async call => {
        const bodies = []
        vi.stubEnv('ANTHROPIC_API_KEY', 'test-key')
        vi.stubEnv('OPENAI_API_KEY', 'test-key')
        vi.stubEnv('GEMINI_API_KEY', 'test-key')
        vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
            bodies.push(String(init?.body || ''))
            throw new Error('stop here')
        }))
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        await call().catch(() => {})
        return bodies
    }

    it.each([
        ['Claude', () => callAnthropic(input)],
        ['OpenAI', () => callClaude({ ...input, provider: 'openai' })],
        ['Gemini', () => callClaude({ ...input, provider: 'gemini' })],
        ['the fallback chain', () => callClaude(input)],
    ])('does not reach %s', async (_name, call) => {
        const bodies = await sent(call)
        expect(bodies.length).toBeGreaterThan(0)
        for (const body of bodies) {
            expect(body).not.toContain(token.slice(0, 12))
            expect(body).toContain('תודה')
        }
    })

    it('leaves the request of the caller as it was', async () => {
        await sent(() => callClaude({ ...input, provider: 'openai' }))
        expect(input.messages[0].content).toContain(token)
    })
})
