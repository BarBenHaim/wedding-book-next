// src/lib/salesAgent/agent.js
//
// The model call and — more importantly — everything that makes its
// output safe to send to a paying customer.
//
// An LLM in a sales seat fails in three ways, and each has a guard here:
//   1. It returns prose around the JSON, or a trailing comma.  → parseAgentJson
//      extracts the object and never throws; a malformed answer degrades
//      to a handoff instead of a crash.
//   2. It invents a field value ("stage": "almost_closed").  → every
//      enum is whitelisted and anything unknown falls back to a safe value.
//   3. It writes a wall of text, or eight messages in a row.  → messages
//      are clamped to 3 and trimmed.
//
// The rule behind all of it: when the agent is unsure, the system must
// fail toward a human, never toward a confident wrong answer.

import Anthropic from '@anthropic-ai/sdk'
import { STAGES, MEDIA_KEYS } from './catalog'
import { nextFollowUpDate } from './followupPolicy'
import { PROVIDER_PATH_DEADLINE_MS } from './circuitBreaker'
import { hideManageLinks } from '../manageLinks'

// The current generation: thinking always on, depth set by effort.
const CURRENT_CLAUDE_MODELS = new Set(['claude-opus-5-5', 'claude-sonnet-5-5'])
export const isCurrentClaudeModel = model => CURRENT_CLAUDE_MODELS.has(model)
export const CLAUDE_AGENT_MODEL = 'claude-opus-5-5'
// Thinking is counted inside max_tokens, so these models need more room.
const CURRENT_MIN_TOKENS = 4096

const OPENAI_API_URL = 'https://api.openai.com/v1/chat/completions'
export const DEFAULT_OPENAI_MODEL = process.env.OPENAI_SALES_MODEL || 'gpt-4.1-mini'
const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models'
export const DEFAULT_GEMINI_MODEL = process.env.GEMINI_SALES_MODEL || 'gemini-3.6-flash'

// Sonnet, not Haiku. The original reasoning was that the conversation is
// short and cost per lead matters more than eloquence, and on volume
// that was right. It stopped being right once the agent acquired a
// funnel to read, a journey brief to follow, an experiment arm to
// honour and a decision about when to hand over: those are judgement,
// and judgement is the thing tiers actually differ on. At a few
// conversations a day the difference is cents, and the spend panel now
// shows exactly how many.
//
// Override with ANTHROPIC_MODEL. Ids are pinned snapshots and do not
// auto-update, so a newer Sonnet has to be set deliberately.
export const DEFAULT_MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5'

// If the configured id is not one the API recognises, fall back to this
// and keep going. A mistyped or retired model id would otherwise turn
// every single conversation into a handoff, and it is the kind of
// failure that looks like the bot is broken rather than misconfigured -
// which is exactly the trap someone hits when they try a newer model.
export const FALLBACK_MODEL = 'claude-haiku-4-5'

const EVENT_TYPES = ['bar_mitzvah', 'bat_mitzvah', 'wedding', 'birthday', 'brit', 'other']
const PACKAGE_IDS = ['printed']

const MAX_MESSAGES = 3
const MAX_MESSAGE_CHARS = 900

// ── Phone normalisation ─────────────────────────────────────────────
// The doc id for a lead. WhatsApp hands us wa_id (972501234567), humans
// type 050-123-4567, and a mismatch would silently create a SECOND lead
// mid-conversation — the agent would forget everything and start over.
export function normalizePhone(raw) {
    let s = String(raw || '').replace(/[^\d+]/g, '')
    if (!s) return ''
    if (s.startsWith('+')) s = s.slice(1)
    if (s.startsWith('00')) s = s.slice(2)
    if (s.startsWith('0')) s = `972${s.slice(1)}`
    // A bare Israeli mobile without the leading zero (501234567).
    if (s.length === 9 && s.startsWith('5')) s = `972${s}`
    return s
}

function isISODate(v) {
    return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
}

function cleanStr(v, max = 300) {
    if (typeof v !== 'string') return null
    const t = v.trim()
    if (!t || t === 'null' || t === 'undefined') return null
    return t.slice(0, max)
}

// ── Making it not read like a bot ───────────────────────────────────
//
// The prompt already asks for all of this. This function exists because
// asking is not the same as guaranteeing: across a few hundred messages
// a model WILL drift back to an em dash and a decorative emoji, and the
// one message where it does is the one the customer screenshots.
//
// Everything here is deterministic and content-preserving. It changes
// punctuation and ornament, never words.
//
// The em dash deserves its own note. No Hebrew keyboard produces one —
// not a single customer of this business has ever typed one — so it is
// the loudest possible tell that nobody was actually there. In Hebrew it
// is almost always doing a comma's job, so that is what it becomes.
const EMOJI = /\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic})*/gu
const LEADING_ORNAMENT = /^[\s\p{Extended_Pictographic}️‍]+/u
// "מעולה!", "בהחלט,", "שאלה מצוינת.", "וואו" at the very start of a message.
const CLICHE_OPENER = /^(?:מעולה|בהחלט|נהדר|וואו|אחלה|שאלה מצוינת|שאלה טובה|כמובן|ברור|כיף לשמוע|מצוין|יופי|בטח)\s*[!,.]\s*(?=\S)/u

export function sanitizeReply(raw, { maxEmoji = 1 } = {}) {
    let s = String(raw || '')

    // Markdown first: WhatsApp renders none of it, so the customer would
    // literally see the asterisks and hashes.
    s = s.replace(/\*\*(.+?)\*\*/gs, '$1')
    s = s.replace(/__(.+?)__/gs, '$1')
    s = s.replace(/^#{1,6}[ \t]+/gm, '')
    // Bullets and numbered lists read as a brochure, not a person.
    s = s.replace(/^[ \t]*[-*•‣][ \t]+/gm, '')
    s = s.replace(/^[ \t]*\d+[.)][ \t]+/gm, '')

    // Dashes. Order matters: the spaced form is a clause break (comma),
    // the bare form is a joiner (plain hyphen).
    s = s.replace(/[ \t]*[—–][ \t]+/g, ', ')
    s = s.replace(/[—–]/g, '-')
    // The rewrite above can butt a new comma against existing punctuation.
    s = s.replace(/,\s*([,.!?:;])/g, '$1')
    s = s.replace(/([,.!?:;])\s*,/g, '$1')

    // Ornament at the start of a message reads as a broadcast blast.
    s = s.replace(LEADING_ORNAMENT, '')
    // The prompt forbids these openers and the model writes them anyway
    // ("מעולה, בר מצווה זה מושלם!" went to a customer on 19.9). Dropped
    // here, then the sentence is re-capitalised by simply starting later.
    s = s.replace(CLICHE_OPENER, '')
    s = s.replace(/!{2,}/g, '!')

    // Emoji budget, counted across the whole message.
    let kept = 0
    s = s.replace(EMOJI, m => (kept++ < maxEmoji ? m : ''))

    // Tidy whatever the removals left behind.
    s = s.replace(/[ \t]{2,}/g, ' ')
    s = s.replace(/[ \t]+([,.!?:;])/g, '$1')
    s = s.replace(/\n[ \t]+/g, '\n')
    s = s.replace(/\n{3,}/g, '\n\n')
    return s.trim()
}

// ── Output parsing ──────────────────────────────────────────────────
// Tolerant on the way in, strict on the way out. Anything we can't
// understand becomes a handoff — a human reading one extra conversation
// costs far less than a customer receiving nonsense.
export function parseAgentJson(raw, { mediaKeys = MEDIA_KEYS } = {}) {
    // `mediaKeys` defaults to the six built-ins, and that default is a
    // trap that already bit once: the reply route builds a MERGED
    // library (catalog + everything Lord uploaded) and tells the model
    // about all of it — so a parse that validates against the static
    // list silently nulled every uploaded key the model ever picked.
    // The model did its job, the upload panel did its job, and the
    // picture vanished right here. Callers that know about uploads must
    // pass the merged keys.

    const fallback = {
        messages: [],
        stage: 'handoff',
        handoff: true,
        handoffReason: 'התשובה מהמודל לא הייתה תקינה',
        eventType: null,
        eventDate: null,
        celebrantName: null,
        customerName: null,
        packageInterest: null,
        callbackPromised: null,
        followUpAt: null,
        objectionRaised: false,
        notes: null,
        image: null,
        malformed: true,
    }

    let obj = null
    if (raw && typeof raw === 'object') {
        obj = raw
    } else {
        const text = String(raw || '')
        // Models like to wrap JSON in ```json fences or a friendly
        // sentence. Take the outermost brace pair and try that.
        const start = text.indexOf('{')
        const end = text.lastIndexOf('}')
        if (start === -1 || end <= start) return fallback
        const slice = text.slice(start, end + 1)
        try {
            obj = JSON.parse(slice)
        } catch {
            try {
                // One common repair: a trailing comma before } or ].
                obj = JSON.parse(slice.replace(/,\s*([}\]])/g, '$1'))
            } catch {
                return fallback
            }
        }
    }
    if (!obj || typeof obj !== 'object') return fallback

    // messages — accept the array, or a single `reply` string, because
    // that is the shape a prompt edit is most likely to drift back to.
    let messages = []
    if (Array.isArray(obj.messages)) messages = obj.messages
    else if (typeof obj.messages === 'string') messages = [obj.messages]
    else if (typeof obj.reply === 'string') messages = [obj.reply]
    messages = messages
        .map(m => cleanStr(m, MAX_MESSAGE_CHARS))
        .filter(Boolean)
        .map(m => sanitizeReply(m))
        .filter(Boolean)
        .slice(0, MAX_MESSAGES)

    const handoff = obj.handoff === true
    const stage = STAGES.includes(obj.stage) ? obj.stage : handoff ? 'handoff' : 'engaged'

    // No text and no handoff is a dead end — the customer would get
    // silence. Treat it as a handoff so someone actually replies.
    if (messages.length === 0 && !handoff) {
        return { ...fallback, handoffReason: 'המודל לא החזיר תשובה ללקוח' }
    }

    const eventType = EVENT_TYPES.includes(obj.event_type) ? obj.event_type : null
    const pkg = PACKAGE_IDS.includes(obj.package_interest) ? obj.package_interest : null

    return {
        messages,
        stage,
        handoff,
        handoffReason: handoff ? cleanStr(obj.handoff_reason) || 'הבוט ביקש עזרה' : null,
        eventType,
        eventDate: isISODate(obj.event_date) ? obj.event_date : null,
        celebrantName: cleanStr(obj.celebrant_name, 80),
        customerName: cleanStr(obj.customer_name, 80),
        packageInterest: pkg,
        callbackPromised: isISODate(obj.callback_promised) ? obj.callback_promised : null,
        followUpAt: isISODate(obj.follow_up_at) ? obj.follow_up_at : null,
        objectionRaised: obj.objection_raised === true,
        notes: cleanStr(obj.notes, 400),
        // An image with no words is a message from nobody. The caption
        // rides along with the picture, so requiring text here costs
        // nothing and removes the silent-photo failure mode.
        image: messages.length && mediaKeys.includes(obj.image) ? obj.image : null,
        malformed: false,
    }
}

// ── Follow-up safety net ────────────────────────────────────────────
// The model is asked for follow_up_at, but a missing one means the lead
// silently falls out of the funnel forever — the exact failure the whole
// system exists to prevent. So the schedule is decided here, with the
// model's answer as a hint rather than the authority.
export function resolveFollowUp({ parsed, todayISO, followUpCount = 0, addDays }) {
    if (parsed.customerDeferred === true) {
        return parsed.customerCallbackAt && parsed.customerCallbackAt > todayISO && !parsed.handoff
            && !['closed_won', 'closed_lost', 'handoff'].includes(parsed.stage)
            ? parsed.customerCallbackAt : null
    }
    // Precedence, highest first, and the order is the whole rule:
    //
    //   1. a date the CUSTOMER named  — they chose it, nothing beats it
    //   2. a date the MODEL suggested — it read something from the
    //      conversation the policy cannot see ("after the holiday")
    //   3. the policy's ladder        — stage, attempt, event date
    //
    // A first version put the model above the customer, and a test that
    // pairs a promised callback with a model suggestion caught it: the
    // bot would have written back four days before the date the customer
    // asked for, which is the exact behaviour that makes people stop
    // giving you a date at all.
    if (parsed.callbackPromised && !parsed.handoff) {
        return nextFollowUpDate({
            stage: parsed.stage,
            attempt: followUpCount,
            eventDate: parsed.eventDate,
            todayISO,
            callbackPromised: parsed.callbackPromised,
            handoff: parsed.handoff,
        })
    }

    const policyDate = nextFollowUpDate({
        stage: parsed.stage,
        attempt: followUpCount,
        eventDate: parsed.eventDate,
        todayISO,
        handoff: parsed.handoff,
    })
    if (policyDate == null) return null

    // A first ordinary follow-up is deliberately due today and the four-hour
    // idle gate decides when it may leave. Letting a model-suggested tomorrow
    // override this date closes the free-form WhatsApp window. Conversely,
    // stage and later-attempt policy dates are minimums: the model may choose
    // more breathing room, but never less.
    if (policyDate === todayISO) return policyDate

    if (parsed.followUpAt && parsed.followUpAt > todayISO && !parsed.handoff) {
        return parsed.followUpAt > policyDate ? parsed.followUpAt : policyDate
    }

    return policyDate
}

// ── The call ────────────────────────────────────────────────────────
//
// TIMEOUT_MS is not a nicety — it is what stops one slow upstream from
// taking the whole site down.
//
// Without it, a hanging Anthropic request pins the serverless function
// until Vercel's own maxDuration (up to 60s). Each pinned function holds
// a concurrency slot, so a handful of slow calls saturate the plan's
// limit and EVERY route on the deployment starts queueing — including
// static-ish ones that never touch the model. We watched exactly that
// happen during the first live test: the bot answered twice, then the
// third call hung and within a minute unrelated routes were hanging too.
//
// 20s is chosen against reality: a normal reply comes back in 2-6s, so
// anything past 20s is already a lost conversation. Better to hand that
// one customer to a human than to queue everyone else behind it.
const DEFAULT_TIMEOUT_MS = 16_000

// The environment may shorten an attempt but can never make the provider
// path exceed its shared absolute deadline. A retry receives the remaining
// budget rather than starting a second full timeout.
export function providerDeadlineAt(nowMs = Date.now()) {
    return nowMs + PROVIDER_PATH_DEADLINE_MS
}

function attemptTimeoutMs(deadlineAtMs, hardCapMs = DEFAULT_TIMEOUT_MS) {
    const configured = Number(process.env.SALES_AGENT_TIMEOUT_MS)
    const safeCap = Math.min(DEFAULT_TIMEOUT_MS, Math.max(1, Number(hardCapMs) || DEFAULT_TIMEOUT_MS))
    const perAttempt = Number.isFinite(configured) && configured > 0 ? Math.min(configured, safeCap) : safeCap
    const remaining = Number(deadlineAtMs) - Date.now()
    return Math.max(0, Math.min(perAttempt, remaining))
}

// 2000, not 700. The reply is Hebrew, and Hebrew costs far more tokens
// per character than English — a normal 4-line answer plus the dozen
// metadata fields lands close to 700. When it crosses, the model stops
// MID-JSON, the output no longer parses, and the conversation falls to a
// handoff. We watched that happen live on "זה יקר לי" — the objection
// turn, which is the single moment you least want the bot to bail.
//
// The ceiling is not what you pay for; output tokens are billed as used.
// A generous ceiling costs nothing and removes a whole failure mode.
const MAX_TOKENS = Number(process.env.SALES_AGENT_MAX_TOKENS) || 2000

class ProviderCallError extends Error {
    constructor(errorCode, { provider = 'anthropic', providerStarted, status = null } = {}) {
        const hasStatus = status != null && Number.isFinite(Number(status))
        const statusText = hasStatus ? ` status ${Number(status)}` : ''
        const safeProvider = provider === 'openai' ? 'openai' : provider === 'gemini' ? 'gemini' : 'anthropic'
        super(`${safeProvider} ${String(errorCode || 'provider_error')}${statusText}`)
        this.name = 'ProviderCallError'
        this.provider = safeProvider
        this.errorCode = String(errorCode || 'provider_error')
        this.providerStarted = providerStarted === true
        if (hasStatus) this.status = Number(status)
    }
}

function providerCallError(errorCode, options) {
    return new ProviderCallError(errorCode, options)
}

// No sampling parameter is sent: the API version the SDK speaks rejects it.
// Claude only, with no fallback provider: callClaude is the path with one.
// The manage link needs no password, so it never goes to a provider. Callers strip their own texts; this is the
// gate for the one they forget. A copy: the caller's request is left as it was.
const hiddenText = value => {
    if (typeof value === 'string') return /\/(?:manage|arrange)\//.test(value) ? hideManageLinks(value) : value
    if (Array.isArray(value)) return value.map(hiddenText)
    if (!value || typeof value !== 'object') return value
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, key === 'source' ? item : hiddenText(item)]))
}

export async function callAnthropic({ system, messages, model = DEFAULT_MODEL, maxTokens = MAX_TOKENS, deadlineAtMs = providerDeadlineAt(), attemptCapMs = DEFAULT_TIMEOUT_MS }) {
    system = hiddenText(system)
    messages = hiddenText(messages)
    const apiKey = process.env.ANTHROPIC_API_KEY
    if (!apiKey) throw providerCallError('provider_error', { providerStarted: false })

    const controller = new AbortController()
    const timeoutMs = attemptTimeoutMs(deadlineAtMs, attemptCapMs)
    if (timeoutMs <= 0) {
        throw providerCallError('timeout', { providerStarted: false })
    }
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    // One attempt: the route owns the deadline and the fallback provider.
    const client = new Anthropic({ apiKey, maxRetries: 0, fetch: (...args) => globalThis.fetch(...args) })
    const current = isCurrentClaudeModel(model)
    const request = { model, max_tokens: current ? Math.max(maxTokens, CURRENT_MIN_TOKENS) : maxTokens, system, messages }
    let providerStarted = false
    try {
        // This marker distinguishes an actual upstream attempt from a local
        // deadline that expired in the small window after breaker acquire.
        providerStarted = true
        const options = { signal: controller.signal }
        const data = current
            ? await client.beta.messages.create({
                ...request,
                // Chat replies: shallow thinking, and a declined request is
                // re-run by the API on a fallback model inside the same call.
                output_config: { effort: 'low' },
                betas: ['server-side-fallback-2026-07-01'],
                fallbacks: 'default',
            }, options)
            : await client.messages.create(request, options)
        if (controller.signal.aborted) throw providerCallError('timeout', { providerStarted: true })
        const text = (data?.content || [])
            .filter(b => b?.type === 'text')
            .map(b => b.text)
            .join('')
        if (data?.stop_reason === 'refusal' || (current && !text.trim())) {
            throw providerCallError('provider_error', { providerStarted: true })
        }
        return { text, usage: data?.usage || null, model: data?.model || model, stopReason: data?.stop_reason || null, provider: 'anthropic' }
    } catch (err) {
        // Our own deadline fired, whatever shape the error took on the way out.
        if (controller.signal.aborted) throw providerCallError('timeout', { providerStarted: true })
        if (err instanceof ProviderCallError) {
            err.providerStarted = providerStarted || err.providerStarted
            throw err
        }
        if (err instanceof SyntaxError) throw providerCallError('invalid_json', { providerStarted })
        const status = err instanceof Anthropic.APIError ? err.status : null
        // An older id the API does not know. Retry once on the fallback rather
        // than dropping the customer. A current model is never swapped quietly:
        // Lord chose it, and the route has its own fallback provider.
        if (status === 404 && !current && model !== FALLBACK_MODEL && /model/i.test(err.message)) {
            const next = model !== DEFAULT_MODEL ? DEFAULT_MODEL : FALLBACK_MODEL
            console.error(`[sales-agent] unknown model ${model}, falling back to ${next}`)
            return await callAnthropic({ system, messages, model: next, maxTokens, deadlineAtMs, attemptCapMs })
                .catch(retryError => {
                    // The first request did reach the provider, even when the
                    // retry never got to send one.
                    retryError.providerStarted = true
                    throw retryError
                })
        }
        // Only the classification leaves this function: provider bodies can
        // carry prompt or customer text.
        const errorCode = status === 429
            ? 'rate_limit'
            : status && /low.?credit|credit.?balance|insufficient.?credit|insufficient.?balance/i.test(err.message)
                ? 'low_credit'
                : 'provider_error'
        throw providerCallError(errorCode, { providerStarted, status })
    } finally {
        // Keep the controller alive through headers *and* body decoding.
        clearTimeout(timer)
    }
}

function classifyProviderBody(status, body) {
    if (Number(status) === 429) return 'rate_limit'
    if (/low.?credit|credit.?balance|insufficient.?credit|insufficient.?balance|billing.?quota/i.test(String(body || ''))) return 'low_credit'
    return 'provider_error'
}

// attemptCapMs: 10s when this call is one link in the auto chain (the next
// provider needs a slice of the shared budget), the full 16s when the
// experiment picked this provider outright and nothing runs after it. On
// 19.9 gpt-4.1-mini took 10.6s on a normal turn, hit the 10s cap, and the
// customer got the canned catalog line instead of an answer - with 10s of
// budget left unused.
async function callOpenAI({ system, messages, model = DEFAULT_OPENAI_MODEL, maxTokens = MAX_TOKENS, temperature = 0.6, deadlineAtMs = providerDeadlineAt(), attemptCapMs = DEFAULT_TIMEOUT_MS }) {
    system = hiddenText(system)
    messages = hiddenText(messages)
    const apiKey = process.env.OPENAI_API_KEY
    if (!apiKey) throw providerCallError('provider_error', { provider: 'openai', providerStarted: false })

    const timeoutMs = attemptTimeoutMs(deadlineAtMs, attemptCapMs)
    if (timeoutMs <= 0) throw providerCallError('timeout', { provider: 'openai', providerStarted: false })
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    let providerStarted = false
    try {
        providerStarted = true
        const res = await fetch(OPENAI_API_URL, {
            method: 'POST',
            signal: controller.signal,
            headers: {
                'content-type': 'application/json',
                Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
                model,
                max_tokens: maxTokens,
                temperature,
                response_format: { type: 'json_object' },
                messages: [{ role: 'system', content: system }, ...(Array.isArray(messages) ? messages : [])],
            }),
        })
        if (!res.ok) {
            const body = await res.text().catch(err => {
                if (err?.name === 'AbortError') throw err
                return ''
            })
            throw providerCallError(classifyProviderBody(res.status, body), {
                provider: 'openai', providerStarted: true, status: res.status,
            })
        }
        let data
        try {
            data = await res.json()
        } catch (err) {
            if (err?.name === 'AbortError') throw err
            throw providerCallError('invalid_json', { provider: 'openai', providerStarted: true, status: res.status })
        }
        const rawUsage = data?.usage
        const cachedInputTokens = Number(rawUsage?.prompt_tokens_details?.cached_tokens) || 0
        const usage = rawUsage ? {
            // OpenAI includes cached input in prompt_tokens. The shared
            // meter expects ordinary input and cache reads separately,
            // matching Anthropic's usage shape, so subtract it once here.
            input_tokens: Math.max(0, (Number(rawUsage.prompt_tokens) || 0) - cachedInputTokens),
            output_tokens: Number(rawUsage.completion_tokens) || 0,
            cache_read_input_tokens: cachedInputTokens,
        } : null
        const text = typeof data?.choices?.[0]?.message?.content === 'string' ? data.choices[0].message.content : ''
        return {
            text,
            usage,
            model: typeof data?.model === 'string' ? data.model : model,
            stopReason: data?.choices?.[0]?.finish_reason || null,
            provider: 'openai',
        }
    } catch (err) {
        if (err?.name === 'AbortError') throw providerCallError('timeout', { provider: 'openai', providerStarted: true })
        if (err instanceof ProviderCallError) {
            err.providerStarted = providerStarted || err.providerStarted
            throw err
        }
        throw providerCallError('provider_error', { provider: 'openai', providerStarted })
    } finally {
        clearTimeout(timer)
    }
}

async function callGemini({ system, messages, model = DEFAULT_GEMINI_MODEL, maxTokens = MAX_TOKENS, temperature = 0.6, deadlineAtMs = providerDeadlineAt(), attemptCapMs = DEFAULT_TIMEOUT_MS }) {
    system = hiddenText(system)
    messages = hiddenText(messages)
    const apiKey = process.env.GEMINI_API_KEY
    if (!apiKey) throw providerCallError('provider_error', { provider: 'gemini', providerStarted: false })

    const timeoutMs = attemptTimeoutMs(deadlineAtMs, attemptCapMs)
    if (timeoutMs <= 0) throw providerCallError('timeout', { provider: 'gemini', providerStarted: false })
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    let providerStarted = false
    try {
        providerStarted = true
        const res = await fetch(`${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`, {
            method: 'POST',
            signal: controller.signal,
            headers: {
                'content-type': 'application/json',
                'x-goog-api-key': apiKey,
            },
            body: JSON.stringify({
                systemInstruction: { parts: [{ text: String(system || '') }] },
                contents: (Array.isArray(messages) ? messages : []).map(message => ({
                    role: message?.role === 'assistant' ? 'model' : 'user',
                    parts: [{ text: String(message?.content || '') }],
                })),
                generationConfig: {
                    temperature,
                    maxOutputTokens: maxTokens,
                    responseMimeType: 'application/json',
                },
            }),
        })
        if (!res.ok) {
            const body = await res.text().catch(err => {
                if (err?.name === 'AbortError') throw err
                return ''
            })
            throw providerCallError(classifyProviderBody(res.status, body), {
                provider: 'gemini', providerStarted: true, status: res.status,
            })
        }
        let data
        try {
            data = await res.json()
        } catch (err) {
            if (err?.name === 'AbortError') throw err
            throw providerCallError('invalid_json', { provider: 'gemini', providerStarted: true, status: res.status })
        }
        const text = (data?.candidates?.[0]?.content?.parts || [])
            .map(part => typeof part?.text === 'string' ? part.text : '')
            .join('')
        const rawUsage = data?.usageMetadata
        const usage = rawUsage ? {
            input_tokens: Number(rawUsage.promptTokenCount) || 0,
            output_tokens: (Number(rawUsage.candidatesTokenCount) || 0) + (Number(rawUsage.thoughtsTokenCount) || 0),
            cache_read_input_tokens: Number(rawUsage.cachedContentTokenCount) || 0,
        } : null
        return {
            text,
            usage,
            model: typeof data?.modelVersion === 'string' ? data.modelVersion : model,
            stopReason: data?.candidates?.[0]?.finishReason || null,
            provider: 'gemini',
        }
    } catch (err) {
        if (err?.name === 'AbortError') throw providerCallError('timeout', { provider: 'gemini', providerStarted: true })
        if (err instanceof ProviderCallError) {
            err.providerStarted = providerStarted || err.providerStarted
            throw err
        }
        throw providerCallError('provider_error', { provider: 'gemini', providerStarted })
    } finally {
        clearTimeout(timer)
    }
}

// Anthropic remains the primary sales model. OpenAI is a hot fallback,
// not a second opinion: it is used only when the primary provider cannot
// produce an answer. That keeps tone consistent while preventing a low
// credit balance or provider outage from turning every lead into a handoff.
export async function callClaude(input) {
    const deadlineAtMs = input?.deadlineAtMs ?? providerDeadlineAt()
    const selectedProvider = input?.provider === 'openai'
        ? 'openai'
        : input?.provider === 'gemini'
            ? 'gemini'
            : input?.provider === 'anthropic'
                ? 'anthropic'
                : 'auto'
    if (selectedProvider === 'openai') {
        if (!process.env.OPENAI_API_KEY) throw providerCallError('provider_error', { provider: 'openai', providerStarted: false })
        return callOpenAI({ ...input, model: input?.model || DEFAULT_OPENAI_MODEL, deadlineAtMs })
    }
    if (selectedProvider === 'gemini') {
        if (!process.env.GEMINI_API_KEY) throw providerCallError('provider_error', { provider: 'gemini', providerStarted: false })
        return callGemini({ ...input, model: input?.model || DEFAULT_GEMINI_MODEL, deadlineAtMs })
    }
    let primaryError = null
    if (process.env.ANTHROPIC_API_KEY) {
        try {
            return await callAnthropic({
                ...input,
                deadlineAtMs,
                // Leave a useful slice of the shared 20s route budget for
                // the alternate provider instead of timing both out in turn.
                // The current models think before answering and get more of it.
                attemptCapMs: process.env.OPENAI_API_KEY
                    ? (isCurrentClaudeModel(input?.model || DEFAULT_MODEL) ? 12_000 : 9_000)
                    : DEFAULT_TIMEOUT_MS,
            })
        } catch (err) {
            primaryError = err
        }
    }
    // Says who should have answered and why not, on the answer or on the
    // error, so a dead Claude account is not quietly covered by the fallback.
    const covered = outcome => primaryError
        ? Object.assign(outcome, { fallbackFrom: 'anthropic', fallbackError: primaryError.errorCode, fallbackStatus: primaryError.status ?? null })
        : outcome
    const fallback = call => call.then(covered, error => { throw covered(error) })

    if (process.env.OPENAI_API_KEY && Date.now() < Number(deadlineAtMs)) {
        const model = String(input?.model || '').startsWith('gpt-') ? input.model : DEFAULT_OPENAI_MODEL
        return fallback(callOpenAI({ ...input, model, deadlineAtMs, attemptCapMs: 10_000 }))
    }
    if (process.env.GEMINI_API_KEY && Date.now() < Number(deadlineAtMs)) {
        return fallback(callGemini({ ...input, model: DEFAULT_GEMINI_MODEL, deadlineAtMs, attemptCapMs: 10_000 }))
    }
    if (primaryError) throw primaryError
    throw providerCallError('provider_error', { provider: 'anthropic', providerStarted: false })
}

export default { callClaude, parseAgentJson, normalizePhone, resolveFollowUp, sanitizeReply }
