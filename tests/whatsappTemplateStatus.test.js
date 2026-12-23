// Reading a template's status asks Meta and changes nothing: GET only, never throws. And the free-text
// template send refuses anything but the one template whose variable is a whole message.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readTemplateStatus, sendFollowupTemplate } from '@/lib/salesAgent/whatsapp'

const NAMES = ['WHATSAPP_TOKEN', 'WHATSAPP_WABA_ID', 'WHATSAPP_PHONE_ID', 'WHATSAPP_BUSINESS_ID', 'SALES_FOLLOWUP_TEMPLATE_NAME']
const saved = Object.fromEntries(NAMES.map(name => [name, process.env[name]]))
let fetchFn

const answers = body => fetchFn.mockResolvedValue({ ok: true, json: async () => body })
const template = (status, over = {}) => ({ name: 'wt_followup', language: 'he', status, ...over })

beforeEach(() => {
    process.env.WHATSAPP_TOKEN = 'token-fixture'
    process.env.WHATSAPP_WABA_ID = 'waba-fixture'
    process.env.WHATSAPP_PHONE_ID = 'phone-id-fixture'
    process.env.WHATSAPP_BUSINESS_ID = 'business-fixture'
    process.env.SALES_FOLLOWUP_TEMPLATE_NAME = 'wt_followup'
    fetchFn = vi.fn()
    // Nothing here may reach the network by the default path.
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ messages: [{ id: 'wamid-fixture' }] }) })))
})

afterEach(() => {
    // Whatever the case, no request with a method other than GET was issued.
    for (const [, init] of fetchFn.mock.calls) expect(init?.method ?? 'GET').toBe('GET')
    for (const [, init] of fetchFn.mock.calls) expect(init?.body).toBeUndefined()
    vi.unstubAllGlobals()
    for (const name of NAMES) {
        if (saved[name] === undefined) delete process.env[name]
        else process.env[name] = saved[name]
    }
})

describe('readTemplateStatus', () => {
    it.each(['APPROVED', 'PENDING', 'REJECTED'])('says %s', async status => {
        answers({ data: [template(status)] })
        expect(await readTemplateStatus('wt_followup', { fetchFn })).toBe(status)
        const [url] = fetchFn.mock.calls[0]
        expect(url).toContain('/waba-fixture/message_templates?')
        expect(url).not.toContain('token-fixture')
        expect(fetchFn).toHaveBeenCalledTimes(1)
    })

    it.each(['PAUSED', 'DISABLED', 'IN_APPEAL', '', undefined])('does not know what to do with %s', async status => {
        answers({ data: [template(status)] })
        expect(await readTemplateStatus('wt_followup', { fetchFn })).toBe('UNKNOWN')
    })

    it('is not fooled by a similar name or another language', async () => {
        answers({ data: [template('APPROVED', { name: 'wt_followup_he' }), template('APPROVED', { language: 'en' })] })
        expect(await readTemplateStatus('wt_followup', { fetchFn })).toBe('MISSING')
    })

    it('says MISSING only when it saw the whole list', async () => {
        answers({ data: [] })
        expect(await readTemplateStatus('wt_followup', { fetchFn })).toBe('MISSING')
        answers({ data: [], paging: { next: 'https://graph.example/next' } })
        expect(await readTemplateStatus('wt_followup', { fetchFn })).toBe('UNKNOWN')
    })

    it.each([
        ['a network error', () => fetchFn.mockRejectedValue(new Error('down'))],
        ['a refusal', () => fetchFn.mockResolvedValue({ ok: false, json: async () => ({ error: { code: 190 } }) })],
        ['a body that is not JSON', () => fetchFn.mockResolvedValue({ ok: true, json: async () => { throw new Error('bad') } })],
        ['a body of another shape', () => answers({ data: 'x' })],
        ['no body', () => answers(null)],
    ])('says UNKNOWN on %s, and does not throw', async (_name, arrange) => {
        arrange()
        expect(await readTemplateStatus('wt_followup', { fetchFn })).toBe('UNKNOWN')
    })

    it.each(['WHATSAPP_TOKEN', 'WHATSAPP_WABA_ID'])('says UNKNOWN and asks nothing without %s', async name => {
        delete process.env[name]
        expect(await readTemplateStatus('wt_followup', { fetchFn })).toBe('UNKNOWN')
        expect(fetchFn).not.toHaveBeenCalled()
    })

    it('says UNKNOWN without a name', async () => {
        expect(await readTemplateStatus('', { fetchFn })).toBe('UNKNOWN')
        expect(fetchFn).not.toHaveBeenCalled()
    })
})

describe('sendFollowupTemplate', () => {
    it('sends the line as the one parameter of wt_followup', async () => {
        await sendFollowupTemplate('non-dialable-fixture', 'שורה אחת')
        const payload = JSON.parse(fetch.mock.calls[0][1].body)
        expect(payload.template).toMatchObject({
            name: 'wt_followup', language: { code: 'he' },
            components: [{ type: 'body', parameters: [{ type: 'text', text: 'שורה אחת' }] }],
        })
    })

    it.each([undefined, 'wt_followup_he', 'wt_daily_digest'])('refuses when the active template is %s: its variable is not a message', async name => {
        if (name) process.env.SALES_FOLLOWUP_TEMPLATE_NAME = name
        else delete process.env.SALES_FOLLOWUP_TEMPLATE_NAME
        await expect(sendFollowupTemplate('non-dialable-fixture', 'שורה אחת')).rejects.toMatchObject({ errorCode: 'TEMPLATE_NOT_CONFIGURED' })
        expect(fetch).not.toHaveBeenCalled()
    })

    it.each(['שורה\nשנייה', 'עם\tטאב', 'חמישה     רווחים', '', '   ', null])('refuses a line Meta would refuse, unsent', async line => {
        await expect(sendFollowupTemplate('non-dialable-fixture', line)).rejects.toMatchObject({ errorCode: 'TEMPLATE_LINE_INVALID' })
        expect(fetch).not.toHaveBeenCalled()
    })
})
