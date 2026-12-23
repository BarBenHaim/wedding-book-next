import { afterEach, describe, it, expect, vi } from 'vitest'
import { PACKAGES, ADDONS, STAGES, findPackage, FACTS, MEDIA_KEYS, findMedia, BUSINESS, DEPOSIT, SALES_LINKS } from '@/lib/salesAgent/catalog'
import { buildSystemPrompt, buildFollowUpPrompt, addDaysISO, formatHebrewDate } from '@/lib/salesAgent/prompt'
import { callClaude, parseAgentJson, normalizePhone, resolveFollowUp, sanitizeReply } from '@/lib/salesAgent/agent'
// leadsCore, not leads: importing leads.js boots the Firebase Admin SDK,
// which needs service-account credentials the test runner has no business
// holding. The pure logic lives in leadsCore for exactly this reason.
import { toApiMessages, trimTurns, isPausedForHuman, isOwnEcho, isOwnMediaEcho, OWN_MEDIA_ECHO_WINDOW_MS, parseOwnerCommand, MAX_TURNS, HUMAN_PAUSE_HOURS } from '@/lib/salesAgent/leadsCore'
// 22.12.2026: the free book is switched off in production (catalog.startsFree). This file covers it switched on.
process.env.WT_FREE_BOOK = 'on'

// The agent talks to paying customers with no human in the loop. These
// tests pin the things that would be expensive to discover in production:
// a wrong price in the prompt, a lead that silently stops being chased,
// a malformed model answer reaching a customer as-is.

// What the Anthropic SDK reads: a real Response.
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const claudeAnswer = (text, extra = {}) => ({
    id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: 'end_turn',
    content: [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'text', text }],
    usage: { input_tokens: 10, output_tokens: 5 }, ...extra,
})
// A body that never finishes, and fails the way fetch does when the request is aborted.
const stalled = (status, signal) => new Response(new ReadableStream({
    start(controller) {
        signal.addEventListener('abort', () => controller.error(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true })
    },
}), { status, headers: { 'content-type': 'application/json' } })

afterEach(() => {
    vi.unstubAllGlobals()
    delete process.env.ANTHROPIC_API_KEY
    delete process.env.OPENAI_API_KEY
    delete process.env.GEMINI_API_KEY
    delete process.env.OPENAI_SALES_MODEL
})

describe('provider body deadline', () => {
    it('marks a missing API key as an explicit zero-fetch provider failure', async () => {
        delete process.env.ANTHROPIC_API_KEY

        await expect(callClaude({ system: 'system', messages: [] })).rejects.toMatchObject({
            providerStarted: false,
            errorCode: 'provider_error',
        })
    })

    it('never includes a non-OK provider body, prompt, or secret in the thrown error', async () => {
        process.env.ANTHROPIC_API_KEY = 'api-key-secret-sentinel'
        vi.stubGlobal('fetch', vi.fn(async () => reply({ error: { message: 'provider-body-sentinel customer-text-sentinel' } }, 500)))

        const error = await callClaude({
            system: 'prompt-secret-sentinel', messages: [], deadlineAtMs: Date.now() + 1_000,
        }).catch(err => err)

        expect(error).toMatchObject({ providerStarted: true, errorCode: 'provider_error', status: 500 })
        expect(error.message).not.toContain('provider-body-sentinel')
        expect(error.message).not.toContain('customer-text-sentinel')
        expect(error.message).not.toContain('prompt-secret-sentinel')
        expect(error.message).not.toContain('api-key-secret-sentinel')
    })

    it('normalizes an arbitrary fetch rejection instead of rethrowing its message', async () => {
        process.env.ANTHROPIC_API_KEY = 'api-key-secret-sentinel'
        vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network-body-sentinel customer-sentinel')))

        const error = await callClaude({ system: 'prompt-sentinel', messages: [] }).catch(err => err)

        expect(error).toMatchObject({ providerStarted: true, errorCode: 'provider_error' })
        expect(error.message).toBe('anthropic provider_error')
        expect(error.message).not.toContain('network-body-sentinel')
        expect(error.message).not.toContain('customer-sentinel')
    })

    it('aborts a stalled JSON body after headers arrive before the absolute deadline', async () => {
        process.env.ANTHROPIC_API_KEY = 'test-secret'
        const fetch = vi.fn(async (_, { signal }) => stalled(200, signal))
        vi.stubGlobal('fetch', fetch)

        await expect(callClaude({ system: 'system', messages: [], deadlineAtMs: Date.now() + 12 })).rejects.toThrow('anthropic timeout')
        expect(fetch).toHaveBeenCalledTimes(1)
    })

    it('rethrows an aborted non-OK body as a timeout rather than a provider error', async () => {
        process.env.ANTHROPIC_API_KEY = 'test-secret'
        vi.stubGlobal('fetch', vi.fn(async (_, { signal }) => stalled(500, signal)))

        await expect(callClaude({ system: 'system', messages: [], deadlineAtMs: Date.now() + 12 })).rejects.toThrow('anthropic timeout')
    })

    it('preserves the first fetch when an unknown-model fallback expires before its fetch', async () => {
        process.env.ANTHROPIC_API_KEY = 'test-secret'
        vi.spyOn(console, 'error').mockImplementation(() => {})
        const now = vi.spyOn(Date, 'now')
        now.mockReturnValueOnce(0).mockReturnValue(100)
        const fetch = vi.fn(async () => reply({ error: { type: 'not_found_error', message: 'unknown model' } }, 404))
        vi.stubGlobal('fetch', fetch)

        await expect(callClaude({
            system: 'system', messages: [], model: 'unknown-model', deadlineAtMs: 100,
        })).rejects.toMatchObject({ providerStarted: true })
        expect(fetch).toHaveBeenCalledTimes(1)
    })
})

describe('sales model provider fallback', () => {
    it('uses Gemini JSON mode when it is the only configured sales provider', async () => {
        process.env.GEMINI_API_KEY = 'gemini-secret-sentinel'
        const fetch = vi.fn().mockResolvedValue({
            ok: true,
            status: 200,
            json: vi.fn().mockResolvedValue({
                modelVersion: 'gemini-3.6-flash',
                candidates: [{
                    content: { parts: [{ text: '{"messages":["ok"],"stage":"engaged","handoff":false}' }] },
                    finishReason: 'STOP',
                }],
                usageMetadata: { promptTokenCount: 40, candidatesTokenCount: 12, thoughtsTokenCount: 3 },
            }),
        })
        vi.stubGlobal('fetch', fetch)

        const result = await callClaude({
            system: 'system',
            messages: [{ role: 'user', content: 'hello' }, { role: 'assistant', content: 'hi' }],
            deadlineAtMs: Date.now() + 5_000,
        })

        expect(result).toMatchObject({
            provider: 'gemini',
            model: 'gemini-3.6-flash',
            usage: { input_tokens: 40, output_tokens: 15 },
        })
        expect(fetch).toHaveBeenCalledTimes(1)
        expect(fetch.mock.calls[0][0]).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.6-flash:generateContent')
        const request = JSON.parse(fetch.mock.calls[0][1].body)
        expect(request).toMatchObject({
            systemInstruction: { parts: [{ text: 'system' }] },
            contents: [
                { role: 'user', parts: [{ text: 'hello' }] },
                { role: 'model', parts: [{ text: 'hi' }] },
            ],
            generationConfig: { responseMimeType: 'application/json' },
        })
        expect(fetch.mock.calls[0][1].headers['x-goog-api-key']).toBe('gemini-secret-sentinel')
    })

    it('normalizes Gemini provider errors without leaking the response or key', async () => {
        process.env.GEMINI_API_KEY = 'gemini-secret-sentinel'
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
            ok: false,
            status: 429,
            text: vi.fn().mockResolvedValue('gemini-body-sentinel customer-sentinel'),
        }))

        const error = await callClaude({
            system: 'prompt-sentinel', messages: [], provider: 'gemini', model: 'gemini-3.6-flash',
            deadlineAtMs: Date.now() + 5_000,
        }).catch(err => err)

        expect(error).toMatchObject({ provider: 'gemini', providerStarted: true, errorCode: 'rate_limit', status: 429 })
        expect(error.message).toBe('gemini rate_limit status 429')
        expect(error.message).not.toContain('gemini-body-sentinel')
        expect(error.message).not.toContain('customer-sentinel')
        expect(error.message).not.toContain('gemini-secret-sentinel')
    })

    // 19.9: gpt-4.1-mini answered a normal turn in 10.6s, the explicit-provider
    // path capped it at 10s, and the customer got the canned catalog line with
    // half the route budget unused. An explicit provider gets the full attempt.
    it('gives an explicitly selected provider the full 16s attempt, not the 10s chain slice', async () => {
        vi.useFakeTimers()
        try {
            process.env.OPENAI_API_KEY = 'openai-secret-sentinel'
            let aborted = false
            const fetch = vi.fn((_, { signal }) => new Promise((resolve, reject) => {
                signal.addEventListener('abort', () => { aborted = true; reject(Object.assign(new Error('aborted'), { name: 'AbortError' })) })
                setTimeout(() => resolve({
                    ok: true, status: 200,
                    json: async () => ({ model: 'gpt-4.1-mini', choices: [{ message: { content: '{"messages":["ok"],"stage":"engaged","handoff":false}' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1 } }),
                }), 12_000)
            }))
            vi.stubGlobal('fetch', fetch)
            const pending = callClaude({ system: 's', messages: [], provider: 'openai', model: 'gpt-4.1-mini', deadlineAtMs: Date.now() + 20_000 })
            await vi.advanceTimersByTimeAsync(12_100)
            const result = await pending
            expect(aborted).toBe(false)
            expect(result.provider).toBe('openai')
        } finally {
            vi.useRealTimers()
        }
    })

    it('honors an explicit OpenAI model without first calling Anthropic', async () => {
        process.env.ANTHROPIC_API_KEY = 'anthropic-secret-sentinel'
        process.env.OPENAI_API_KEY = 'openai-secret-sentinel'
        const fetch = vi.fn().mockResolvedValue({
            ok: true,
            status: 200,
            json: vi.fn().mockResolvedValue({
                model: 'gpt-4.1-mini',
                choices: [{ message: { content: '{"messages":["ok"],"stage":"engaged","handoff":false}' }, finish_reason: 'stop' }],
                usage: { prompt_tokens: 10, completion_tokens: 5 },
            }),
        })
        vi.stubGlobal('fetch', fetch)

        const result = await callClaude({
            system: 'system', messages: [], provider: 'openai', model: 'gpt-4.1-mini',
            deadlineAtMs: Date.now() + 5_000,
        })

        expect(result.provider).toBe('openai')
        expect(fetch).toHaveBeenCalledTimes(1)
        expect(fetch.mock.calls[0][0]).toBe('https://api.openai.com/v1/chat/completions')
        expect(JSON.parse(fetch.mock.calls[0][1].body).model).toBe('gpt-4.1-mini')
    })

    it('keeps the conversation alive with OpenAI when Anthropic has no credit', async () => {
        process.env.ANTHROPIC_API_KEY = 'anthropic-secret-sentinel'
        process.env.OPENAI_API_KEY = 'openai-secret-sentinel'
        const fetch = vi.fn()
            .mockResolvedValueOnce(reply({ error: { type: 'invalid_request_error', message: 'Your credit balance is too low provider-body-sentinel' } }, 400))
            .mockResolvedValueOnce({
                ok: true,
                status: 200,
                json: vi.fn().mockResolvedValue({
                    model: 'gpt-4.1-mini-2025-04-14',
                    choices: [{ message: { content: '{"messages":["fallback-ok"],"stage":"engaged","handoff":false}' }, finish_reason: 'stop' }],
                    usage: { prompt_tokens: 120, completion_tokens: 30, prompt_tokens_details: { cached_tokens: 20 } },
                }),
            })
        vi.stubGlobal('fetch', fetch)

        const result = await callClaude({ system: 'system', messages: [{ role: 'user', content: 'hello' }], deadlineAtMs: Date.now() + 5_000 })

        expect(result).toMatchObject({
            text: expect.stringContaining('fallback-ok'),
            provider: 'openai',
            model: 'gpt-4.1-mini-2025-04-14',
            usage: { input_tokens: 100, output_tokens: 30, cache_read_input_tokens: 20 },
        })
        expect(fetch).toHaveBeenCalledTimes(2)
        expect(String(fetch.mock.calls[0][0])).toBe('https://api.anthropic.com/v1/messages')
        expect(fetch.mock.calls[1][0]).toBe('https://api.openai.com/v1/chat/completions')
        const openAiRequest = JSON.parse(fetch.mock.calls[1][1].body)
        expect(openAiRequest).toMatchObject({
            model: 'gpt-4.1-mini',
            response_format: { type: 'json_object' },
            messages: [{ role: 'system', content: 'system' }, { role: 'user', content: 'hello' }],
        })
    })

    it('uses OpenAI when the Anthropic key is absent without claiming an Anthropic fetch', async () => {
        process.env.OPENAI_API_KEY = 'openai-secret-sentinel'
        const fetch = vi.fn().mockResolvedValue({
            ok: true,
            status: 200,
            json: vi.fn().mockResolvedValue({
                model: 'gpt-4.1-mini',
                choices: [{ message: { content: '{"messages":["ok"],"stage":"engaged","handoff":false}' }, finish_reason: 'stop' }],
                usage: { prompt_tokens: 10, completion_tokens: 5 },
            }),
        })
        vi.stubGlobal('fetch', fetch)

        const result = await callClaude({ system: 'system', messages: [], deadlineAtMs: Date.now() + 5_000 })

        expect(result.provider).toBe('openai')
        expect(fetch).toHaveBeenCalledTimes(1)
        expect(fetch.mock.calls[0][0]).toBe('https://api.openai.com/v1/chat/completions')
    })

    it('normalizes both-provider failures without leaking either body, prompt, or secret', async () => {
        process.env.ANTHROPIC_API_KEY = 'anthropic-secret-sentinel'
        process.env.OPENAI_API_KEY = 'openai-secret-sentinel'
        vi.stubGlobal('fetch', vi.fn()
            .mockResolvedValueOnce(reply({ error: { message: 'anthropic-body-sentinel' } }, 500))
            .mockResolvedValueOnce({ ok: false, status: 500, text: vi.fn().mockResolvedValue('openai-body-sentinel') }))

        const error = await callClaude({ system: 'prompt-sentinel', messages: [], deadlineAtMs: Date.now() + 5_000 }).catch(err => err)

        expect(error).toMatchObject({ providerStarted: true, errorCode: 'provider_error', provider: 'openai' })
        expect(error.message).toBe('openai provider_error status 500')
        for (const secret of ['anthropic-body-sentinel', 'openai-body-sentinel', 'prompt-sentinel', 'anthropic-secret-sentinel', 'openai-secret-sentinel']) {
            expect(error.message).not.toContain(secret)
        }
    })
})

describe('current Claude models', () => {
    const ask = extra => callClaude({
        system: 'system', messages: [{ role: 'user', content: 'hello' }], provider: 'anthropic',
        model: 'claude-opus-5-5', deadlineAtMs: Date.now() + 5_000, ...extra,
    })
    const sent = fetch => JSON.parse(fetch.mock.calls[0][1].body)

    it('asks the way the current API accepts: low effort, room to think, a refusal fallback, no sampling', async () => {
        process.env.ANTHROPIC_API_KEY = 'anthropic-secret-sentinel'
        const fetch = vi.fn(async () => reply(claudeAnswer('{"messages":["ok"]}')))
        vi.stubGlobal('fetch', fetch)

        const result = await ask({ temperature: 0.3 })

        expect(result).toMatchObject({ provider: 'anthropic', model: 'claude-opus-5-5', text: '{"messages":["ok"]}', stopReason: 'end_turn' })
        expect(sent(fetch)).toMatchObject({ model: 'claude-opus-5-5', output_config: { effort: 'low' }, fallbacks: 'default' })
        expect(sent(fetch).max_tokens).toBeGreaterThanOrEqual(4096)
        expect(sent(fetch)).not.toHaveProperty('temperature')
        expect(sent(fetch)).not.toHaveProperty('thinking')
        expect(new Headers(fetch.mock.calls[0][1].headers).get('anthropic-beta')).toContain('server-side-fallback-2026-07-01')
    })

    it('sends no sampling parameter to an older model either', async () => {
        process.env.ANTHROPIC_API_KEY = 'anthropic-secret-sentinel'
        const fetch = vi.fn(async () => reply(claudeAnswer('ok', { model: 'claude-haiku-4-5' })))
        vi.stubGlobal('fetch', fetch)

        await ask({ model: 'claude-haiku-4-5' })

        expect(sent(fetch)).not.toHaveProperty('temperature')
        expect(sent(fetch)).not.toHaveProperty('output_config')
        expect(sent(fetch)).not.toHaveProperty('fallbacks')
    })

    it.each([
        ['a refusal', { stop_reason: 'refusal', content: [] }],
        ['an answer with no words', { stop_reason: 'max_tokens', content: [{ type: 'thinking', thinking: '', signature: 's' }] }],
    ])('treats %s as a failed call', async (_, extra) => {
        process.env.ANTHROPIC_API_KEY = 'anthropic-secret-sentinel'
        vi.stubGlobal('fetch', vi.fn(async () => reply(claudeAnswer('', extra))))

        await expect(ask()).rejects.toMatchObject({ provider: 'anthropic', errorCode: 'provider_error', providerStarted: true })
    })

    it('does not quietly answer with another Claude model when its id is refused', async () => {
        process.env.ANTHROPIC_API_KEY = 'anthropic-secret-sentinel'
        const fetch = vi.fn(async () => reply({ error: { type: 'not_found_error', message: 'model: claude-opus-5-5' } }, 404))
        vi.stubGlobal('fetch', fetch)

        await expect(ask()).rejects.toMatchObject({ errorCode: 'provider_error', status: 404 })
        expect(fetch).toHaveBeenCalledTimes(1)
    })

    it('falls back to the OpenAI model, never sending it a Claude id, and says why', async () => {
        process.env.ANTHROPIC_API_KEY = 'anthropic-secret-sentinel'
        process.env.OPENAI_API_KEY = 'openai-secret-sentinel'
        const fetch = vi.fn()
            .mockResolvedValueOnce(reply({ error: { message: 'Your credit balance is too low' } }, 400))
            .mockResolvedValueOnce({
                ok: true, status: 200,
                json: async () => ({ model: 'gpt-4.1-mini', choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1 } }),
            })
        vi.stubGlobal('fetch', fetch)

        const result = await ask()

        expect(JSON.parse(fetch.mock.calls[1][1].body).model).toBe('gpt-4.1-mini')
        expect(result).toMatchObject({ provider: 'openai', fallbackFrom: 'anthropic', fallbackError: 'low_credit' })
    })
})

describe('a fallback that fails too', () => {
    it('still says Claude failed first', async () => {
        process.env.ANTHROPIC_API_KEY = 'anthropic-secret-sentinel'
        process.env.OPENAI_API_KEY = 'openai-secret-sentinel'
        vi.stubGlobal('fetch', vi.fn()
            .mockResolvedValueOnce(reply({ error: { message: 'slow down' } }, 429))
            .mockResolvedValueOnce({ ok: false, status: 500, text: async () => 'x', json: async () => ({}) }))

        await expect(callClaude({ system: 's', messages: [], deadlineAtMs: Date.now() + 5_000 }))
            .rejects.toMatchObject({ provider: 'openai', fallbackFrom: 'anthropic', fallbackError: 'rate_limit', fallbackStatus: 429 })
    })
})

describe('catalog — the only facts the agent may state', () => {
    it('carries the live prices and checkout links', () => {
        // One package since 23.11 (Bar dropped the digital-only book).
        // "פרימיום מלכותי" (1,490) was removed on 19.9 - the shop never sold it.
        expect(PACKAGES.map(p => p.price)).toEqual([690])
        expect(findPackage('premium')).toBeFalsy()
        expect(findPackage('printed').includes).toEqual(expect.arrayContaining([
            'ספר דיגיטלי וקובץ PDF להורדה',
            'ספר מודפס בכריכה קשה 22x22',
        ]))
        // 22.11: the printed book is paid as a deposit, and what the bot
        // sends a lead is the sales page, not a bare checkout.
        expect(findPackage('printed').checkout).toBe(SALES_LINKS.page)
        expect(findPackage('printed').depositCheckout).toContain('add-to-cart=6271')
        expect(findPackage('printed').depositCheckout).toContain('wt_dep=1')
        expect(findPackage('digital')).toBeFalsy()
    })

    it('carries the deposit funnel as facts, and nothing that promises manual work', () => {
        // The total stays 690; 90 today and 600 at print approval add up to it.
        expect(DEPOSIT.amount + DEPOSIT.balance).toBe(findPackage('printed').price)
        expect(findPackage('printed')).toMatchObject({ deposit: 90, balance: 600 })
        const facts = FACTS.join(' ')
        expect(facts).toContain('90')
        expect(facts).toContain('600')
        expect(facts).toMatch(/החזר מלא/)
        // Everything after payment is automatic since 22.11.
        expect(facts).not.toMatch(/48 שעות|ליווי|יוצרים קשר בוואטסאפ|להתחלת העיצוב/)
        expect(facts).toMatch(/אחרי התשלום הכול אוטומטי/)
        // Both old landing fields point at the sales page now.
        expect(BUSINESS.landing).toBe(SALES_LINKS.page)
        expect(BUSINESS.infoPage).toBe(SALES_LINKS.page)
    })

    it('marks exactly one package as the recommendation', () => {
        // Two "recommended" badges is a confused pitch; zero is a passive one.
        expect(PACKAGES.filter(p => p.recommended)).toHaveLength(1)
        expect(findPackage('printed').recommended).toBe(true)
    })

    it('prices every add-on', () => {
        for (const a of ADDONS) {
            expect(a.name.length).toBeGreaterThan(2)
            expect(Number.isFinite(a.price)).toBe(true)
        }
    })

    it('keeps the funnel stages in order, closed states last', () => {
        expect(STAGES[0]).toBe('new')
        expect(STAGES.indexOf('offer_sent')).toBeGreaterThan(STAGES.indexOf('engaged'))
        expect(STAGES).toContain('closed_won')
    })
})

describe('system prompt — what actually reaches the model', () => {
    it('injects the exact deterministic turn contract before wording', () => {
        const turnDecision = {
            conversationKind: 'sales',
            intent: 'price',
            nextBestAction: 'answer',
            maxMessages: 1,
            maxChars: 180,
            maxQuestions: 1,
            knownFacts: ['eventType', 'eventDate'],
            forbiddenRepeats: ['eventType', 'eventDate'],
            modelEligible: true,
        }
        const prompt = buildSystemPrompt({ eventType: 'bar_mitzvah', eventDate: '2026-11-05' }, '2026-08-16', { turnDecision, incomingText: 'כמה זה עולה?' })
        // Rendered as a Hebrew briefing, not as JSON: the model read the
        // raw object as configuration and asked for facts listed in it.
        expect(prompt).not.toContain(JSON.stringify(turnDecision, null, 2))
        expect(prompt).toContain('## התור הזה, בקצרה')
        expect(prompt).toContain('מה שהוא כתב הרגע: "כמה זה עולה?"')
        expect(prompt).toContain('מה הוא מבקש: שאל כמה זה עולה.')
        expect(prompt).toContain('כבר ידוע ואסור לשאול שוב: סוג האירוע, תאריך האירוע.')
        expect(prompt).toContain('עד 1 הודעה, עד 180 תווים')
        // Last thing the model reads.
        expect(prompt.trim().endsWith('אין בהודעה מידע שכבר נאמר?')).toBe(true)
        expect(prompt).not.toContain('מתי יהיה לך נוח שנדבר?')
        expect(prompt).not.toContain('שיחת טלפון')
    })

    it('briefs the model only for a live sales turn', () => {
        const paused = { conversationKind: 'paused', intent: 'handoff_active', nextBestAction: 'silence', knownFacts: [] }
        expect(buildSystemPrompt({}, '2026-08-16', { turnDecision: paused })).not.toContain('## התור הזה, בקצרה')
        expect(buildSystemPrompt({}, '2026-08-16')).not.toContain('## התור הזה, בקצרה')
    })

    it('tells the model the payment line is appended for it', () => {
        const turnDecision = { conversationKind: 'sales', intent: 'payment_intent', nextBestAction: 'send_payment_link', knownFacts: ['eventType'], maxMessages: 2, maxChars: 420, maxQuestions: 1 }
        const prompt = buildSystemPrompt({ eventType: 'wedding' }, '2026-08-16', { turnDecision, incomingText: 'רוצה להזמין' })
        expect(prompt).toContain('המערכת מצרפת בעצמה את קישור התשלום')
        expect(prompt).toContain('בלי מספרים, בלי קישור, בלי שאלה')
    })

    it('names what is still unknown only when the move is to qualify', () => {
        const base = { conversationKind: 'sales', intent: 'general', knownFacts: [], qualificationTarget: 'eventTypeAndDate', maxMessages: 2, maxChars: 420, maxQuestions: 1 }
        const qualify = buildSystemPrompt({ isNew: true }, '2026-08-16', { turnDecision: { ...base, nextBestAction: 'answer_then_qualify', openingBundleRequired: true }, incomingText: 'היי' })
        expect(qualify).toContain('מה שעוד לא ידוע ומותר לשאול פעם אחת: לאיזה אירוע ומתי בערך.')
        expect(qualify).toContain('זו ההודעה הראשונה שלו. תן ערך לפני שאתה שואל.')
        const answer = buildSystemPrompt({}, '2026-08-16', { turnDecision: { ...base, intent: 'price', nextBestAction: 'answer' }, incomingText: 'כמה עולה' })
        expect(answer).not.toContain('מה שעוד לא ידוע ומותר לשאול')
    })

    it('starts free, keeps the shop deposit, names the sales page, and promises no manual work', () => {
        const prompt = buildSystemPrompt({}, '2026-11-22')
        expect(prompt).toContain('פותחים ספר בחינם, ומשלמים עליו רק כשהוא מוכן')
        expect(prompt).toContain('המקדמה (₪90 היום, והיתרה ₪600) היא רק למי שמזמין ישר בעמוד ההזמנה')
        expect(prompt).toContain('₪600')
        expect(prompt).toContain('החזר מלא עד אישור ההדפסה')
        expect(prompt).toContain(`עמוד המכירה: ${SALES_LINKS.page}`)
        // 8.12.2026: the link and the sign come with the free book, before any payment.
        expect(prompt).toContain('מיד כשפותחים את הספר יש קישור לאורחים')
        // The old manual-fulfilment promises are gone from everything the model reads.
        expect(prompt).not.toMatch(/48 שעות|ליווי בוואטסאפ|יוצרים קשר בוואטסאפ|להתחלת העיצוב|תוך רגע|app\.weddingtales\.co\.il\/lp/)
    })

    it('shows worked examples with live catalog prices', () => {
        const prompt = buildSystemPrompt({}, '2026-08-16')
        expect(prompt).toContain('## ככה זה נשמע כשזה טוב')
        expect(prompt).toContain('הלקוח: "מבררת עבור בר מצווה של אחיין"')
        expect(prompt).toContain('ספר מודפס בכריכה קשה, עד הבית, 690 שח: מתחילים בחינם, ומשלמים רק כשהוא מוכן ומאושר להדפסה.')
        expect(prompt).toContain(SALES_LINKS.page)
        expect(prompt).not.toContain('1,490')
        expect(prompt).not.toContain('1490')
    })

    it('carries the 8.12.2026 offer: open free, pay the all-in price for the printed book, no deposit for a free book', () => {
        const prompt = buildSystemPrompt({}, '2026-12-08')
        expect(prompt).toContain('## ההצעה והצעד הבא')
        expect(prompt).toContain('פותחים ספר ברכות בחינם ובלי כרטיס אשראי בקישור https://app.weddingtales.co.il/start')
        expect(prompt).toContain('₪690 הכול כלול')
        expect(prompt).toContain('מי שפתח ספר בחינם לא משלם מקדמה')
        // ₪190 alone is the express add-on; the deposit is 90 and the balance 600.
        expect(prompt).not.toMatch(/מקדמה[^.\n]*₪190|₪800/)
    })

    it('adds the bounded owner instruction as a separate editable layer', () => {
        const prompt = buildSystemPrompt({}, '2026-08-05', { businessInstructions: 'להציג מחיר מוקדם ולשאול שאלה אחת' })
        expect(prompt).toContain('הנחיות עסקיות פעילות')
        expect(prompt).toContain('להציג מחיר מוקדם ולשאול שאלה אחת')
    })
    const today = '2026-08-05'

    it('injects every price and checkout link', () => {
        const p = buildSystemPrompt({}, today)
        for (const pkg of PACKAGES) {
            expect(p).toContain(String(pkg.price.toLocaleString('he-IL')))
            expect(p).toContain(pkg.checkout)
        }
    })

    it('injects the facts list so answers are quoted, not invented', () => {
        const p = buildSystemPrompt({}, today)
        expect(p).toContain(FACTS[0])
    })

    it('never executes a retired call-offer directive for an existing historical lead', () => {
        const prompt = buildSystemPrompt({ isNew: false, userTurns: 1, variant: 'call_offer' }, today)

        expect(prompt).not.toContain('מתי יהיה לך נוח שנדבר?')
        expect(prompt).not.toContain('את השיחה עושה בן אדם')
        expect(prompt).not.toContain('איך לפתוח את השיחה הזאת')
    })

    it('tells the agent what it already knows, so it stops re-asking', () => {
        const p = buildSystemPrompt(
            { name: 'דני', eventType: 'bar_mitzvah', eventDate: '2026-11-05', notes: 'מתלבט מול אשתו' },
            today
        )
        expect(p).toContain('דני')
        expect(p).toContain('2026-11-05')
        expect(p).toContain('מתלבט מול אשתו')
    })

    it('says explicitly that there is nothing known for a brand-new lead', () => {
        expect(buildSystemPrompt({}, today)).toContain('שום דבר')
    })

    it('dates the single allowed concession instead of leaving a placeholder', () => {
        const p = buildSystemPrompt({}, today)
        expect(p).not.toContain('{DATE}')
        // Hebrew, not ISO — the model got the month wrong when left to
        // phrase '2026-08-08' itself. See the regression block below.
        expect(p).toContain('8 באוגוסט 2026') // today + 3
    })

    it('the follow-up prompt keeps the catalog but changes the task', () => {
        const f = buildFollowUpPrompt({ followUpCount: 2 }, today)
        expect(f).toContain(findPackage('printed').checkout) // still grounded
        expect(f).toContain('פולו-אפ מספר 3')
    })

    it('never claims a demo was seen when the conversation has no demo evidence', () => {
        const f = buildFollowUpPrompt({ stage: 'demo_sent', followUpCount: 0, turns: [] }, today)
        expect(f).toContain('אין ראיה שנשלח דמו בפועל')
        expect(f).toContain('אסור לכתוב כאילו הלקוח ראה דמו')
    })

    it('asks a ready-to-pay lead for the blocker instead of repeating the checkout link', () => {
        const f = buildFollowUpPrompt({ stage: 'ready_to_pay', followUpCount: 0 }, today)
        expect(f).toContain('שאל מה עצר את התשלום')
        expect(f).toContain('אל תשלח שוב קישור תשלום')
    })

    it('binds a proof-and-site plan without allowing the model to invent a discount', () => {
        const f = buildFollowUpPrompt({ stage: 'engaged', followUpCount: 0 }, today, {
            strategy: {
                id: 'proof_site',
                objective: 'להמחיש במהירות איך הספר נראה',
                cta: 'website',
                landingUrl: 'https://weddingtales.co.il',
                mediaPreference: 'video',
                coupon: null,
            },
        })
        expect(f).toContain('אסטרטגיית הפולו-אפ שנקבעה')
        expect(f).toContain('להמחיש במהירות איך הספר נראה')
        expect(f).toContain('https://weddingtales.co.il')
        expect(f).toContain('אסור להציע קופון או הנחה')
        expect(f).toContain('סרטון אחד שכבר קיים בספריית המדיה')
    })

    it('binds the exact verified coupon and forbids changing its terms', () => {
        const f = buildFollowUpPrompt({ stage: 'offer_sent', followUpCount: 2 }, today, {
            strategy: {
                id: 'qualified_offer',
                objective: 'להשלים רכישה',
                cta: 'coupon',
                landingUrl: 'https://weddingtales.co.il',
                mediaPreference: 'none',
                coupon: { code: 'BACK48', expiresAt: '2026-08-07T12:00:00.000Z' },
            },
        })
        expect(f).toContain('BACK48')
        expect(f).toContain('2026-08-07T12:00:00.000Z')
        expect(f).toContain('אסור לשנות את הקוד, התוקף או ההטבה')
    })
})

describe('addDaysISO', () => {
    it('adds days across a month boundary', () => {
        expect(addDaysISO('2026-08-30', 3)).toBe('2026-09-02')
    })
    it('survives garbage rather than producing Invalid Date', () => {
        expect(addDaysISO('not-a-date', 3)).toBe('not-a-date')
    })
})

describe('normalizePhone — one lead per human', () => {
    it('folds every Israeli spelling onto the same id', () => {
        const forms = ['0501234567', '+972501234567', '972501234567', '050-123-4567', '00972501234567', '501234567']
        const ids = new Set(forms.map(normalizePhone))
        // A mismatch here would create a SECOND lead mid-conversation and
        // the agent would greet a customer it has been talking to for days.
        expect(ids.size).toBe(1)
        expect([...ids][0]).toBe('972501234567')
    })
    it('returns empty for junk', () => {
        expect(normalizePhone('')).toBe('')
        expect(normalizePhone(null)).toBe('')
    })
})

describe('parseAgentJson — nothing malformed reaches a customer', () => {
    const good = JSON.stringify({
        messages: ['היי! על איזה אירוע מדובר?'],
        stage: 'engaged',
        event_type: 'bar_mitzvah',
        event_date: '2026-11-05',
        celebrant_name: 'נועם',
        customer_name: 'דני',
        package_interest: 'printed',
        callback_promised: null,
        follow_up_at: '2026-08-06',
        handoff: false,
        handoff_reason: null,
        objection_raised: false,
        notes: 'האירוע בנובמבר',
    })

    it('parses a clean answer', () => {
        const p = parseAgentJson(good)
        expect(p.malformed).toBe(false)
        expect(p.messages).toHaveLength(1)
        expect(p.stage).toBe('engaged')
        expect(p.eventType).toBe('bar_mitzvah')
        expect(p.packageInterest).toBe('printed')
    })

    it('digs the JSON out of a chatty or fenced answer', () => {
        expect(parseAgentJson('בטח, הנה:\n```json\n' + good + '\n```').stage).toBe('engaged')
    })

    it('repairs a trailing comma', () => {
        const p = parseAgentJson('{"messages":["שלום"],"stage":"engaged",}')
        expect(p.malformed).toBe(false)
        expect(p.messages).toEqual(['שלום'])
    })

    it('accepts the older single-`reply` shape a prompt edit might reintroduce', () => {
        expect(parseAgentJson('{"reply":"שלום","stage":"engaged"}').messages).toEqual(['שלום'])
    })

    it('falls back to a HANDOFF on unparseable output — never to silence', () => {
        for (const bad of ['', 'סתם טקסט בלי JSON', null, undefined, '{{{']) {
            const p = parseAgentJson(bad)
            expect(p.handoff).toBe(true)
            expect(p.stage).toBe('handoff')
            expect(p.malformed).toBe(true)
        }
    })

    it('hands off when the model returns no text and no handoff flag', () => {
        // Otherwise the customer gets nothing at all and nobody notices.
        const p = parseAgentJson('{"messages":[],"stage":"engaged","handoff":false}')
        expect(p.handoff).toBe(true)
    })

    it('rejects invented enum values instead of storing them', () => {
        const p = parseAgentJson('{"messages":["x"],"stage":"almost_closed","event_type":"funeral","package_interest":"gold"}')
        expect(p.stage).toBe('engaged') // safe default, not the invention
        expect(p.eventType).toBeNull()
        expect(p.packageInterest).toBeNull()
    })

    it('rejects a non-ISO date rather than writing it to the CRM', () => {
        const p = parseAgentJson('{"messages":["x"],"stage":"engaged","event_date":"בנובמבר","follow_up_at":"מחר"}')
        expect(p.eventDate).toBeNull()
        expect(p.followUpAt).toBeNull()
    })

    it('caps a runaway answer at three messages', () => {
        const many = JSON.stringify({ messages: ['a', 'b', 'c', 'd', 'e'], stage: 'engaged' })
        expect(parseAgentJson(many).messages).toHaveLength(3)
    })

    it('drops empty strings the model padded the array with', () => {
        expect(parseAgentJson('{"messages":["שלום","","   "],"stage":"engaged"}').messages).toEqual(['שלום'])
    })
})

describe('resolveFollowUp — no lead falls out of the funnel', () => {
    const today = '2026-08-05'
    const base = { handoff: false, stage: 'engaged', callbackPromised: null, followUpAt: null }
    const run = (p, followUpCount = 0) =>
        resolveFollowUp({ parsed: { ...base, ...p }, todayISO: today, followUpCount, addDays: addDaysISO })

    it('always schedules something for a live conversation', () => {
        // The model forgetting follow_up_at must not mean "never chase".
        expect(run({})).toBe(today)
    })

    it('chases the day AFTER a promised callback', () => {
        expect(run({ callbackPromised: '2026-08-10' })).toBe('2026-08-11')
    })

    it('lets a promised callback beat the model’s own suggestion', () => {
        expect(run({ callbackPromised: '2026-08-10', followUpAt: '2026-08-06' })).toBe('2026-08-11')
    })

    it('gives a sent offer two days of air', () => {
        expect(run({ stage: 'offer_sent' })).toBe('2026-08-07')
        expect(run({ stage: 'objection' })).toBe('2026-08-07')
    })

    it('never schedules in the past', () => {
        expect(run({ followUpAt: '2026-01-01' })).toBe(today)
    })

    it('does not let a model suggestion push the first ordinary follow-up outside the open window', () => {
        expect(run({ followUpAt: '2026-08-06' })).toBe(today)
    })

    it('does not let a model suggestion undercut stage floors', () => {
        expect(run({ stage: 'offer_sent', followUpAt: '2026-08-06' })).toBe('2026-08-07')
        expect(run({ stage: 'objection', followUpAt: '2026-08-06' })).toBe('2026-08-07')
        expect(run({ stage: 'commit_later', followUpAt: '2026-08-06' })).toBe('2026-08-09')
    })

    it('stops on handoff, on a closed deal, and on a lost one', () => {
        expect(run({ handoff: true })).toBeNull()
        expect(run({ stage: 'closed_won' })).toBeNull()
        expect(run({ stage: 'closed_lost' })).toBeNull()
    })

    it('stops after the third follow-up instead of nagging forever', () => {
        // Still scheduled, but a week out rather than tomorrow: the
        // ladder widens with each attempt (see followupPolicy.js), and
        // somebody who has ignored two messages is not won by a third
        // one the next morning.
        expect(run({}, 2)).toBe('2026-08-12')
        expect(run({}, 3)).toBeNull()
    })

    it('widens the gap with every attempt', () => {
        const gaps = [0, 1, 2].map(n => run({}, n))
        expect(gaps).toEqual(['2026-08-05', '2026-08-08', '2026-08-12'])
    })

    it('chases harder when the event is close and backs off when it is far', () => {
        const soon = run({ eventDate: '2026-08-14' })
        const far = run({ eventDate: '2027-06-01' })
        expect(soon).toBe(today)
        expect(far).toBe(today)
    })

    it('stops entirely once the event has already happened', () => {
        // A cheerful nudge about a guest book for last week's wedding.
        expect(run({ eventDate: '2026-08-01' })).toBeNull()
    })
})

describe('conversation history sent to the model', () => {
    it('keeps only the last MAX_TURNS', () => {
        const turns = Array.from({ length: MAX_TURNS + 10 }, (_, i) => ({ role: 'user', text: `m${i}` }))
        const t = trimTurns(turns)
        expect(t).toHaveLength(MAX_TURNS)
        expect(t[t.length - 1].text).toBe(`m${MAX_TURNS + 9}`)
    })

    it('merges consecutive same-role turns — the API rejects them otherwise', () => {
        const msgs = toApiMessages(
            [
                { role: 'user', text: 'היי' },
                { role: 'user', text: 'יש לי בר מצווה' },
                { role: 'assistant', text: 'מעולה, מתי?' },
            ],
            'ב-5.11'
        )
        expect(msgs.map(m => m.role)).toEqual(['user', 'assistant', 'user'])
        expect(msgs[0].content).toBe('היי\nיש לי בר מצווה')
    })

    it('always starts with a user turn', () => {
        const msgs = toApiMessages([{ role: 'assistant', text: 'שלום' }], 'היי')
        expect(msgs[0].role).toBe('user')
    })

    it('skips blank turns rather than sending empty content', () => {
        const msgs = toApiMessages([{ role: 'user', text: '  ' }], 'היי')
        expect(msgs).toEqual([{ role: 'user', content: 'היי' }])
    })
})

describe('human handoff pause', () => {
    it('is not paused for a normal lead', () => {
        expect(isPausedForHuman({ stage: 'engaged' })).toBe(false)
    })

    it('silences the bot right after a handoff', () => {
        const now = Date.now()
        expect(isPausedForHuman({ human: true, humanSince: now }, now + 1000)).toBe(true)
    })

    it('lets the bot resume once the pause expires', () => {
        // A lead nobody remembers to un-pause is lost more quietly than
        // one never contacted, so the mute has to time out.
        const now = Date.now()
        const later = now + (HUMAN_PAUSE_HOURS + 1) * 3600 * 1000
        expect(isPausedForHuman({ human: true, humanSince: now }, later)).toBe(false)
    })

    it('stays quiet when the pause has no timestamp at all', () => {
        expect(isPausedForHuman({ human: true })).toBe(true)
    })
})

// ── Regressions caught in live testing, 2026-08-05 ──────────────────
describe('the concession deadline the model must not compute itself', () => {
    it('renders the ISO date in Hebrew before it reaches the prompt', () => {
        // Handed "2026-08-09", the model wrote "9 בספטמבר" — a month late —
        // twice in production. A bonus deadline a month off destroys the
        // urgency it exists to create.
        expect(formatHebrewDate('2026-08-09')).toBe('9 באוגוסט 2026')
        expect(formatHebrewDate('2026-01-01')).toBe('1 בינואר 2026')
        expect(formatHebrewDate('2026-12-31')).toBe('31 בדצמבר 2026')
    })

    it('passes junk through instead of inventing a date', () => {
        expect(formatHebrewDate('not-a-date')).toBe('not-a-date')
        expect(formatHebrewDate('2026-13-01')).toBe('2026-13-01') // no 13th month
        expect(formatHebrewDate(null)).toBe('')
    })

    it('puts the Hebrew deadline in the prompt, never the raw ISO one', () => {
        const p = buildSystemPrompt({}, '2026-08-05')
        expect(p).toContain('8 באוגוסט 2026') // today + 3
        expect(p).not.toContain('{DATE}')
    })

    it('tells the agent not to emit markdown WhatsApp cannot render', () => {
        // A reply came back with **bold**, which WhatsApp shows as literal
        // asterisks — it uses single ones.
        expect(buildSystemPrompt({}, '2026-08-05')).toContain('Markdown')
    })
})

// ── Sounding human ──────────────────────────────────────────────────
// The prompt asks for all of this. These tests pin the half that does
// not depend on the model complying, because across a few hundred
// messages it eventually will not.

describe('sanitizeReply — the tells that give a bot away', () => {
    it('turns a spaced em dash into the comma it was standing in for', () => {
        expect(sanitizeReply('הספר מגיע תוך שבועיים — כולל משלוח')).toBe('הספר מגיע תוך שבועיים, כולל משלוח')
        // 19.9: "מעולה, בר מצווה זה מושלם!" reached a customer. The prompt forbids
        // the opener; the sanitizer now removes it when the model writes it anyway.
        expect(sanitizeReply('מעולה, בר מצווה זה מושלם לספר ברכות! יש זמן עד 2.11.')).toBe('בר מצווה זה מושלם לספר ברכות! יש זמן עד 2.11.')
        expect(sanitizeReply('בהחלט! אפשר גם באנגלית.')).toBe('אפשר גם באנגלית.')
        expect(sanitizeReply('שאלה מצוינת. האורחים סורקים QR.')).toBe('האורחים סורקים QR.')
        expect(sanitizeReply('מעולה שכתבת, יש זמן')).toBe('מעולה שכתבת, יש זמן')
        expect(sanitizeReply('נשמע נהדר!!')).toBe('נשמע נהדר!')
        expect(sanitizeReply('נשמח לעזור – בכל שאלה')).toBe('נשמח לעזור, בכל שאלה')
    })

    it('leaves real hyphens and phone numbers alone', () => {
        expect(sanitizeReply('תתקשר ל-052-661-8184')).toBe('תתקשר ל-052-661-8184')
        expect(sanitizeReply('בר-מצווה')).toBe('בר-מצווה')
    })

    it('never leaves an em dash behind, in any position', () => {
        for (const s of ['א—ב', '—פתיחה', 'סוף—', 'א — ב — ג']) {
            expect(sanitizeReply(s)).not.toMatch(/[—–]/)
        }
    })

    it('does not stack punctuation when it rewrites a dash', () => {
        expect(sanitizeReply('שלום, — מה שלומך?')).toBe('שלום, מה שלומך?')
        expect(sanitizeReply('בסדר. — נתקדם')).toBe('בסדר. נתקדם')
    })

    it('keeps one emoji and drops the confetti', () => {
        expect(sanitizeReply('מזל טוב 🎉🎊✨🥳')).toBe('מזל טוב 🎉')
        expect(sanitizeReply('בשמחה 😊 נשמח לעזור 🙏')).toBe('בשמחה 😊 נשמח לעזור')
    })

    it('strips an emoji that opens the message', () => {
        // Leading ornament reads as a marketing blast, not a person.
        expect(sanitizeReply('🎉 מזל טוב!')).toBe('מזל טוב!')
    })

    it('removes markdown WhatsApp would show as literal characters', () => {
        expect(sanitizeReply('המחיר הוא **950 שח**')).toBe('המחיר הוא 950 שח')
        expect(sanitizeReply('## כותרת\nטקסט')).toBe('כותרת\nטקסט')
    })

    it('flattens bullet and numbered lists into plain lines', () => {
        expect(sanitizeReply('- ספר מודפס\n- משלוח חינם')).toBe('ספר מודפס\nמשלוח חינם')
        expect(sanitizeReply('1. ראשון\n2. שני')).toBe('ראשון\nשני')
    })

    it('is safe on empty and non-string input', () => {
        expect(sanitizeReply('')).toBe('')
        expect(sanitizeReply(null)).toBe('')
        expect(sanitizeReply(undefined)).toBe('')
    })

    it('runs on every message the model returns', () => {
        const out = parseAgentJson(JSON.stringify({
            messages: ['הכל מוכן — נתחיל?', '🎉🎉 מעולה'],
            stage: 'engaged',
        }))
        expect(out.messages[0]).toBe('הכל מוכן, נתחיל?')
        expect(out.messages[1]).toBe('מעולה')
    })
})

describe('images — a whitelist, not a capability', () => {
    it('resolves every advertised key to a live-looking jpg on our own origin', () => {
        expect(MEDIA_KEYS.length).toBeGreaterThan(0)
        for (const key of MEDIA_KEYS) {
            const m = findMedia(key)
            expect(m.url).toMatch(/^https:\/\/app\.weddingtales\.co\.il\//)
            expect(m.url).toMatch(/\.jpg$/)
            expect(m.when).toBeTruthy()
        }
    })

    it('accepts a key from the list', () => {
        const out = parseAgentJson(JSON.stringify({
            messages: ['ככה זה נראה'], stage: 'engaged', image: 'pages_bar_mitzvah',
        }))
        expect(out.image).toBe('pages_bar_mitzvah')
    })

    it('refuses a key the model made up', () => {
        const out = parseAgentJson(JSON.stringify({
            messages: ['הנה'], stage: 'engaged', image: 'book_brit',
        }))
        expect(out.image).toBeNull()
    })

    it('refuses a raw URL even when it points at us', () => {
        // The whole point of the key indirection: a model that can name a
        // URL will eventually name one that 404s in front of a customer.
        const out = parseAgentJson(JSON.stringify({
            messages: ['הנה'], stage: 'engaged',
            image: 'https://app.weddingtales.co.il/imgs/portfolio/wedding/cover.jpg',
        }))
        expect(out.image).toBeNull()
    })

    it('accepts an uploaded key when the caller passes the merged library', () => {
        // The bug this pins down: the model was TOLD about uploaded
        // media, picked one, and the parser nulled it against the static
        // six. The picture vanished with nothing in any log.
        const out = parseAgentJson(JSON.stringify({
            messages: ['ככה זה נראה'], stage: 'engaged', image: 'flip_video',
        }), { mediaKeys: ['flip_video', 'book_wedding'] })
        expect(out.image).toBe('flip_video')
    })

    it('still rejects a key missing from the merged library', () => {
        const out = parseAgentJson(JSON.stringify({
            messages: ['הנה'], stage: 'engaged', image: 'made_up',
        }), { mediaKeys: ['flip_video'] })
        expect(out.image).toBeNull()
    })

    it('drops an image that would arrive with no words', () => {
        const out = parseAgentJson(JSON.stringify({
            messages: [], stage: 'handoff', handoff: true, image: 'book_wedding',
        }))
        expect(out.image).toBeNull()
    })

    it('offers the agent the media keys and forbids inventing a URL', () => {
        const p = buildSystemPrompt({}, '2026-08-05')
        for (const key of MEDIA_KEYS) expect(p).toContain(key)
        expect(p).toContain('אל תמציא כתובת')
    })

    it('falls back to the built-in six when the library could not be read', () => {
        // A Firestore hiccup must cost the bot the uploaded extras, not
        // the images it has always had.
        const p = buildSystemPrompt({}, '2026-08-05', { media: null })
        for (const key of MEDIA_KEYS) expect(p).toContain(key)
    })

    it('takes an uploaded library and marks video as video', () => {
        const p = buildSystemPrompt({}, '2026-08-05', {
            media: { flip: { kind: 'video', when: 'כששואלים איך זה נראה', url: 'u', caption: 'c' } },
        })
        expect(p).toContain('flip (סרטון)')
        expect(p).toContain('כששואלים איך זה נראה')
    })

    it('answers a price question before it qualifies anybody', () => {
        // The failure Lord reported: asked how much, answered with a
        // question about the event.
        const p = buildSystemPrompt({}, '2026-08-05')
        expect(p).toMatch(/שאלה ישירה נענית קודם, תמיד/)
        expect(p).toMatch(/תגיד לו כמה זה עולה/)
    })

    it('never says the owner is called לורד', () => {
        // It went out to real customers. It is a handle, not a name a
        // business uses about itself.
        expect(buildSystemPrompt({}, '2026-08-05')).not.toContain('לורד')
    })
})

describe('returning leads — continuing, not restarting', () => {
    it('tells the agent when it has spoken to this person before', () => {
        const p = buildSystemPrompt({ isNew: false, name: 'דנה', stage: 'offer_sent' }, '2026-08-05')
        expect(p).toContain('זה לא לקוח חדש')
        expect(p).toContain('דנה')
        expect(p).toContain('offer_sent')
    })

    it('says plainly when it is a first contact', () => {
        expect(buildSystemPrompt({ isNew: true }, '2026-08-05')).toContain('ההודעה הראשונה')
    })

    it('surfaces how long the lead has been silent', () => {
        expect(buildSystemPrompt({ isNew: false, daysSinceLastMessage: 9 }, '2026-08-05')).toContain('עברו 9 ימים')
    })

    it('lists photos already sent so it does not repeat one', () => {
        const p = buildSystemPrompt({ isNew: false, imagesSent: ['book_wedding'] }, '2026-08-05')
        expect(p).toContain('book_wedding')
        expect(p).toContain('אל תשלח את אותה תמונה שוב')
    })

    it('bans the em dash in the prompt as well as in code', () => {
        // Belt and braces: the sanitizer is the guarantee, the prompt is
        // what keeps the model from fighting it every single message.
        expect(buildSystemPrompt({}, '2026-08-05')).toContain('מקף ארוך')
        expect(buildFollowUpPrompt({}, '2026-08-05')).toContain('מקף ארוך')
    })
})

// ── Getting out of the way ──────────────────────────────────────────
// A sales bot that talks over its owner, or pitches packages to someone
// who already paid, does more damage than a bot that says nothing. These
// pin the two signals that make it stand down.

describe('isOwnMediaEcho — our own picture coming back vs a customer attachment', () => {
    const now = Date.parse('2026-09-27T12:57:30.000Z')
    const justSent = { lastOutboundMediaAt: now - 20_000, turns: [{ role: 'user', text: 'בר מצווה 5.11' }, { role: 'assistant', text: 'ככה זה נראה:' }] }

    it('treats a document, image or video seconds after our own media as an echo', () => {
        for (const kind of ['document', 'image', 'video']) expect(isOwnMediaEcho(justSent, kind, now)).toBe(true)
    })

    it('never swallows text, and never media when we sent none recently', () => {
        expect(isOwnMediaEcho(justSent, 'text', now)).toBe(false)
        expect(isOwnMediaEcho({ turns: justSent.turns }, 'document', now)).toBe(false)
        expect(isOwnMediaEcho({ ...justSent, lastOutboundMediaAt: now - OWN_MEDIA_ECHO_WINDOW_MS - 1 }, 'image', now)).toBe(false)
    })

    it('is a person when the kind differs from what we sent (a voice note after our picture)', () => {
        const afterImage = { ...justSent, lastOutboundMediaKind: 'image' }
        expect(isOwnMediaEcho(afterImage, 'audio', now)).toBe(false)
        expect(isOwnMediaEcho(afterImage, 'image', now)).toBe(true)
        expect(isOwnMediaEcho(afterImage, 'document', now)).toBe(true)
        expect(isOwnMediaEcho({ ...justSent, lastOutboundMediaKind: 'video' }, 'image', now)).toBe(false)
    })

    it('is a customer attachment once the customer has written after our media', () => {
        const answered = { ...justSent, turns: [...justSent.turns, { role: 'user', text: 'הנה ההזמנה' }] }
        expect(isOwnMediaEcho(answered, 'image', now)).toBe(false)
    })

    it('reads a Firestore timestamp as well as a number', () => {
        expect(isOwnMediaEcho({ ...justSent, lastOutboundMediaAt: { toMillis: () => now - 5_000 } }, 'document', now)).toBe(true)
    })
})

describe('isOwnEcho — our voice vs a human typing', () => {
    const withTurns = turns => ({ turns })

    it('recognises the message the bot itself just sent', () => {
        const lead = withTurns([
            { role: 'user', text: 'כמה זה עולה?' },
            { role: 'assistant', text: 'הספר המודפס עולה 950 שח, כולל משלוח.' },
        ])
        expect(isOwnEcho(lead, 'הספר המודפס עולה 950 שח, כולל משלוח.')).toBe(true)
    })

    it('ignores whitespace differences the transport introduces', () => {
        const lead = withTurns([{ role: 'assistant', text: 'שורה ראשונה\nשורה שנייה' }])
        expect(isOwnEcho(lead, 'שורה ראשונה שורה שנייה')).toBe(true)
        expect(isOwnEcho(lead, '  שורה ראשונה\n\nשורה שנייה  ')).toBe(true)
    })

    it('matches the joined form of a multi-bubble reply', () => {
        // The reply goes out as one WhatsApp message but is stored as one
        // turn per bubble, so the echo is the join of the last few turns.
        const lead = withTurns([
            { role: 'user', text: 'מעניין' },
            { role: 'assistant', text: 'הנה הדמו:' },
            { role: 'assistant', text: 'https://app.weddingtales.co.il/demo' },
        ])
        expect(isOwnEcho(lead, 'הנה הדמו: https://app.weddingtales.co.il/demo')).toBe(true)
    })

    it('does NOT match something a human typed', () => {
        const lead = withTurns([{ role: 'assistant', text: 'הספר המודפס עולה 950 שח.' }])
        expect(isOwnEcho(lead, 'היי, מדבר לורד, אני אענה לך אישית')).toBe(false)
    })

    it('does not match an older bot message once the customer replied since', () => {
        // Only the TRAILING run of assistant turns counts. If the customer
        // has spoken since, a repeat of that text is a human quoting it.
        const lead = withTurns([
            { role: 'assistant', text: 'המחיר הוא 950 שח' },
            { role: 'user', text: 'יקר לי' },
        ])
        expect(isOwnEcho(lead, 'המחיר הוא 950 שח')).toBe(false)
    })

    it('is false for an empty lead or empty text', () => {
        expect(isOwnEcho({}, 'משהו')).toBe(false)
        expect(isOwnEcho(withTurns([{ role: 'assistant', text: 'שלום' }]), '')).toBe(false)
        expect(isOwnEcho(null, 'שלום')).toBe(false)
    })
})

describe('parseOwnerCommand', () => {
    it('reads a mute command with any phone formatting', () => {
        for (const s of ['שקט 0501234567', 'שקט 050-123-4567', 'שקט +972 50 1234567', 'שקט  050-1234567']) {
            const c = parseOwnerCommand(s)
            expect(c.action, s).toBe('pause')
            expect(normalizePhone(c.phone), s).toBe('972501234567')
        }
    })

    it('reads resume and status', () => {
        expect(parseOwnerCommand('בוט 0501234567').action).toBe('resume')
        expect(parseOwnerCommand('סטטוס 0501234567').action).toBe('status')
        expect(parseOwnerCommand('status 0501234567').action).toBe('status')
    })

    it('returns the verb with a null phone when the number is missing', () => {
        expect(parseOwnerCommand('שקט')).toEqual({ action: 'pause', phone: null })
    })

    it('returns null for anything that is not a command', () => {
        // This runs only on messages from the owner's own number, but it
        // still must not turn ordinary sentences into actions.
        expect(parseOwnerCommand('מה קורה')).toBeNull()
        expect(parseOwnerCommand('אני רוצה לשאול על המחיר')).toBeNull()
        expect(parseOwnerCommand('')).toBeNull()
        expect(parseOwnerCommand(null)).toBeNull()
    })

    it('only treats the FIRST word as the verb', () => {
        // "תשלח לו שקט" is a sentence, not an instruction to the bot.
        expect(parseOwnerCommand('תשלח לו שקט 0501234567')).toBeNull()
    })
})


describe('one product, no digital-only book (23.11)', () => {
    it('never tells the model about a digital-only book or an upgrade door', () => {
        const p = buildSystemPrompt({}, '2026-11-23')
        expect(p).not.toMatch(/690/)
        expect(p).not.toContain('שדרוג מדיגיטלי')
        expect(p).not.toMatch(/דיגיטלי בלבד ב-/)
        expect(p).toContain('אין היום ספר דיגיטלי בלבד')
        expect(FACTS.join(' ')).not.toMatch(/שדרג|דיגיטלי[^.\n]{0,15}690/)
    })
})

describe('customer timing overrides the generic ladder', () => {
    it('never replaces a customer pause with a model-suggested next day', () => {
        expect(resolveFollowUp({ parsed: { stage: 'commit_later', customerDeferred: true, customerCallbackAt: null, followUpAt: '2026-10-05' }, todayISO: '2026-10-04' })).toBeNull()
    })
    it('uses the exact chosen callback day, once', () => {
        const parsed = { stage: 'commit_later', customerDeferred: true, customerCallbackAt: '2027-01-11' }
        expect(resolveFollowUp({ parsed, todayISO: '2026-10-04' })).toBe('2027-01-11')
        expect(resolveFollowUp({ parsed: { ...parsed, customerCallbackAt: null }, todayISO: '2027-01-11' })).toBeNull()
        expect(resolveFollowUp({ parsed: { ...parsed, stage: 'closed_lost' }, todayISO: '2026-10-04' })).toBeNull()
    })
})

describe('what the model knows about a sign sample', () => {
    it.each([
        ['offered', 'אל תציע שוב'],
        ['offered', 'לשלוח כאן בצ'],
        ['received', 'אל תבטיח מתי'],
        ['sent', 'כבר נשלחה'],
    ])('says it when the sample is %s', (status, words) => {
        expect(buildSystemPrompt({ designSample: { status } }, '2026-12-01')).toContain(words)
    })

    it('hides the one link of a book that got into the notes', () => {
        const lead = { notes: `ביקש שוב את https://app.weddingtales.co.il/manage/${'T'.repeat(43)}`, turns: [] }
        for (const prompt of [buildSystemPrompt(lead, '2026-12-01'), buildFollowUpPrompt(lead, '2026-12-01')]) {
            expect(prompt).toContain('ביקש שוב את [קישור לניהול הספר]')
            expect(prompt).not.toContain('TTT')
        }
    })

    it('says nothing without an offer', () => {
        expect(buildSystemPrompt({}, '2026-12-01')).not.toContain('דוגמת שלט')
    })
})
