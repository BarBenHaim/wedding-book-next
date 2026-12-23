import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
    verifyIdToken: vi.fn(),
    isSuperAdmin: vi.fn(),
    buildFollowUpPrompt: vi.fn(),
    addDaysISO: vi.fn(),
    callClaude: vi.fn(),
    meterAnswer: vi.fn(),
    parseAgentJson: vi.fn(),
    resolveFollowUp: vi.fn(),
    dueFollowUps: vi.fn(),
    prepareFollowUpDelivery: vi.fn(),
    recordDeliveryEvent: vi.fn(),
    listLeads: vi.fn(),
    reviveOrphans: vi.fn(),
    settleStaleDeliveries: vi.fn(),
    listMedia: vi.fn(),
    recordMediaSent: vi.fn(),
    recordFollowUpRun: vi.fn(),
    sendableNow: vi.fn(),
    isFinalAttempt: vi.fn(),
    mergeMedia: vi.fn(),
    performanceNote: vi.fn(),
    findOrphans: vi.fn(),
    findStaleDeliveries: vi.fn(),
    findStaleHandoffs: vi.fn(),
    handoffAlert: vi.fn(),
    canSendWhatsApp: vi.fn(),
    sendWhatsAppText: vi.fn(),
    sendWhatsAppImage: vi.fn(),
    sendWhatsAppVideo: vi.fn(),
    sendWhatsAppTemplate: vi.fn(),
    createOutboundId: vi.fn(),
    readSalesSettings: vi.fn(),
    runLeadNudges: vi.fn(),
    readReviewMode: vi.fn(),
    releaseDue: vi.fn(),
}))

vi.mock('@/lib/salesAgent/leadNudge', () => ({ runLeadNudges: mocks.runLeadNudges }))
vi.mock('@/lib/salesAgent/leadReviewSend', () => ({ readReviewMode: mocks.readReviewMode, releaseDue: mocks.releaseDue }))

vi.mock('@/lib/firebaseAdmin', () => ({ adminAuth: { verifyIdToken: mocks.verifyIdToken } }))
vi.mock('@/lib/superAdmin', () => ({ isSuperAdmin: mocks.isSuperAdmin }))
vi.mock('@/lib/salesAgent/prompt', () => ({ buildFollowUpPrompt: mocks.buildFollowUpPrompt, addDaysISO: mocks.addDaysISO }))
vi.mock('@/lib/salesAgent/agent', () => ({ callClaude: mocks.callClaude, parseAgentJson: mocks.parseAgentJson, resolveFollowUp: mocks.resolveFollowUp }))
vi.mock('@/lib/salesAgent/meter', () => ({ meterAnswer: mocks.meterAnswer }))
vi.mock('@/lib/salesAgent/leads', () => ({
    dueFollowUps: mocks.dueFollowUps,
    prepareFollowUpDelivery: mocks.prepareFollowUpDelivery,
    recordDeliveryEvent: mocks.recordDeliveryEvent,
    listLeads: mocks.listLeads, reviveOrphans: mocks.reviveOrphans,
    settleStaleDeliveries: mocks.settleStaleDeliveries,
    listMedia: mocks.listMedia, recordMediaSent: mocks.recordMediaSent,
    recordFollowUpRun: mocks.recordFollowUpRun,
}))
vi.mock('@/lib/salesAgent/followupPolicy', async importOriginal => ({
    ...(await importOriginal()),
    sendableNow: mocks.sendableNow,
    MAX_PER_RUN: 25,
    isFinalAttempt: mocks.isFinalAttempt,
}))
// The rest of the catalog is real: the policy the route imports reads it when it loads.
vi.mock('@/lib/salesAgent/catalog', async importOriginal => ({
    ...(await importOriginal()),
    MEDIA: {},
    DEMO: { writeBlessing: 'https://demo.example/photo' },
    DEPOSIT: { amount: 190, balance: 800, refund: 'החזר מלא עד אישור ההדפסה' },
    CONCESSION: { text: 'עותק מודפס נוסף במתנה (שווי ₪290) בסגירה עד {DATE}', validDays: 3 },
    PROOF: [{ quote: 'ההורים שלי בכו', who: 'רויטל' }],
    proofLine: () => '«ההורים שלי בכו» (רויטל)',
}))
vi.mock('@/lib/salesAgent/mediaLibrary', () => ({ mergeMedia: mocks.mergeMedia, performanceNote: mocks.performanceNote }))
vi.mock('@/lib/salesAgent/sweep', () => ({ findOrphans: mocks.findOrphans, findStaleDeliveries: mocks.findStaleDeliveries, findStaleHandoffs: mocks.findStaleHandoffs, handoffAlert: mocks.handoffAlert }))
vi.mock('@/lib/salesAgent/whatsapp', () => ({
    canSendWhatsApp: mocks.canSendWhatsApp,
    sendWhatsAppText: mocks.sendWhatsAppText,
    sendWhatsAppImage: mocks.sendWhatsAppImage,
    sendWhatsAppVideo: mocks.sendWhatsAppVideo,
    sendWhatsAppTemplate: mocks.sendWhatsAppTemplate,
    FOLLOWUP_TEMPLATE: 'wt_followup',
}))
vi.mock('@/lib/salesAgent/delivery', () => ({
    createOutboundId: mocks.createOutboundId,
}))
vi.mock('@/lib/salesAgent/settingsStore', () => ({ readSalesSettings: mocks.readSalesSettings }))

const lead = {
    phone: 'private-phone-sentinel',
    name: 'Test lead',
    turns: [],
    stage: 'engaged',
    followUpCount: 0,
    lastInboundAt: 0,
}

let GET

async function runCron(query = '') {
    const response = await GET(new Request(`http://localhost/api/sales-agent/followups${query}`, {
        headers: { authorization: 'Bearer cron-test-secret' },
    }))
    return { status: response.status, body: await response.json() }
}

async function runMake() {
    const response = await GET(new Request('http://localhost/api/sales-agent/followups', {
        headers: { 'x-wt-secret': 'shared-secret-fixture' },
    }))
    return { status: response.status, body: await response.json() }
}

beforeEach(async () => {
    vi.resetModules()
    vi.clearAllMocks()
    process.env.CRON_SECRET = 'cron-test-secret'
    process.env.SALES_AGENT_SECRET = 'shared-secret-fixture'
    process.env.SALES_AGENT_OWNER_PHONE = 'non-dialable-owner-fixture'
    process.env.SALES_PROACTIVE_FOLLOWUPS_APPROVED = 'true'
    process.env.SALES_FOLLOWUP_TEMPLATE_ENABLED = 'true'
    // These transport tests were written against the universal template;
    // production defaults to the approved name-only one (whatsapp.js).
    process.env.SALES_FOLLOWUP_TEMPLATE_NAME = 'wt_followup'
    delete process.env.SALES_FOLLOWUP_COUPON_CODE
    delete process.env.SALES_FOLLOWUP_COUPON_EXPIRES_AT
    mocks.sendableNow.mockReturnValue({ ok: true })
    mocks.canSendWhatsApp.mockReturnValue(true)
    mocks.listLeads.mockResolvedValue([])
    mocks.findOrphans.mockReturnValue([])
    mocks.findStaleDeliveries.mockReturnValue([])
    mocks.settleStaleDeliveries.mockReset()
    mocks.settleStaleDeliveries.mockResolvedValue({ settled: 0, ids: [] })
    mocks.findStaleHandoffs.mockReturnValue([])
    mocks.handoffAlert.mockReturnValue(null)
    mocks.dueFollowUps.mockResolvedValue([lead])
    mocks.listMedia.mockResolvedValue([])
    mocks.mergeMedia.mockReturnValue({})
    mocks.performanceNote.mockReturnValue(null)
    mocks.isFinalAttempt.mockReturnValue(false)
    mocks.buildFollowUpPrompt.mockReturnValue('system')
    mocks.callClaude.mockResolvedValue({ text: 'valid' })
    mocks.parseAgentJson.mockReturnValue({
        malformed: false, handoff: false, messages: ['follow-up'], stage: 'engaged', image: null,
        callbackPromised: null, followUpAt: null,
    })
    mocks.resolveFollowUp.mockReturnValue(null)
    mocks.createOutboundId.mockImplementation(({ part }) => `outbound-fixture:${part}`)
    mocks.prepareFollowUpDelivery.mockResolvedValue({ action: 'requested' })
    mocks.sendWhatsAppText.mockResolvedValue({ accepted: true, providerMessageId: 'wamid-text-fixture' })
    mocks.sendWhatsAppImage.mockResolvedValue({ accepted: true, providerMessageId: 'wamid-image-fixture' })
    mocks.sendWhatsAppVideo.mockResolvedValue({ accepted: true, providerMessageId: 'wamid-video-fixture' })
    mocks.sendWhatsAppTemplate.mockResolvedValue({ accepted: true, providerMessageId: 'wamid-template-fixture' })
    mocks.recordDeliveryEvent.mockResolvedValue({ action: 'applied', status: 'accepted', advanced: false })
    mocks.readSalesSettings.mockResolvedValue({ enabled: true, mode: 'full_conversation' })
    mocks.runLeadNudges.mockResolvedValue({ status: 'off', due: 0, sent: 0, failed: 0 })
    mocks.readReviewMode.mockResolvedValue('off')
    mocks.releaseDue.mockResolvedValue({ status: 'ran', sent: 1, failed: 0, held: 0, needsApproval: 0 })
    ;({ GET } = await import('@/app/api/sales-agent/followups/route'))
})

describe('inbound-only safety mode', () => {
    it('returns an empty result before reading, sweeping, writing, or sending proactive follow-ups', async () => {
        delete process.env.SALES_PROACTIVE_FOLLOWUPS_APPROVED
        const result = await runCron()

        expect(result.status).toBe(200)
        expect(result.body).toMatchObject({
            ok: true,
            skipped: 'proactive-followups-disabled',
            delivery: 'none',
            count: 0,
            items: [],
        })
        expect(mocks.listMedia).not.toHaveBeenCalled()
        expect(mocks.readSalesSettings).not.toHaveBeenCalled()
        expect(mocks.listLeads).not.toHaveBeenCalled()
        expect(mocks.dueFollowUps).not.toHaveBeenCalled()
        expect(mocks.reviveOrphans).not.toHaveBeenCalled()
        expect(mocks.settleStaleDeliveries).not.toHaveBeenCalled()
        expect(mocks.prepareFollowUpDelivery).not.toHaveBeenCalled()
        expect(mocks.recordFollowUpRun).not.toHaveBeenCalled()
        expect(mocks.sendWhatsAppText).not.toHaveBeenCalled()
        expect(mocks.sendWhatsAppTemplate).not.toHaveBeenCalled()
    })
})

describe('the planned lead messages', () => {
    beforeEach(() => { delete process.env.SALES_PROACTIVE_FOLLOWUPS_APPROVED })

    it.each(['off', 'shadow'])('are not released in mode %s, and the old follow-up runs as before', async mode => {
        mocks.readReviewMode.mockResolvedValue(mode)
        const result = await runCron()
        expect(mocks.releaseDue).not.toHaveBeenCalled()
        expect(mocks.runLeadNudges).toHaveBeenCalledWith({ dry: false })
        expect(result.body.leadReview).toEqual({ mode, sent: 0, failed: 0, held: 0, needsApproval: 0 })
    })
    it('replace the old follow-up in send mode', async () => {
        mocks.readReviewMode.mockResolvedValue('send')
        const result = await runCron()
        expect(mocks.releaseDue).toHaveBeenCalledTimes(1)
        expect(mocks.runLeadNudges).not.toHaveBeenCalled()
        expect(result.body).toMatchObject({ nudge: { status: 'replaced' }, leadReview: { mode: 'send', sent: 1 } })
    })
    it('stay unsent in send mode with no start date, and the old follow-up does not come back', async () => {
        mocks.readReviewMode.mockResolvedValue('send')
        mocks.releaseDue.mockResolvedValue({ status: 'no-start-date', sent: 0, failed: 0, held: 0, needsApproval: 0 })
        const result = await runCron()
        expect(mocks.runLeadNudges).not.toHaveBeenCalled()
        expect(result.body).toMatchObject({ nudge: { status: 'replaced' }, leadReview: { mode: 'send', status: 'no-start-date', sent: 0 } })
    })
    it('are not sent by a dry look, which does not fall back to the old follow-up either', async () => {
        mocks.readReviewMode.mockResolvedValue('send')
        const result = await runCron('?dry=1')
        expect(mocks.releaseDue).not.toHaveBeenCalled()
        expect(mocks.runLeadNudges).not.toHaveBeenCalled()
        expect(result.body.leadReview).toMatchObject({ status: 'dry', sent: 0 })
    })
    it('do not break the route when they fail', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        mocks.readReviewMode.mockResolvedValue('send')
        mocks.releaseDue.mockRejectedValue(new Error('down'))
        const result = await runCron()
        expect(result.status).toBe(200)
        expect(result.body.leadReview).toEqual({ mode: 'send', status: 'failed' })
        expect(mocks.runLeadNudges).not.toHaveBeenCalled()
    })
    it('send nothing of either kind when the mode cannot be read', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        mocks.readReviewMode.mockRejectedValue(new Error('down'))
        const result = await runCron()
        expect(result.status).toBe(200)
        expect(mocks.releaseDue).not.toHaveBeenCalled()
        expect(mocks.runLeadNudges).not.toHaveBeenCalled()
        expect(result.body.leadReview).toEqual({ mode: 'unreadable', status: 'failed' })
    })
    it('never run beside the old ladder', async () => {
        process.env.SALES_PROACTIVE_FOLLOWUPS_APPROVED = 'true'
        mocks.readReviewMode.mockResolvedValue('send')
        await runCron()
        expect(mocks.releaseDue).not.toHaveBeenCalled()
    })
})

describe('the one approved follow-up', () => {
    it('runs while the old follow-ups stay off, and reports what it did', async () => {
        delete process.env.SALES_PROACTIVE_FOLLOWUPS_APPROVED
        mocks.runLeadNudges.mockResolvedValue({ status: 'ran', due: 2, sent: 2, failed: 0 })
        const result = await runCron()
        expect(mocks.runLeadNudges).toHaveBeenCalledWith({ dry: false })
        expect(result.body).toMatchObject({ skipped: 'proactive-followups-disabled', nudge: { status: 'ran', sent: 2 } })
        expect(mocks.dueFollowUps).not.toHaveBeenCalled()
    })
    it('can be previewed without sending', async () => {
        delete process.env.SALES_PROACTIVE_FOLLOWUPS_APPROVED
        await runCron('?dry=1')
        expect(mocks.runLeadNudges).toHaveBeenCalledWith({ dry: true })
    })
    it('never runs beside the old follow-ups', async () => {
        await runCron()
        expect(mocks.runLeadNudges).not.toHaveBeenCalled()
    })
    it('does not break the cron when it fails', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        delete process.env.SALES_PROACTIVE_FOLLOWUPS_APPROVED
        mocks.runLeadNudges.mockRejectedValue(new Error('down'))
        const result = await runCron()
        expect(result.status).toBe(200)
        expect(result.body.nudge).toEqual({ status: 'failed' })
    })
    it('is not run for a caller without a key', async () => {
        delete process.env.SALES_PROACTIVE_FOLLOWUPS_APPROVED
        const response = await GET(new Request('http://localhost/api/sales-agent/followups'))
        expect(response.status).toBe(401)
        expect(mocks.runLeadNudges).not.toHaveBeenCalled()
    })
})

describe('opening-only mode', () => {
    it('registers the live media library before resolving settings used by a published opening experiment', async () => {
        mocks.listMedia.mockResolvedValue([{ key: 'published-video', kind: 'video' }])
        mocks.mergeMedia.mockReturnValue({
            'published-video': { kind: 'video', url: 'https://cdn.example/video.mp4' },
        })

        const result = await runCron()

        expect(result.status).toBe(200)
        expect(mocks.readSalesSettings).toHaveBeenCalledWith({ registeredMediaKeys: ['published-video'] })
        expect(mocks.listMedia).toHaveBeenCalledTimes(1)
    })

    it('processes scheduled follow-ups while live conversation continuation stays opening-only', async () => {
        mocks.readSalesSettings.mockResolvedValue({ enabled: true, mode: 'opening_only' })

        const result = await runCron()

        expect(result).toMatchObject({
            status: 200,
            body: {
                ok: true,
                delivery: 'direct',
                count: 1,
                items: [expect.objectContaining({
                    outboundId: 'outbound-fixture:template',
                    deliveryStatus: 'accepted',
                })],
            },
        })
        expect(mocks.dueFollowUps).toHaveBeenCalled()
        expect(mocks.callClaude).not.toHaveBeenCalled()
        expect(mocks.sendWhatsAppText).not.toHaveBeenCalled()
        expect(mocks.sendWhatsAppTemplate).toHaveBeenCalledWith(lead.phone, 'wt_followup', [
            'Test lead, בסוף האירוע נשאר לכם ספר כריכה קשה עם כל הברכות והתמונות שהאורחים כתבו. «ההורים שלי בכו» (רויטל). לאיזה אירוע זה אצלכם?',
        ])
    })

    it('fails closed before customer work when the mode cannot be read', async () => {
        mocks.readSalesSettings.mockRejectedValue(new Error('private-settings-error'))

        const result = await runCron()

        expect(result).toEqual({ status: 503, body: { error: 'SETTINGS_READ_FAILED' } })
        expect(mocks.dueFollowUps).not.toHaveBeenCalled()
        expect(mocks.callClaude).not.toHaveBeenCalled()
        expect(mocks.sendWhatsAppText).not.toHaveBeenCalled()
        expect(mocks.sendWhatsAppTemplate).not.toHaveBeenCalled()
    })
})

describe('follow-up failure privacy', () => {
    it('does not expose a lead phone or provider error body when direct send fails', async () => {
        const providerError = new Error('provider-body-sentinel secret-token-sentinel')
        providerError.errorCode = 'GRAPH_REJECTED'
        mocks.sendWhatsAppTemplate.mockRejectedValue(providerError)
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

        const result = await runCron()
        const captured = JSON.stringify(warn.mock.calls)
        const returned = JSON.stringify(result.body)

        expect(result.status).toBe(200)
        expect(captured).not.toContain('private-phone-sentinel')
        expect(captured).not.toContain('provider-body-sentinel')
        expect(captured).not.toContain('secret-token-sentinel')
        expect(returned).not.toContain('provider-body-sentinel')
        expect(returned).not.toContain('secret-token-sentinel')
        expect(result.body.items[0].sendError).toBe('GRAPH_REJECTED')
    })

    it('does not expose a lead phone or arbitrary model error when composing a lead fails', async () => {
        mocks.dueFollowUps.mockResolvedValue([{ ...lead, lastInboundAt: Date.now() }])
        mocks.callClaude.mockRejectedValue(new Error('model-body-sentinel transcript-sentinel'))
        const error = vi.spyOn(console, 'error').mockImplementation(() => {})

        const result = await runCron()
        const captured = JSON.stringify(error.mock.calls)

        expect(result.status).toBe(200)
        expect(captured).not.toContain('private-phone-sentinel')
        expect(captured).not.toContain('model-body-sentinel')
        expect(captured).not.toContain('transcript-sentinel')
        expect(result.body.items).toEqual([])
    })
})

describe('truthful follow-up transport', () => {
    it('fails closed outside 24 hours without explicit template opt-in and reports only a safe blocked aggregate', async () => {
        delete process.env.SALES_FOLLOWUP_TEMPLATE_ENABLED

        const result = await runCron()

        expect(result.status).toBe(200)
        expect(result.body).toMatchObject({
            count: 0,
            items: [],
            templateDelivery: { status: 'blocked', blockedCount: 1 },
        })
        expect(JSON.stringify(result.body)).not.toContain(lead.phone)
        expect(mocks.callClaude).not.toHaveBeenCalled()
        expect(mocks.prepareFollowUpDelivery).not.toHaveBeenCalled()
        expect(mocks.recordDeliveryEvent).not.toHaveBeenCalled()
        expect(mocks.sendWhatsAppTemplate).not.toHaveBeenCalled()
        expect(mocks.sendWhatsAppText).not.toHaveBeenCalled()
    })

    it('keeps an in-window follow-up sendable when template delivery is disabled', async () => {
        delete process.env.SALES_FOLLOWUP_TEMPLATE_ENABLED
        mocks.dueFollowUps.mockResolvedValue([{ ...lead, lastInboundAt: Date.now() }])

        const result = await runCron()

        expect(result.body).toMatchObject({
            count: 1,
            templateDelivery: { status: 'disabled', blockedCount: 0 },
        })
        expect(mocks.sendWhatsAppText).toHaveBeenCalledWith(lead.phone, 'follow-up')
        expect(mocks.sendWhatsAppTemplate).not.toHaveBeenCalled()
    })

    it('parses an ISO lastInboundAt with the same in-window decision as queue ranking', async () => {
        delete process.env.SALES_FOLLOWUP_TEMPLATE_ENABLED
        mocks.dueFollowUps.mockResolvedValue([{
            ...lead,
            lastInboundAt: new Date(Date.now() - 6 * 3600_000).toISOString(),
        }])

        const result = await runCron()

        expect(result.body).toMatchObject({
            count: 1,
            templateDelivery: { status: 'disabled', blockedCount: 0 },
        })
        expect(mocks.sendWhatsAppText).toHaveBeenCalledWith(lead.phone, 'follow-up')
        expect(mocks.sendWhatsAppTemplate).not.toHaveBeenCalled()
    })

    it('does not trust a recent outbound timestamp when no customer inbound proves an open window', async () => {
        delete process.env.SALES_FOLLOWUP_TEMPLATE_ENABLED
        mocks.dueFollowUps.mockResolvedValue([{
            ...lead,
            lastInboundAt: null,
            lastMessageAt: new Date(Date.now() - 3600_000).toISOString(),
            updatedAt: Date.now(),
        }])

        const result = await runCron()

        expect(result.body).toMatchObject({
            count: 0,
            items: [],
            templateDelivery: { status: 'blocked', blockedCount: 1 },
        })
        expect(mocks.sendWhatsAppText).not.toHaveBeenCalled()
        expect(mocks.sendWhatsAppTemplate).not.toHaveBeenCalled()
    })

    it('settles expired attempts before selecting, and keeps them out of the orphan sweep', async () => {
        // The 1.10 loop: an attempt accepted by Meta that never reported
        // delivery. Settling counts it as a touch and moves followUpAt, so
        // the lead stops being re-sent the same message every run.
        const expired = { ...lead, phone: 'expired-attempt-sentinel', lastDeliveryStatus: 'accepted', deliveryPendingUntilMs: 1 }
        mocks.listLeads.mockResolvedValue([expired, lead])
        mocks.findStaleDeliveries.mockReturnValue([expired])
        mocks.settleStaleDeliveries.mockResolvedValue({ settled: 1, ids: ['expired-attempt-sentinel'] })
        mocks.dueFollowUps.mockResolvedValue([])

        const result = await runCron()

        expect(mocks.findStaleDeliveries).toHaveBeenCalledWith([expired, lead], expect.objectContaining({ pendingStatus: expect.any(Function) }))
        expect(mocks.settleStaleDeliveries).toHaveBeenCalledWith([expired], expect.any(String))
        // Orphans and handoffs are searched among the leads that were NOT just settled.
        expect(mocks.findOrphans).toHaveBeenCalledWith([lead])
        expect(mocks.findStaleHandoffs).toHaveBeenCalledWith([lead])
        expect(result.body).toMatchObject({ settledStale: 1, count: 0 })
        expect(JSON.stringify(result.body)).not.toContain('expired-attempt-sentinel')
    })

    it('does not revive or identify an outside-window orphan while templates are disabled', async () => {
        delete process.env.SALES_FOLLOWUP_TEMPLATE_ENABLED
        mocks.listLeads.mockResolvedValue([{ ...lead, followUpAt: null }])
        mocks.findOrphans.mockReturnValue([{ ...lead, followUpAt: null }])
        mocks.dueFollowUps.mockResolvedValue([])

        const result = await runCron()

        expect(result.body).toMatchObject({
            count: 0,
            items: [],
            recovered: 0,
            recoveredLeads: [],
            templateDelivery: { status: 'blocked', blockedCount: 1 },
        })
        expect(JSON.stringify(result.body)).not.toContain(lead.phone)
        expect(mocks.reviveOrphans).not.toHaveBeenCalled()
        expect(mocks.prepareFollowUpDelivery).not.toHaveBeenCalled()
        expect(mocks.recordDeliveryEvent).not.toHaveBeenCalled()
    })

    it('uses only the planned approved template outside the service window and records provider acceptance as pending', async () => {
        mocks.parseAgentJson.mockReturnValue({
            malformed: false, handoff: false, messages: ['follow-up'], stage: 'engaged', image: 'book',
            callbackPromised: null, followUpAt: null,
        })
        mocks.mergeMedia.mockReturnValue({ book: { kind: 'image', url: 'https://cdn.example/book.jpg', caption: 'book fixture' } })
        const result = await runCron()

        expect(result.status).toBe(200)
        expect(mocks.sendWhatsAppTemplate).toHaveBeenCalledWith(lead.phone, 'wt_followup', [
            'Test lead, בסוף האירוע נשאר לכם ספר כריכה קשה עם כל הברכות והתמונות שהאורחים כתבו. «ההורים שלי בכו» (רויטל). לאיזה אירוע זה אצלכם?',
        ])
        expect(mocks.sendWhatsAppText).not.toHaveBeenCalled()
        expect(mocks.sendWhatsAppImage).not.toHaveBeenCalled()
        expect(mocks.prepareFollowUpDelivery).toHaveBeenCalledWith(expect.objectContaining({
            phone: lead.phone,
            outboundId: 'outbound-fixture:template',
            channel: 'whatsapp_graph',
            part: 'template',
            templateName: 'wt_followup',
            advancesFollowUp: true,
        }))
        expect(mocks.recordDeliveryEvent).toHaveBeenCalledWith(expect.objectContaining({
            outboundId: 'outbound-fixture:template',
            status: 'accepted',
            providerMessageId: 'wamid-template-fixture',
        }))
        expect(mocks.recordMediaSent).not.toHaveBeenCalled()
        expect(result.body.items[0]).toMatchObject({
            outboundId: 'outbound-fixture:template',
            deliveryStatus: 'accepted',
            hasImage: false,
            sendImage: null,
        })
    })

    it('uses the approved no-media template outside the service window even when a product video exists', async () => {
        mocks.mergeMedia.mockReturnValue({
            product_video: { kind: 'video', url: 'https://cdn.example/product.mp4', caption: 'כך זה עובד' },
        })

        const result = await runCron()

        expect(mocks.sendWhatsAppTemplate).toHaveBeenCalledWith(
            lead.phone,
            'wt_followup',
            ['Test lead, בסוף האירוע נשאר לכם ספר כריכה קשה עם כל הברכות והתמונות שהאורחים כתבו. «ההורים שלי בכו» (רויטל). לאיזה אירוע זה אצלכם?'],
        )
        expect(mocks.sendWhatsAppVideo).not.toHaveBeenCalled()
        expect(mocks.prepareFollowUpDelivery).toHaveBeenCalledWith(expect.objectContaining({
            part: 'template',
            advancesFollowUp: true,
            demoEvidence: false,
            followUpMediaKind: 'none',
        }))
        expect(result.body.items[0]).toMatchObject({
            strategyId: 'one_line',
            hasVideo: false,
            sendVideo: null,
            templateHeaderVideo: null,
        })
    })

    it('uses free-form text inside an open service window and gives media its own phone-free outbound ID', async () => {
        mocks.dueFollowUps.mockResolvedValue([{ ...lead, lastInboundAt: Date.now() }])
        mocks.parseAgentJson.mockReturnValue({
            malformed: false, handoff: false, messages: ['follow-up'], stage: 'engaged', image: 'book',
            callbackPromised: null, followUpAt: null,
        })
        mocks.mergeMedia.mockReturnValue({ book: { kind: 'image', url: 'https://cdn.example/book.jpg', caption: 'book fixture' } })

        const result = await runCron()

        expect(mocks.sendWhatsAppText).toHaveBeenCalledWith(lead.phone, 'follow-up')
        expect(mocks.sendWhatsAppImage).toHaveBeenCalledWith(lead.phone, 'https://cdn.example/book.jpg', 'book fixture')
        expect(mocks.prepareFollowUpDelivery).toHaveBeenCalledWith(expect.objectContaining({
            part: 'text', advancesFollowUp: true, demoEvidence: false,
        }))
        expect(mocks.prepareFollowUpDelivery).toHaveBeenCalledWith(expect.objectContaining({
            part: 'image', advancesFollowUp: false, demoEvidence: true,
        }))
        const preparedParts = mocks.prepareFollowUpDelivery.mock.calls.map(([delivery]) => delivery)
        expect(preparedParts[0].logicalAttemptId).toBe('outbound-fixture:logical')
        expect(preparedParts[1].logicalAttemptId).toBe(preparedParts[0].logicalAttemptId)
        expect(result.body.items[0].outboundParts).toEqual({
            text: 'outbound-fixture:text',
            image: 'outbound-fixture:image',
        })
        expect(mocks.recordMediaSent).not.toHaveBeenCalled()
    })

    it('books what composing an in-window follow-up cost', async () => {
        const answer = { text: 'valid', model: 'claude-opus-5-5', usage: { input_tokens: 10, output_tokens: 5 } }
        mocks.callClaude.mockResolvedValue(answer)
        mocks.dueFollowUps.mockResolvedValue([{ ...lead, lastInboundAt: Date.now() }])
        mocks.parseAgentJson.mockReturnValue({
            malformed: false, handoff: false, messages: ['follow-up'], stage: 'engaged',
            callbackPromised: null, followUpAt: null,
        })

        await runCron()

        expect(mocks.meterAnswer).toHaveBeenCalledWith(answer)
    })

    it('uses one unsent product video on the first in-window follow-up and keeps it secondary', async () => {
        mocks.dueFollowUps.mockResolvedValue([{ ...lead, lastInboundAt: Date.now() }])
        mocks.mergeMedia.mockReturnValue({
            product_video: { kind: 'video', url: 'https://cdn.example/product.mp4', caption: 'כך זה עובד' },
        })

        const result = await runCron()

        expect(mocks.sendWhatsAppText).toHaveBeenCalledWith(lead.phone, 'follow-up')
        expect(mocks.sendWhatsAppVideo).toHaveBeenCalledWith(lead.phone, 'https://cdn.example/product.mp4', 'כך זה עובד')
        expect(mocks.prepareFollowUpDelivery).toHaveBeenCalledWith(expect.objectContaining({
            part: 'video', advancesFollowUp: false, followUpMediaKind: 'video',
        }))
        expect(result.body.items[0]).toMatchObject({
            strategyId: 'one_line',
            hasVideo: true,
            sendVideo: 'https://cdn.example/product.mp4',
            mediaDeliveryStatus: 'accepted',
        })
    })

    it('does not repeat a product video already recorded on the lead', async () => {
        mocks.dueFollowUps.mockResolvedValue([{ ...lead, lastInboundAt: Date.now(), mediaSent: ['product_video'] }])
        mocks.mergeMedia.mockReturnValue({
            product_video: { kind: 'video', url: 'https://cdn.example/product.mp4', caption: 'כך זה עובד' },
        })

        const result = await runCron()

        expect(mocks.sendWhatsAppVideo).not.toHaveBeenCalled()
        expect(result.body.items[0]).toMatchObject({ strategyId: 'one_line', hasVideo: false })
    })

    it('uses the blocker template on the second outside-window follow-up', async () => {
        mocks.dueFollowUps.mockResolvedValue([{ ...lead, stage: 'ready_to_pay', followUpCount: 1 }])

        const result = await runCron()

        expect(mocks.sendWhatsAppTemplate).toHaveBeenCalledWith(lead.phone, 'wt_followup', [
            'Test lead, רציתי לבדוק אם עצרה אתכם שאלה על החבילה, תקלה בתשלום או פשוט התזמון. אפשר לענות לי כאן במשפט אחד.',
        ])
        expect(result.body.items[0]).toMatchObject({ strategyId: 'resolve_blocker', templateName: 'wt_followup' })
    })

    it('uses a configured 48-hour offer only for a high-intent final follow-up', async () => {
        process.env.SALES_FOLLOWUP_COUPON_CODE = 'BACK48'
        process.env.SALES_FOLLOWUP_COUPON_EXPIRES_AT = new Date(Date.now() + 36 * 3600 * 1000).toISOString()
        mocks.dueFollowUps.mockResolvedValue([{ ...lead, stage: 'offer_sent', followUpCount: 2 }])
        mocks.isFinalAttempt.mockReturnValue(true)

        const result = await runCron()

        expect(mocks.sendWhatsAppTemplate).toHaveBeenCalledWith(
            lead.phone,
            'wt_followup',
            [expect.stringContaining('BACK48')],
        )
        expect(result.body.items[0]).toMatchObject({ strategyId: 'qualified_offer', templateName: 'wt_followup' })
    })

    it('records normalized template rejection as failed and leaves the item unaccepted', async () => {
        const error = new Error('private graph rejection fixture')
        error.errorCode = 'GRAPH_REJECTED'
        mocks.sendWhatsAppTemplate.mockRejectedValue(error)

        const result = await runCron()

        expect(mocks.recordDeliveryEvent).toHaveBeenCalledWith(expect.objectContaining({
            outboundId: 'outbound-fixture:template',
            status: 'failed',
            errorCode: 'GRAPH_REJECTED',
        }))
        expect(result.body.items[0]).toMatchObject({ sendError: 'GRAPH_REJECTED', deliveryStatus: 'failed' })
        expect(result.body.items[0]).not.toHaveProperty('delivered')
    })

    it('preserves provider acceptance when acknowledgement persistence fails and does not record failed', async () => {
        mocks.recordDeliveryEvent.mockRejectedValueOnce(new Error('firestore unavailable fixture'))

        const result = await runCron()
        const callbacks = mocks.recordDeliveryEvent.mock.calls.map(([callback]) => callback)

        expect(callbacks).toHaveLength(1)
        expect(callbacks[0]).toMatchObject({ status: 'accepted', providerMessageId: 'wamid-template-fixture' })
        expect(result.body.items[0]).toMatchObject({
            accepted: true,
            deliveryStatus: 'accepted',
            providerMessageId: 'wamid-template-fixture',
            persistenceDegraded: true,
            repair: { endpoint: '/api/sales-agent/delivery' },
        })
    })

    it('does not send again when a prior requested lease owns the lead', async () => {
        mocks.prepareFollowUpDelivery.mockResolvedValue({ action: 'busy', outboundId: 'earlier-outbound', status: 'requested' })
        const result = await runCron()
        expect(mocks.sendWhatsAppTemplate).not.toHaveBeenCalled()
        expect(result.body.items[0]).toMatchObject({ deliveryStatus: 'requested', outboundId: 'earlier-outbound' })
    })

    it('keeps primary acceptance pending when a separate image part fails', async () => {
        mocks.dueFollowUps.mockResolvedValue([{ ...lead, lastInboundAt: Date.now() }])
        mocks.parseAgentJson.mockReturnValue({
            malformed: false, handoff: false, messages: ['follow-up'], stage: 'engaged', image: 'book',
            callbackPromised: null, followUpAt: null,
        })
        mocks.mergeMedia.mockReturnValue({ book: { kind: 'image', url: 'https://cdn.example/book.jpg', caption: 'book fixture' } })
        const imageError = new Error('private image failure fixture')
        imageError.errorCode = 'GRAPH_REJECTED'
        mocks.sendWhatsAppImage.mockRejectedValue(imageError)

        const result = await runCron()

        const callbacks = mocks.recordDeliveryEvent.mock.calls.map(([callback]) => callback)
        expect(callbacks).toEqual(expect.arrayContaining([
            expect.objectContaining({ outboundId: 'outbound-fixture:text', status: 'accepted' }),
            expect.objectContaining({ outboundId: 'outbound-fixture:image', status: 'failed', errorCode: 'GRAPH_REJECTED' }),
        ]))
        expect(callbacks).not.toContainEqual(expect.objectContaining({ outboundId: 'outbound-fixture:text', status: 'failed' }))
        expect(result.body.items[0]).toMatchObject({
            deliveryStatus: 'accepted',
            mediaDeliveryStatus: 'failed',
            mediaSendError: 'GRAPH_REJECTED',
        })
    })

    it('returns a privacy-safe repair event when image acceptance persistence fails without recording failed', async () => {
        mocks.dueFollowUps.mockResolvedValue([{ ...lead, lastInboundAt: Date.now() }])
        mocks.parseAgentJson.mockReturnValue({
            malformed: false, handoff: false, messages: ['follow-up'], stage: 'engaged', image: 'book',
            callbackPromised: null, followUpAt: null,
        })
        mocks.mergeMedia.mockReturnValue({ book: { kind: 'image', url: 'https://cdn.example/book.jpg', caption: 'book fixture' } })
        mocks.recordDeliveryEvent
            .mockResolvedValueOnce({ action: 'applied', status: 'accepted', advanced: false })
            .mockRejectedValueOnce(new Error('image persistence body sentinel'))

        const result = await runCron()
        const item = result.body.items[0]
        const callbacks = mocks.recordDeliveryEvent.mock.calls.map(([callback]) => callback)

        expect(callbacks).toHaveLength(2)
        expect(callbacks).not.toContainEqual(expect.objectContaining({ status: 'failed' }))
        expect(item.mediaDeliveryStatus).toBe('accepted')
        expect(item.mediaPersistenceDegraded).toBe(true)
        expect(item.mediaRepair).toEqual({
            endpoint: '/api/sales-agent/delivery',
            event: {
                eventId: 'outbound-fixture:image:accepted',
                outboundId: 'outbound-fixture:image',
                channel: 'whatsapp_graph',
                status: 'accepted',
                providerMessageId: 'wamid-image-fixture',
                occurredAt: expect.any(String),
            },
        })
        expect(JSON.stringify(item.mediaRepair)).not.toContain('private-phone-sentinel')
        expect(JSON.stringify(item.mediaRepair)).not.toContain('image persistence body sentinel')
        expect(JSON.stringify(item.mediaRepair)).not.toMatch(/token|secret|provider body/i)
    })

    it('prepares Make outbound metadata but waits for Make acknowledgement before marking pending', async () => {
        const result = await runMake()

        expect(result.body.delivery).toBe('make')
        expect(mocks.prepareFollowUpDelivery).toHaveBeenCalledWith(expect.objectContaining({ channel: 'make' }))
        expect(mocks.sendWhatsAppTemplate).not.toHaveBeenCalled()
        expect(mocks.sendWhatsAppText).not.toHaveBeenCalled()
        expect(mocks.recordDeliveryEvent).not.toHaveBeenCalled()
        expect(result.body.items[0]).toMatchObject({ outboundId: 'outbound-fixture:template', deliveryStatus: 'requested' })
    })

    it('dry-run composes without creating delivery state or sending any transport', async () => {
        const response = await GET(new Request('http://localhost/api/sales-agent/followups?dry=1', {
            headers: { authorization: 'Bearer cron-test-secret' },
        }))
        const body = await response.json()

        expect(body.delivery).toBe('dry')
        expect(mocks.prepareFollowUpDelivery).not.toHaveBeenCalled()
        expect(mocks.recordDeliveryEvent).not.toHaveBeenCalled()
        expect(mocks.sendWhatsAppTemplate).not.toHaveBeenCalled()
        expect(mocks.sendWhatsAppText).not.toHaveBeenCalled()
    })

    it('dry-run still previews an outside-window template while production template delivery is disabled', async () => {
        delete process.env.SALES_FOLLOWUP_TEMPLATE_ENABLED

        const response = await GET(new Request('http://localhost/api/sales-agent/followups?dry=1', {
            headers: { authorization: 'Bearer cron-test-secret' },
        }))
        const body = await response.json()

        expect(body).toMatchObject({
            delivery: 'dry',
            count: 1,
            items: [expect.objectContaining({ withinWindow: false, deliveryStatus: 'dry' })],
            templateDelivery: { status: 'disabled', blockedCount: 0 },
        })
        expect(mocks.reviveOrphans).not.toHaveBeenCalled()
        expect(mocks.prepareFollowUpDelivery).not.toHaveBeenCalled()
        expect(mocks.recordDeliveryEvent).not.toHaveBeenCalled()
        expect(mocks.sendWhatsAppTemplate).not.toHaveBeenCalled()
        expect(mocks.sendWhatsAppText).not.toHaveBeenCalled()
    })

    it('keeps an owner handoff alert inspectable without a free-form cron send', async () => {
        mocks.handoffAlert.mockReturnValue('inspectable owner alert fixture')

        const result = await runCron()

        expect(result.body.alert).toBe('inspectable owner alert fixture')
        expect(mocks.sendWhatsAppText).not.toHaveBeenCalledWith(
            process.env.SALES_AGENT_OWNER_PHONE,
            'inspectable owner alert fixture',
        )
    })

    // The health card reads sales_runtime/followups.lastRunAtMs; until 18.9
    // nothing wrote it, so "did the cron run" was unanswerable from the admin.
    it('stamps the run for the health card, and never on a dry run', async () => {
        mocks.recordFollowUpRun.mockClear()
        await runCron()
        expect(mocks.recordFollowUpRun).toHaveBeenCalledTimes(1)
        expect(mocks.recordFollowUpRun.mock.calls[0][0]).toMatchObject({ dry: false })

        mocks.recordFollowUpRun.mockClear()
        await runCron('?dry=1')
        expect(mocks.recordFollowUpRun).toHaveBeenCalledTimes(1)
        expect(mocks.recordFollowUpRun.mock.calls[0][0]).toMatchObject({ dry: true })
    })

    it('caps a dry run at ten leads so it returns before the function is cut', async () => {
        mocks.dueFollowUps.mockClear()
        await runCron('?dry=1')
        expect(mocks.dueFollowUps).toHaveBeenCalledWith(expect.any(String), 10)
    })
})

describe('contextual follow-up regression', () => {
    it('passes real history and repairs a repeated known-event question on the first checkout follow-up', async () => {
        mocks.dueFollowUps.mockResolvedValue([{
            ...lead, stage: 'ready_to_pay', eventType: 'bar_mitzvah', lastInboundAt: Date.now() - 5 * 3600_000,
            turns: [{ role: 'user', text: 'חשוב לי לראות את כל הספר לפני הזמנה' }, { role: 'assistant', text: 'נבדוק דוגמה מתאימה' }],
        }])
        mocks.parseAgentJson.mockReturnValue({ malformed: false, handoff: false, messages: ['לאיזה אירוע זה אצלכם?'], stage: 'ready_to_pay', image: null })
        const result = await runCron('?dry=1')
        expect(result.status).toBe(200)
        expect(result.body.items[0].strategyId).toBe('resolve_blocker')
        expect(result.body.items[0].text).not.toContain('לאיזה אירוע')
        const args = mocks.callClaude.mock.calls[0][0]
        expect(args.messages[0]).toMatchObject({ role: 'user', content: 'חשוב לי לראות את כל הספר לפני הזמנה' })
        expect(mocks.sendWhatsAppText).not.toHaveBeenCalled()
        expect(mocks.prepareFollowUpDelivery).not.toHaveBeenCalled()
    })
})

describe('last-moment conversation suppression never escapes to a transport', () => {
    it.each([['direct', runCron], ['make', runMake]])('drops blocked primary work for %s delivery', async (_name, run) => {
        mocks.prepareFollowUpDelivery.mockResolvedValue({ action: 'blocked', status: 'customer-deferred' })
        const result = await run()
        expect(result.body.items).toEqual([])
        expect(result.body.blockedConversationCount).toBe(1)
        expect(mocks.sendWhatsAppText).not.toHaveBeenCalled()
        expect(mocks.sendWhatsAppTemplate).not.toHaveBeenCalled()
        expect(mocks.sendWhatsAppImage).not.toHaveBeenCalled()
        expect(mocks.sendWhatsAppVideo).not.toHaveBeenCalled()
    })

    it.each([['direct', runCron], ['make', runMake]])('suppresses the unsent primary when media preparation sees a newer pause (%s)', async (_name, run) => {
        mocks.dueFollowUps.mockResolvedValue([{ ...lead, lastInboundAt: Date.now() - 5 * 3600_000 }])
        mocks.mergeMedia.mockReturnValue({ example_video: { kind: 'video', url: 'https://example.invalid/product.mp4', caption: 'Product example' } })
        mocks.prepareFollowUpDelivery
            .mockResolvedValueOnce({ action: 'requested' })
            .mockResolvedValueOnce({ action: 'blocked', status: 'customer-deferred' })
        const result = await run()
        expect(result.body.items).toEqual([])
        expect(result.body.blockedConversationCount).toBe(1)
        expect(mocks.recordDeliveryEvent).toHaveBeenCalledWith(expect.objectContaining({ status: 'failed', errorCode: 'CONVERSATION_CHANGED' }))
        expect(mocks.sendWhatsAppText).not.toHaveBeenCalled()
        expect(mocks.sendWhatsAppTemplate).not.toHaveBeenCalled()
        expect(mocks.sendWhatsAppImage).not.toHaveBeenCalled()
        expect(mocks.sendWhatsAppVideo).not.toHaveBeenCalled()
    })
})
