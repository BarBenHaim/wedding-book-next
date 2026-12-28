import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEMO } from '@/lib/salesAgent/catalog'
import { MITZVAH_OFFER } from '@/lib/salesAgent/mitzvahTrack'
import { INBOUND_HEARTBEAT_BUDGET_MS } from '@/lib/salesAgent/circuitBreaker'
// 22.12.2026: the free book is switched off in production (catalog.startsFree). This file covers it switched on.
process.env.WT_FREE_BOOK = 'on'

const mocks = vi.hoisted(() => ({
    cancelPlanOnInbound: vi.fn(),
    recordOptOutOnInbound: vi.fn(),
    buildSystemPrompt: vi.fn(),
    addDaysISO: vi.fn(() => '2026-08-17'),
    callClaude: vi.fn(),
    readDesignSettings: vi.fn(),
    markSampleOffered: vi.fn(),
    receiveSamplePhoto: vi.fn(),
    scheduleSamplePhoto: vi.fn(),
    notifyOwnerOfPhoto: vi.fn(),
    requestNameSample: vi.fn(),
    sampleAlerts: vi.fn(),
    draftForCustomer: vi.fn(),
    decideDraft: vi.fn(),
    cancelDraftsFor: vi.fn(),
    noteOwnerWrote: vi.fn(),
    draftAlerts: vi.fn(),
    noteClaudeOutcome: vi.fn(),
    readClaudeHealth: vi.fn(async () => ({ alert: null })),
    parseAgentJson: vi.fn(),
    normalizePhone: vi.fn(value => String(value || '')),
    resolveFollowUp: vi.fn(),
    getLead: vi.fn(),
    saveExchange: vi.fn(),
    toApiMessages: vi.fn(),
    isPausedForHuman: vi.fn(),
    isOwnEcho: vi.fn(),
    isOwnMediaEcho: vi.fn(),
    parseOwnerCommand: vi.fn(),
    setHuman: vi.fn(),
    recordMediaHandoff: vi.fn(),
    recordInboundOnly: vi.fn(),
    findCustomerByPhone: vi.fn(),
    matchBookOfPhone: vi.fn(),
    isForeignBook: vi.fn(),
    ownerManageLink: vi.fn(),
    listLeads: vi.fn(),
    recordSpend: vi.fn(),
    listMedia: vi.fn(),
    recordMediaSent: vi.fn(),
    creditPendingMedia: vi.fn(),
    claimInboundEvent: vi.fn(),
    waitForEarlierInbound: vi.fn(),
    completeInboundEvent: vi.fn(),
    completeProviderFallback: vi.fn(),
    completeSuccessfulExchange: vi.fn(),
    releaseProviderProbe: vi.fn(),
    compactLeadBestEffort: vi.fn(),
    acquireProviderCircuit: vi.fn(),
    recordProviderFailure: vi.fn(),
    recordProviderSuccess: vi.fn(),
    recordInboundHeartbeat: vi.fn(),
    resolveOrEnrollModelAssignment: vi.fn(),
    costOfClaudeUsage: vi.fn(),
    resolveSource: vi.fn(),
    mergeMedia: vi.fn(),
    performanceNote: vi.fn(),
    priceDodged: vi.fn(),
    priceFallbackMessage: vi.fn(),
    mediaGuard: vi.fn(),
    assignVariant: vi.fn(),
    summarizeExperiments: vi.fn(),
    summarizeGaps: vi.fn(),
    deriveLead: vi.fn(),
    sortLeads: vi.fn(),
    isoInIsrael: vi.fn(),
    buildDigest: vi.fn(),
    readSalesSettings: vi.fn(),
    decideSalesTurn: vi.fn(),
    enforceSalesReply: vi.fn(),
    buildDeterministicSalesReply: vi.fn(),
    buildOpeningPlan: vi.fn(),
    buildOpeningOnlyPlan: vi.fn(),
    prepareOpeningRuntime: vi.fn(),
    prepareBirthdayRuntime: vi.fn(),
    loadOpeningVariableVersions: vi.fn(),
    loadBirthdayVariableVersions: vi.fn(),
    signOpeningVariableDownload: vi.fn(),
    readPriorConversationContext: vi.fn(),
    canSendWhatsApp: vi.fn(),
    sendInboundSequenceDirect: vi.fn(),
    scheduleCustomerCapture: vi.fn(),
    optOutCustomer: vi.fn(),
    ownerTestActive: vi.fn(),
    sendNudgePreview: vi.fn(),
    readNudgeSwitch: vi.fn(),
    touchOwnerTest: vi.fn(),
    startOwnerTest: vi.fn(),
    stopOwnerTest: vi.fn(),
}))

// Only the digest command reads the books through it.
vi.mock('@/lib/firebaseAdmin', () => ({ adminDb: {}, adminAuth: {} }))
vi.mock('@/lib/salesAgent/leadReviewPlan', () => ({ cancelPlanOnInbound: mocks.cancelPlanOnInbound, recordOptOutOnInbound: mocks.recordOptOutOnInbound }))
vi.mock('@/lib/customerData', () => ({ optOutCustomer: mocks.optOutCustomer }))

vi.mock('@/lib/salesAgent/leadNudge', () => ({ sendNudgePreview: mocks.sendNudgePreview, readNudgeSwitch: mocks.readNudgeSwitch }))
vi.mock('@/lib/salesAgent/ownerTest', () => ({
    ownerTestActive: mocks.ownerTestActive, touchOwnerTest: mocks.touchOwnerTest,
    startOwnerTest: mocks.startOwnerTest, stopOwnerTest: mocks.stopOwnerTest,
}))

vi.mock('@/lib/server/ownerLink', () => ({ matchBookOfPhone: mocks.matchBookOfPhone, ownerManageLink: mocks.ownerManageLink, isForeignBook: mocks.isForeignBook }))
vi.mock('@/lib/salesAgent/customerInbox', () => ({ scheduleCustomerCapture: mocks.scheduleCustomerCapture }))

vi.mock('@/lib/salesAgent/claudeHealth', () => ({ noteClaudeOutcome: mocks.noteClaudeOutcome, readClaudeHealth: mocks.readClaudeHealth }))
vi.mock('@/lib/salesAgent/designSamples', () => ({
    readDesignSettings: mocks.readDesignSettings, markSampleOffered: mocks.markSampleOffered,
    receiveSamplePhoto: mocks.receiveSamplePhoto, scheduleSamplePhoto: mocks.scheduleSamplePhoto, sampleAlerts: mocks.sampleAlerts,
    notifyOwnerOfPhoto: mocks.notifyOwnerOfPhoto, requestNameSample: mocks.requestNameSample,
}))
vi.mock('@/lib/salesAgent/customerAgent', () => ({
    draftForCustomer: mocks.draftForCustomer, decideDraft: mocks.decideDraft, cancelDraftsFor: mocks.cancelDraftsFor,
    noteOwnerWrote: mocks.noteOwnerWrote, draftAlerts: mocks.draftAlerts,
}))
vi.mock('@/lib/salesAgent/prompt', () => ({ buildSystemPrompt: mocks.buildSystemPrompt, addDaysISO: mocks.addDaysISO }))
vi.mock('@/lib/salesAgent/agent', () => ({
    callClaude: mocks.callClaude,
    parseAgentJson: mocks.parseAgentJson,
    normalizePhone: mocks.normalizePhone,
    resolveFollowUp: mocks.resolveFollowUp,
}))
vi.mock('@/lib/salesAgent/leads', () => ({
    getLead: mocks.getLead, saveExchange: mocks.saveExchange, toApiMessages: mocks.toApiMessages,
    isPausedForHuman: mocks.isPausedForHuman, isOwnEcho: mocks.isOwnEcho, isOwnMediaEcho: mocks.isOwnMediaEcho,
    parseOwnerCommand: mocks.parseOwnerCommand, setHuman: mocks.setHuman, recordMediaHandoff: mocks.recordMediaHandoff,
    recordInboundOnly: mocks.recordInboundOnly,
    findCustomerByPhone: mocks.findCustomerByPhone, listLeads: mocks.listLeads,
    recordSpend: mocks.recordSpend, listMedia: mocks.listMedia,
    recordMediaSent: mocks.recordMediaSent, creditPendingMedia: mocks.creditPendingMedia,
    claimInboundEvent: mocks.claimInboundEvent, completeInboundEvent: mocks.completeInboundEvent,
    waitForEarlierInbound: mocks.waitForEarlierInbound,
    completeProviderFallback: mocks.completeProviderFallback,
    completeSuccessfulExchange: mocks.completeSuccessfulExchange,
    releaseProviderProbe: mocks.releaseProviderProbe, compactLeadBestEffort: mocks.compactLeadBestEffort,
    acquireProviderCircuit: mocks.acquireProviderCircuit,
    recordProviderFailure: mocks.recordProviderFailure, recordProviderSuccess: mocks.recordProviderSuccess,
    recordInboundHeartbeat: mocks.recordInboundHeartbeat,
    resolveOrEnrollModelAssignment: mocks.resolveOrEnrollModelAssignment,
}))
vi.mock('@/lib/salesAgent/pricing', () => ({ costOfClaudeUsage: mocks.costOfClaudeUsage }))
vi.mock('@/lib/salesAgent/attribution', () => ({ resolveSource: mocks.resolveSource }))
vi.mock('@/lib/salesAgent/catalog', async importOriginal => ({ ...(await importOriginal()), BUSINESS: { brand: 'Test Brand', ownerName: 'הצוות' }, MEDIA: {} }))
vi.mock('@/lib/salesAgent/mediaLibrary', async importOriginal => ({ ...(await importOriginal()), mergeMedia: mocks.mergeMedia, performanceNote: mocks.performanceNote }))
vi.mock('@/lib/salesAgent/selling', async importOriginal => ({ ...(await importOriginal()), priceDodged: mocks.priceDodged, priceFallbackMessage: mocks.priceFallbackMessage }))
vi.mock('@/lib/salesAgent/mediaGuard', () => ({ mediaGuard: mocks.mediaGuard }))
vi.mock('@/lib/salesAgent/experiments', () => ({
    ACTIVE_VARIANT_IDS: ['question_first', 'price_upfront', 'demo_first'],
    assignVariant: mocks.assignVariant,
    summarizeExperiments: mocks.summarizeExperiments,
    summarizeGaps: mocks.summarizeGaps,
}))
vi.mock('@/lib/salesAgent/leadsView', () => ({ deriveLead: mocks.deriveLead, sortLeads: mocks.sortLeads, isoInIsrael: mocks.isoInIsrael }))
vi.mock('@/lib/salesAgent/digest', () => ({ buildDigest: mocks.buildDigest }))
vi.mock('@/lib/salesAgent/settingsStore', () => ({ readSalesSettings: mocks.readSalesSettings }))
vi.mock('@/lib/salesAgent/decisionPolicy', async importOriginal => ({
    ...(await importOriginal()),
    decideSalesTurn: mocks.decideSalesTurn,
    enforceSalesReply: mocks.enforceSalesReply,
    buildDeterministicSalesReply: mocks.buildDeterministicSalesReply,
}))
vi.mock('@/lib/salesAgent/openingPlan', () => ({ buildOpeningPlan: mocks.buildOpeningPlan }))
vi.mock('@/lib/salesAgent/openingOnly', () => ({ buildOpeningOnlyPlan: mocks.buildOpeningOnlyPlan }))
vi.mock('@/lib/salesAgent/openingRuntime', async importOriginal => ({
    ...(await importOriginal()),
    prepareOpeningRuntime: mocks.prepareOpeningRuntime,
}))
vi.mock('@/lib/salesAgent/birthdayExperiment', async importOriginal => ({
    ...(await importOriginal()),
    prepareBirthdayRuntime: mocks.prepareBirthdayRuntime,
}))
vi.mock('@/lib/salesAgent/openingVariableRuntimeStore', () => ({
    loadOpeningVariableVersions: mocks.loadOpeningVariableVersions,
    loadBirthdayVariableVersions: mocks.loadBirthdayVariableVersions,
    signOpeningVariableDownload: mocks.signOpeningVariableDownload,
}))
vi.mock('@/lib/salesAgent/priorContext', () => ({ readPriorConversationContext: mocks.readPriorConversationContext }))
vi.mock('@/lib/salesAgent/whatsapp', () => ({ canSendWhatsApp: mocks.canSendWhatsApp }))
vi.mock('@/lib/salesAgent/inboundDirectDelivery', () => ({ sendInboundSequenceDirect: mocks.sendInboundSequenceDirect }))

const lead = { isNew: false, stage: 'engaged', turns: [], followUpCount: 0, imagesSent: [], mediaSent: [] }
const inbound = overrides => ({
    eventId: 'make-wrapper-token',
    providerMessageId: 'wamid-original-meta-message-token',
    providerAccountId: 'phone-number-id-token',
    providerChannel: 'meta_whatsapp',
    phone: 'test-phone-token', text: '', messageType: 'text', occurredAt: new Date().toISOString(),
    ...overrides,
})

const EMPTY_DELIVERY_FIELDS = {
    shouldSend: false,
    send: [],
    sendText: '',
    sendImage: null,
    sendImageCaption: null,
    sendVideo: null,
    sendVideoCaption: null,
    sendAudio: null,
    sendAudioCaption: null,
    sendAudioVoiceNote: false,
    hasImage: false,
    hasVideo: false,
    hasAudio: false,
    openingMediaCount: 0,
    openingMediaParts: [],
    openingSequenceParts: [],
    openingAnswerId: null,
    openingAnswerText: null,
    openingImage1Id: null,
    openingImage1Url: null,
    openingImage1Caption: null,
    openingImage2Id: null,
    openingImage2Url: null,
    openingImage2Caption: null,
    openingClosingId: null,
    openingClosingText: null,
    postOpeningText: '',
    notifyOwner: null,
    openingMedia1Id: null,
    openingMedia1Kind: null,
    openingMedia1Url: null,
    openingMedia1Caption: null,
    openingMedia1VoiceNote: false,
    openingMedia2Id: null,
    openingMedia2Kind: null,
    openingMedia2Url: null,
    openingMedia2Caption: null,
    openingMedia2VoiceNote: false,
    openingMedia3Id: null,
    openingMedia3Kind: null,
    openingMedia3Url: null,
    openingMedia3Caption: null,
    openingMedia3VoiceNote: false,
}

function expectEmptyDeliveryEnvelope(body, details = {}) {
    expect(body).toMatchObject({ ...EMPTY_DELIVERY_FIELDS, ...details })
    expect(body).not.toHaveProperty('cachedOutcome')
    expect(body).not.toHaveProperty('directDelivery')
}

let POST

function expectNoProviderWork() {
    expect(mocks.resolveOrEnrollModelAssignment).not.toHaveBeenCalled()
    expect(mocks.acquireProviderCircuit).not.toHaveBeenCalled()
    expect(mocks.recordProviderFailure).not.toHaveBeenCalled()
    expect(mocks.recordProviderSuccess).not.toHaveBeenCalled()
}

async function post(body) {
    const response = await POST(new Request('http://localhost/api/sales-agent/reply', {
        method: 'POST',
        headers: { 'x-wt-secret': 'route-test-secret', 'content-type': 'application/json' },
        body: JSON.stringify(body),
    }))
    return { status: response.status, body: await response.json() }
}

async function postRaw(raw) {
    const response = await POST(new Request('http://localhost/api/sales-agent/reply', {
        method: 'POST',
        headers: { 'x-wt-secret': 'route-test-secret', 'content-type': 'application/json' },
        body: raw,
    }))
    return { status: response.status, body: await response.json() }
}

function prepareDecisionPath() {
    mocks.listMedia.mockResolvedValue([])
    mocks.mergeMedia.mockReturnValue({})
    mocks.performanceNote.mockReturnValue(null)
    mocks.creditPendingMedia.mockResolvedValue(undefined)
    mocks.buildSystemPrompt.mockReturnValue('system')
    mocks.toApiMessages.mockReturnValue([])
    mocks.priceDodged.mockReturnValue(false)
    mocks.mediaGuard.mockReturnValue(null)
    mocks.callClaude.mockResolvedValue({ text: 'valid', usage: null, model: 'test' })
    mocks.parseAgentJson.mockReturnValue({
        malformed: false, messages: ['model draft'], stage: 'engaged', handoff: false,
        image: null, eventType: null, callbackPromised: null, followUpAt: null,
    })
}

beforeEach(async () => {
    vi.resetModules()
    vi.clearAllMocks()
    process.env.SALES_AGENT_SECRET = 'route-test-secret'
    process.env.ANTHROPIC_API_KEY = 'test-anthropic-key'
    process.env.OPENAI_API_KEY = 'test-openai-key'
    delete process.env.GEMINI_API_KEY
    process.env.SALES_AGENT_OWNER_PHONE = 'owner-token'
    delete process.env.SALES_AGENT_DIRECT_GRAPH
    mocks.claimInboundEvent.mockResolvedValue({ action: 'process', claimToken: 'claim-token', claimGeneration: 1 })
    mocks.completeInboundEvent.mockResolvedValue({ action: 'completed' })
    mocks.waitForEarlierInbound.mockResolvedValue(0)
    mocks.completeProviderFallback.mockResolvedValue({ action: 'completed' })
    mocks.completeSuccessfulExchange.mockResolvedValue({ action: 'completed' })
    mocks.releaseProviderProbe.mockResolvedValue({ action: 'released' })
    mocks.acquireProviderCircuit.mockResolvedValue({ allow: true, mode: 'closed' })
    mocks.recordProviderFailure.mockResolvedValue(undefined)
    mocks.recordProviderSuccess.mockResolvedValue(undefined)
    mocks.recordInboundHeartbeat.mockResolvedValue(undefined)
    mocks.resolveOrEnrollModelAssignment.mockResolvedValue({ action: 'existing', assignment: null })
    mocks.recordMediaSent.mockResolvedValue(undefined)
    mocks.getLead.mockResolvedValue(lead)
    mocks.cancelPlanOnInbound.mockResolvedValue(false)
    mocks.recordOptOutOnInbound.mockResolvedValue(false)
    mocks.readSalesSettings.mockResolvedValue({
        revision: 1, enabled: true, mode: 'full_sales', provider: 'anthropic', model: 'claude-haiku-4-5',
        fallbackModel: 'claude-haiku-4-5', businessInstructions: 'תשאל שאלה אחת',
        activeOpeningIds: ['question_first'], openingMediaSequence: [],
    })
    mocks.setHuman.mockResolvedValue(undefined)
    mocks.recordMediaHandoff.mockResolvedValue(undefined)
    mocks.recordInboundOnly.mockResolvedValue(undefined)
    mocks.readDesignSettings.mockResolvedValue({ enabled: false, testPhones: [] })
    mocks.markSampleOffered.mockResolvedValue(undefined)
    mocks.sampleAlerts.mockResolvedValue([])
    mocks.draftAlerts.mockResolvedValue([])
    mocks.noteOwnerWrote.mockResolvedValue(undefined)
    mocks.ownerTestActive.mockResolvedValue(false)
    mocks.sendNudgePreview.mockResolvedValue({ ok: true })
    mocks.readNudgeSwitch.mockResolvedValue({ enabled: false, sinceMs: 0 })
    mocks.touchOwnerTest.mockResolvedValue(undefined)
    mocks.startOwnerTest.mockResolvedValue(undefined)
    mocks.stopOwnerTest.mockResolvedValue(undefined)
    mocks.cancelDraftsFor.mockResolvedValue(0)
    mocks.findCustomerByPhone.mockResolvedValue(null)
    mocks.matchBookOfPhone.mockResolvedValue({ weddingId: null, why: 'none' })
    mocks.isForeignBook.mockResolvedValue(false)
    mocks.ownerManageLink.mockResolvedValue(`https://app.weddingtales.co.il/manage/${'T'.repeat(43)}`)
    mocks.isPausedForHuman.mockReturnValue(false)
    mocks.isOwnEcho.mockReturnValue(false)
    mocks.isOwnMediaEcho.mockReturnValue(false)
    mocks.parseOwnerCommand.mockReturnValue(null)
    mocks.decideSalesTurn.mockReturnValue({
        conversationKind: 'sales', intent: 'general', nextBestAction: 'answer_then_qualify',
        maxMessages: 1, maxChars: 180, maxQuestions: 1, knownFacts: [], forbiddenRepeats: [], modelEligible: true,
    })
    mocks.enforceSalesReply.mockImplementation(({ parsed }) => parsed)
    mocks.buildDeterministicSalesReply.mockReturnValue({
        malformed: false, messages: ['המחירים מתחילים ב-₪690.'], stage: 'engaged',
        handoff: false, image: null, eventType: null, callbackPromised: null, followUpAt: null,
    })
    mocks.buildOpeningPlan.mockReturnValue({
        eligible: false, qualificationTarget: null, closingText: '', mediaParts: [],
    })
    mocks.buildOpeningOnlyPlan.mockReturnValue({
        eligible: false, text: '', mediaParts: [], sequenceParts: [],
    })
    mocks.prepareOpeningRuntime.mockReturnValue({ eligible: false, reason: 'experiment-stopped' })
    mocks.prepareBirthdayRuntime.mockReturnValue({ eligible: false, reason: 'birthday-experiment-stopped' })
    mocks.loadOpeningVariableVersions.mockResolvedValue({})
    mocks.loadBirthdayVariableVersions.mockResolvedValue({})
    mocks.signOpeningVariableDownload.mockResolvedValue('https://storage.test/signed')
    mocks.readPriorConversationContext.mockResolvedValue({ state: 'none', hasPriorConversation: false })
    mocks.canSendWhatsApp.mockReturnValue(true)
    mocks.sendInboundSequenceDirect.mockResolvedValue({ status: 'accepted', acceptedParts: 2, totalParts: 2, persistenceDegraded: false })
    ;({ POST } = await import('@/app/api/sales-agent/reply/route'))
})

describe('birthday gift opening runtime', () => {
    const birthdayExperiment = {
        id: 'birthday_gift', revision: 1, enabled: true, weight: 100,
        sourceAllowlist: ['meta-source-123'],
        variables: {
            opening: 'birthday_gift_opening_v1',
            explainer: 'birthday_gift_explainer_v1',
            prices: 'birthday_gift_prices_v1',
            timing: 'birthday_gift_timing_v1',
        },
        variableVersions: {
            opening: 'opening-v1', explainer: 'explainer-v1', prices: 'prices-v1', timing: 'timing-v1',
        },
    }

    it('runs the exact pinned birthday opening after the inbound guards without passing client referral data to the birthday runtime', async () => {
        mocks.creditPendingMedia.mockResolvedValue(undefined)
        mocks.getLead.mockResolvedValue({ isNew: true, stage: 'new', turns: [], followUpCount: 0, imagesSent: [], mediaSent: [] })
        mocks.readSalesSettings.mockResolvedValue({
            revision: 33, enabled: true, mode: 'full_sales', provider: 'anthropic', model: 'claude-haiku-4-5',
            fallbackModel: 'claude-haiku-4-5', businessInstructions: '', activeOpeningIds: ['question_first'],
            openingMediaSequence: [], birthdayExperiment,
        })
        mocks.loadBirthdayVariableVersions.mockResolvedValue({
            'birthday_gift_opening_v1:opening-v1': { id: 'opening-v1', kind: 'text', status: 'published', value: 'birthday opening' },
        })
        mocks.prepareBirthdayRuntime.mockReturnValue({
            eligible: true,
            flow: { id: 'birthday_gift', revision: 1 },
            enrollment: { source: 'verified-referral', flow: { id: 'birthday_gift', revision: 1 } },
            state: { opened: true },
            result: {
                action: 'wait', responseSlot: 'opening', completed: false,
                parts: [{ partId: 'birthday-opening-part', order: 1, kind: 'text', text: 'birthday opening', variableKey: 'birthday_gift_opening_v1', variableVersionId: 'opening-v1' }],
            },
        })

        const result = await post(inbound({
            text: 'adult birthday inquiry', referral: { source_id: 'meta-source-123' },
        }))

        expect(result.status).toBe(200)
        expect(result.body).toMatchObject({
            shouldSend: true,
            send: ['birthday opening'],
            sendText: 'birthday opening',
            birthdayGift: { responseSlot: 'opening', action: 'wait' },
        })
        expect(mocks.loadBirthdayVariableVersions).toHaveBeenCalledWith(birthdayExperiment)
        expect(mocks.prepareBirthdayRuntime).toHaveBeenCalledWith(expect.objectContaining({
            experiment: birthdayExperiment,
            provider: {
                providerChannel: 'meta_whatsapp', providerAccountId: 'phone-number-id-token', providerMessageId: 'wamid-original-meta-message-token',
            },
            inbound: expect.not.objectContaining({ referral: expect.anything() }),
        }))
        expect(mocks.prepareOpeningRuntime).not.toHaveBeenCalled()
        expectNoProviderWork()
        expect(mocks.completeSuccessfulExchange).toHaveBeenCalledWith(expect.objectContaining({
            exchange: expect.objectContaining({ birthdayRuntime: expect.objectContaining({ state: { opened: true } }) }),
        }))
    })

    it('keeps a duplicate inbound event silent before birthday source or copy work', async () => {
        mocks.claimInboundEvent.mockResolvedValue({ action: 'cached' })

        const result = await post(inbound({
            text: 'adult birthday inquiry', referral: { source_id: 'meta-source-123' },
        }))

        expectEmptyDeliveryEnvelope(result.body, { ok: true, duplicate: true })
        expect(mocks.getLead).not.toHaveBeenCalled()
        expect(mocks.loadBirthdayVariableVersions).not.toHaveBeenCalled()
        expect(mocks.prepareBirthdayRuntime).not.toHaveBeenCalled()
    })
})

describe('model revenue experiment runtime', () => {
    const assignment = {
        experimentId: 'sales-models', experimentRevision: 2,
        armId: 'claude', armRevision: 3,
        provider: 'anthropic', model: 'claude-sonnet-4-5',
    }
    const activeExperiment = {
        id: 'sales-models', revision: 2, enabled: true,
        targetVerifiedSalesPerDay: 2, minimumDeliveredPerArm: 30, minimumDays: 7,
        championArmId: 'gemini',
        arms: [
            { id: 'gemini', revision: 1, provider: 'gemini', model: 'gemini-3.6-flash', weight: 80, enabled: true },
            { id: 'claude', revision: 3, provider: 'anthropic', model: 'claude-sonnet-4-5', weight: 20, enabled: true },
        ],
    }

    function prepareExperimentPath() {
        prepareDecisionPath()
        mocks.readSalesSettings.mockResolvedValue({
            revision: 8, enabled: true, mode: 'full_sales',
            provider: 'gemini', model: 'gemini-3.6-flash',
            businessInstructions: '', activeOpeningIds: ['question_first'], openingMediaSequence: [],
            modelExperiment: activeExperiment,
        })
        mocks.resolveOrEnrollModelAssignment.mockResolvedValue({ action: 'existing', assignment })
        mocks.callClaude.mockResolvedValue({
            text: 'valid', usage: { input_tokens: 100, output_tokens: 20 },
            model: assignment.model, provider: assignment.provider, stopReason: 'end_turn',
        })
        mocks.costOfClaudeUsage.mockReturnValue({ usd: 0.001, known: true })
    }

    it('calls only the assigned provider/model and persists actual execution truth', async () => {
        prepareExperimentPath()

        await post(inbound({ text: 'אשמח לפרטים' }))

        expect(mocks.resolveOrEnrollModelAssignment).toHaveBeenCalledWith(expect.objectContaining({
            eventId: expect.any(String), leadId: 'test-phone-token', experiment: activeExperiment,
            claimToken: 'claim-token', generation: 1,
        }))
        expect(mocks.callClaude).toHaveBeenCalledWith(expect.objectContaining({
            provider: 'anthropic', model: 'claude-sonnet-4-5',
        }))
        expect(mocks.acquireProviderCircuit).toHaveBeenCalledWith(expect.objectContaining({
            provider: 'anthropic', model: 'claude-sonnet-4-5',
        }))
        expect(mocks.completeSuccessfulExchange).toHaveBeenCalledWith(expect.objectContaining({
            modelAssignment: assignment,
            modelExecution: expect.objectContaining({
                provider: 'anthropic', model: 'claude-sonnet-4-5',
                primaryAttempted: true, fallback: false, attempts: 1, costUsd: 0.001,
            }),
        }))
    })

    it('marks deterministic fallback as contaminated after an assigned provider failure', async () => {
        prepareExperimentPath()
        mocks.callClaude.mockRejectedValue(Object.assign(new Error('timeout'), {
            providerStarted: true, errorCode: 'timeout',
        }))
        vi.spyOn(console, 'error').mockImplementation(() => {})

        await post(inbound({ text: 'אשמח לפרטים' }))

        expect(mocks.completeSuccessfulExchange).toHaveBeenCalledWith(expect.objectContaining({
            modelAssignment: assignment,
            modelExecution: expect.objectContaining({
                primaryAttempted: true, fallback: true, failureCode: 'timeout', attempts: 1,
            }),
        }))
    })

    it('does not claim a primary provider attempt when failure happens before fetch', async () => {
        prepareExperimentPath()
        mocks.callClaude.mockRejectedValue(Object.assign(new Error('provider unavailable'), {
            providerStarted: false, errorCode: 'provider_error',
        }))

        await post(inbound({ text: 'אשמח לפרטים' }))

        expect(mocks.completeSuccessfulExchange).toHaveBeenCalledWith(expect.objectContaining({
            modelExecution: expect.objectContaining({
                primaryAttempted: false, fallback: true, failureCode: 'provider_error', attempts: 1,
                latencyMs: null,
            }),
        }))
    })

    it('treats JSON repair as one assigned sample with two attempts', async () => {
        prepareExperimentPath()
        mocks.callClaude
            .mockResolvedValueOnce({ text: 'bad', usage: null, model: assignment.model, provider: assignment.provider })
            .mockResolvedValueOnce({ text: 'good', usage: null, model: assignment.model, provider: assignment.provider })
        mocks.parseAgentJson
            .mockReturnValueOnce({ malformed: true, messages: [], handoff: false })
            .mockReturnValueOnce({
                malformed: false, messages: ['תשובה'], stage: 'engaged', handoff: false,
                image: null, eventType: null, callbackPromised: null, followUpAt: null,
            })
        vi.spyOn(console, 'warn').mockImplementation(() => {})

        await post(inbound({ text: 'אשמח לפרטים' }))

        expect(mocks.resolveOrEnrollModelAssignment).toHaveBeenCalledTimes(1)
        expect(mocks.callClaude).toHaveBeenCalledTimes(2)
        expect(mocks.completeSuccessfulExchange).toHaveBeenCalledWith(expect.objectContaining({
            modelExecution: expect.objectContaining({ attempts: 2, primaryAttempted: true, fallback: false }),
        }))
    })
})

describe('deterministic opening experiment runtime', () => {
    it('keeps a Make inbound journey on Make even when the direct Graph flag is enabled', async () => {
        process.env.SALES_AGENT_DIRECT_GRAPH = 'true'
        const parts = [
            { partId: 'a'.repeat(32), blockId: 'a-explain', order: 1, kind: 'text', text: 'כך הספר עובד' },
            { partId: 'b'.repeat(32), blockId: 'a-video', order: 2, kind: 'video', url: 'https://media.test/demo.mp4' },
        ]
        mocks.getLead.mockResolvedValue({ ...lead, isNew: true, stage: 'new' })
        mocks.prepareOpeningRuntime.mockReturnValue({
            eligible: true, expectedStateVersion: 0,
            enrollment: { variantId: 'B', variantRevision: 3, flow: { id: 'B', revision: 3, blocks: [] } },
            result: { action: 'completed', state: { cursor: 2, waitingFor: null }, parts, captures: {}, completed: true },
        })

        const result = await post(inbound({ text: 'אשמח לפרטים' }))

        expect(result.status).toBe(200)
        expect(result.body).toMatchObject({ shouldSend: true, openingSequenceParts: parts })
        expect(mocks.completeSuccessfulExchange).toHaveBeenCalledWith(expect.objectContaining({ deliveryChannel: 'make' }))
        expect(mocks.sendInboundSequenceDirect).not.toHaveBeenCalled()
    })

    it('persists and returns an ordered published journey without model work', async () => {
        const parts = [
            { partId: 'a'.repeat(32), blockId: 'a-explain', order: 1, kind: 'text', text: 'כך הספר עובד' },
            { partId: 'b'.repeat(32), blockId: 'a-photo', order: 2, kind: 'text', text: 'שלחי תמונה של הבן שלך' },
        ]
        mocks.getLead.mockResolvedValue({ ...lead, isNew: true, stage: 'new' })
        mocks.readSalesSettings.mockResolvedValue({
            revision: 8, enabled: true, mode: 'full_sales', openingText: 'legacy',
            openingExperiment: { enabled: true, variants: [] },
        })
        mocks.prepareOpeningRuntime.mockReturnValue({
            eligible: true,
            expectedStateVersion: 0,
            enrollment: { variantId: 'A', variantRevision: 3, flow: { id: 'A', revision: 3, blocks: [] } },
            result: {
                action: 'wait_photo', state: { cursor: 2, waitingFor: 'photo' }, parts,
                captures: {}, approvalRequest: null, completed: false,
            },
        })

        const result = await post(inbound({ text: 'אשמח לפרטים' }))

        expect(result.status).toBe(200)
        expect(result.body).toMatchObject({
            shouldSend: true,
            send: ['כך הספר עובד', 'שלחי תמונה של הבן שלך'],
            sendText: 'כך הספר עובד',
            followUpAt: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }),
            openingSequenceParts: parts,
            openingExperiment: { variantId: 'A', variantRevision: 3, action: 'wait_photo' },
        })
        expect(mocks.completeSuccessfulExchange).toHaveBeenCalledWith(expect.objectContaining({
            exchange: expect.objectContaining({
                followUpAt: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }),
                openingRuntime: expect.objectContaining({
                    expectedStateVersion: 0,
                    enrollment: expect.objectContaining({ variantId: 'A', variantRevision: 3 }),
                    state: { cursor: 2, waitingFor: 'photo' },
                }),
            }),
            outcome: expect.objectContaining({ openingSequenceParts: parts }),
        }))
        expect(mocks.callClaude).not.toHaveBeenCalled()
        expectNoProviderWork()
    })

    it('serializes an audio variable as a voice-note media slot with immutable attribution', async () => {
        const parts = [
            {
                partId: 'a'.repeat(32), blockId: 'a-copy', order: 1, kind: 'text', text: 'שלום נועה',
                variableKey: 'opening_copy', variableVersionId: 'v4',
            },
            {
                partId: 'b'.repeat(32), blockId: 'a-audio', order: 2, kind: 'audio',
                url: 'https://storage.test/signed', caption: 'הסבר', voiceNote: true,
                variableKey: 'voice_intro', variableVersionId: 'v2',
            },
        ]
        mocks.getLead.mockResolvedValue({ ...lead, isNew: true, stage: 'new', name: 'נועה' })
        mocks.readSalesSettings.mockResolvedValue({
            revision: 9, enabled: true, mode: 'opening_only', openingText: 'legacy',
            openingExperiment: { enabled: true, variants: [] },
        })
        mocks.loadOpeningVariableVersions.mockResolvedValue({ 'voice_intro:v2': { id: 'v2' } })
        mocks.prepareOpeningRuntime.mockResolvedValue({
            eligible: true,
            expectedStateVersion: 0,
            enrollment: { variantId: 'A', variantRevision: 4, flow: { id: 'A', revision: 4, blocks: [] } },
            result: { action: 'completed', state: { cursor: 3, waitingFor: null }, parts, captures: {}, completed: true },
        })

        const result = await post(inbound({ text: 'אשמח לפרטים', profileName: 'נועה' }))
        expect(result.status).toBe(200)
        expect(result.body).toMatchObject({
            hasAudio: true,
            sendAudio: 'https://storage.test/signed',
            sendAudioCaption: 'הסבר',
            sendAudioVoiceNote: true,
            openingMediaCount: 1,
            openingMedia1Kind: 'audio',
            openingMedia1VoiceNote: true,
        })
        expect(mocks.prepareOpeningRuntime).toHaveBeenCalledWith(expect.objectContaining({
            variableVersions: { 'voice_intro:v2': { id: 'v2' } },
            signDownload: mocks.signOpeningVariableDownload,
            leadContext: expect.objectContaining({ first_name: 'נועה' }),
        }))
        expect(mocks.completeSuccessfulExchange).toHaveBeenCalledWith(expect.objectContaining({
            outcome: expect.objectContaining({ openingSequenceParts: parts }),
        }))
    })

    it('collapses later copy and the qualification question into one durable closing message after media', async () => {
        const parts = [
            { partId: 'a'.repeat(32), blockId: 'b-intro', order: 1, kind: 'text', text: 'כך זה עובד' },
            { partId: 'b'.repeat(32), blockId: 'b-video', order: 2, kind: 'video', url: 'https://storage.test/demo.mp4', caption: 'דמו' },
            { partId: 'c'.repeat(32), blockId: 'b-image', order: 3, kind: 'image', url: 'https://storage.test/book.jpg', caption: 'ספר פתוח' },
            { partId: 'd'.repeat(32), blockId: 'b-price', order: 4, kind: 'text', text: 'המחיר 990 ₪' },
            { partId: 'e'.repeat(32), blockId: 'b-event', order: 5, kind: 'text', text: 'לאיזה אירוע ומה התאריך?' },
        ]
        mocks.getLead.mockResolvedValue({ ...lead, isNew: true, stage: 'new' })
        mocks.readSalesSettings.mockResolvedValue({
            revision: 10, enabled: true, mode: 'opening_only', openingExperiment: { enabled: true, variants: [] },
        })
        mocks.prepareOpeningRuntime.mockReturnValue({
            eligible: true, expectedStateVersion: 0,
            enrollment: { variantId: 'B', variantRevision: 2, flow: { id: 'B', revision: 2, blocks: [] } },
            result: { action: 'wait_event', state: { cursor: 5, waitingFor: 'event' }, parts, captures: {}, completed: false },
        })

        const result = await post(inbound({ text: 'אשמח לפרטים' }))

        expect(result.status).toBe(200)
        expect(result.body.openingSequenceParts.map(part => part.kind)).toEqual(['text', 'video', 'image', 'text'])
        expect(result.body.openingSequenceParts.map(part => part.order)).toEqual([1, 2, 3, 4])
        expect(result.body.openingAnswerText).toBe('כך זה עובד')
        expect(result.body.openingClosingText).toBe('המחיר 990 ₪\n\nלאיזה אירוע ומה התאריך?')
        expect(result.body.openingClosingId).toBe('d'.repeat(32))
        expect(mocks.completeSuccessfulExchange).toHaveBeenCalledWith(expect.objectContaining({
            outcome: expect.objectContaining({ openingSequenceParts: result.body.openingSequenceParts }),
        }))
    })

    it('accepts the awaited child photo without triggering the generic media handoff', async () => {
        mocks.getLead.mockResolvedValue({
            ...lead,
            openingVariantId: 'A', openingVariantRevision: 3, openingFlow: { id: 'A', blocks: [] },
            openingState: { cursor: 2, waitingFor: 'photo' }, openingStateVersion: 4,
        })
        mocks.readSalesSettings.mockResolvedValue({
            revision: 8, enabled: true, mode: 'opening_only', openingExperiment: { enabled: true, variants: [] },
        })
        mocks.prepareOpeningRuntime.mockReturnValue({
            eligible: true, enrollment: null, expectedStateVersion: 4,
            result: {
                action: 'approval_pending', state: { cursor: 4, waitingFor: 'approval' }, parts: [],
                captures: { childPhotoReceived: true, childPhotoMediaId: 'opaque-media-id' },
                approvalRequest: { templateId: 'bar-mitzvah-v1', mediaId: 'opaque-media-id' }, completed: false,
            },
        })

        const result = await post(inbound({ text: '', messageType: 'image', mediaId: 'opaque-media-id' }))

        expect(result.status).toBe(200)
        expect(result.body).toMatchObject({
            shouldSend: false, noReply: true,
            openingExperiment: { variantId: 'A', action: 'approval_pending' },
        })
        expect(mocks.setHuman).not.toHaveBeenCalled()
        expect(mocks.completeSuccessfulExchange).toHaveBeenCalledWith(expect.objectContaining({
            exchange: expect.objectContaining({
                openingRuntime: expect.objectContaining({
                    expectedStateVersion: 4,
                    captures: expect.objectContaining({ childPhotoReceived: true }),
                    approvalRequest: expect.objectContaining({ templateId: 'bar-mitzvah-v1' }),
                }),
            }),
        }))
        expect(mocks.callClaude).not.toHaveBeenCalled()
    })

    it('hands a completed photo journey to the owner after the fixed acknowledgement', async () => {
        const acknowledgement = 'קיבלתי, תודה 😊 אני מכין לך דוגמה אישית ואחזור אלייך כאן.'
        mocks.getLead.mockResolvedValue({
            ...lead,
            openingVariantId: 'A', openingVariantRevision: 3, openingFlow: { id: 'A', blocks: [] },
            openingState: { cursor: 3, waitingFor: 'photo' }, openingStateVersion: 5,
        })
        mocks.readSalesSettings.mockResolvedValue({
            revision: 9, enabled: true, mode: 'opening_only', openingExperiment: { enabled: true, variants: [] },
        })
        mocks.prepareOpeningRuntime.mockReturnValue({
            eligible: true, enrollment: null, expectedStateVersion: 5,
            result: {
                action: 'completed', state: { cursor: 5, waitingFor: null },
                parts: [{
                    partId: 'f'.repeat(32), blockId: 'a-manual-handoff-v3', order: 1,
                    kind: 'text', text: acknowledgement,
                }],
                captures: { childPhotoReceived: true, childPhotoMediaId: 'opaque-media-id' },
                approvalRequest: null, completed: true,
            },
        })

        const result = await post(inbound({ text: '', messageType: 'image', mediaId: 'opaque-media-id' }))

        expect(result.status).toBe(200)
        expect(result.body).toMatchObject({
            shouldSend: true,
            send: [acknowledgement],
            sendText: acknowledgement,
            stage: 'handoff',
            handoff: true,
            noReply: false,
            openingExperiment: { variantId: 'A', variantRevision: 3, action: 'completed' },
        })
        expect(result.body.notifyOwner).toBeTruthy()
        expect(mocks.completeSuccessfulExchange).toHaveBeenCalledWith(expect.objectContaining({
            exchange: expect.objectContaining({
                parsed: expect.objectContaining({
                    stage: 'handoff',
                    handoff: true,
                    handoffReason: 'התקבלה תמונת ילד — בר מכין את הדוגמה וממשיך ידנית',
                }),
                openingRuntime: expect.objectContaining({
                    expectedStateVersion: 5,
                    captures: expect.objectContaining({ childPhotoReceived: true }),
                    approvalRequest: null,
                    completed: true,
                }),
            }),
        }))
        expect(mocks.callClaude).not.toHaveBeenCalled()
        expectNoProviderWork()
    })
})

describe('owner-controlled opening-only mode', () => {
    it('sends the exact configured opening once with ordered media and does zero model or breaker work', async () => {
        const exactText = 'היי, כיף שכתבת 😊\nצירפתי דוגמאות. לאיזה אירוע ומתי הוא מתקיים?'
        const sequenceParts = [
            { partId: 'text-part-id', order: 1, kind: 'text', text: exactText, mediaKey: null, demoEvidence: false },
            { partId: 'image-part-id', order: 2, kind: 'image', mediaKey: 'cover', url: 'https://media.test/cover.jpg', caption: 'כריכה', demoEvidence: true },
            { partId: 'video-part-id', order: 3, kind: 'video', mediaKey: 'demo', url: 'https://media.test/demo.mp4', caption: 'דמו', demoEvidence: true },
        ]
        mocks.getLead.mockResolvedValue({ ...lead, isNew: true, stage: 'new' })
        mocks.readSalesSettings.mockResolvedValue({
            revision: 2, enabled: true, mode: 'opening_only', openingText: exactText,
            provider: 'anthropic', model: 'claude-haiku-4-5', fallbackModel: 'claude-haiku-4-5',
            businessInstructions: '', activeOpeningIds: ['question_first'], openingMediaSequence: ['cover', 'demo'],
        })
        mocks.listMedia.mockResolvedValue([])
        mocks.mergeMedia.mockReturnValue({
            cover: { kind: 'image', url: 'https://media.test/cover.jpg', caption: 'כריכה' },
            demo: { kind: 'video', url: 'https://media.test/demo.mp4', caption: 'דמו' },
        })
        mocks.buildOpeningOnlyPlan.mockReturnValue({
            eligible: true,
            text: exactText,
            mediaParts: sequenceParts.slice(1),
            sequenceParts,
        })

        const result = await post(inbound({ text: 'אפשר פרטים?' }))

        expect(result.status).toBe(200)
        expect(result.body).toMatchObject({
            shouldSend: true,
            sendText: exactText,
            send: [exactText],
            openingSequenceParts: sequenceParts,
            openingMediaCount: 2,
            followUpAt: null,
            handoff: false,
        })
        expect(mocks.callClaude).not.toHaveBeenCalled()
        expect(mocks.buildSystemPrompt).not.toHaveBeenCalled()
        expectNoProviderWork()
        expect(mocks.completeSuccessfulExchange).toHaveBeenCalledWith(expect.objectContaining({
            exchange: expect.objectContaining({
                parsed: expect.objectContaining({ messages: [exactText], openingMediaKeys: ['cover', 'demo'] }),
            }),
            outcome: expect.objectContaining({ openingSequenceParts: sequenceParts }),
        }))
    })

    it.each([
        ['existing lead', { ...lead, isNew: false }, { state: 'none', hasPriorConversation: false }],
        ['prior conversation', { ...lead, isNew: true }, { state: 'found', hasPriorConversation: true, messageCount: 8 }],
    ])('never answers an %s and completes the inbound event as intentional silence', async (_name, storedLead, prior) => {
        mocks.getLead.mockResolvedValue(storedLead)
        mocks.readPriorConversationContext.mockResolvedValue(prior)
        mocks.readSalesSettings.mockResolvedValue({
            revision: 2, enabled: true, mode: 'opening_only', openingText: 'פתיחה מדויקת',
            provider: 'anthropic', model: 'claude-haiku-4-5', fallbackModel: 'claude-haiku-4-5',
            businessInstructions: '', activeOpeningIds: ['question_first'], openingMediaSequence: [],
        })
        mocks.listMedia.mockResolvedValue([])
        mocks.mergeMedia.mockReturnValue({})

        const result = await post(inbound({ text: 'אפשר להמשיך?' }))

        expect(result.body).toMatchObject({ shouldSend: false, sendText: '', noReply: true, skipped: 'opening-only-existing' })
        expect(mocks.completeInboundEvent).toHaveBeenCalledWith(expect.objectContaining({
            outcome: expect.objectContaining({ noReply: true, handoff: false, skipped: 'opening-only-existing' }),
        }))
        expect(mocks.completeSuccessfulExchange).not.toHaveBeenCalled()
        expect(mocks.callClaude).not.toHaveBeenCalled()
        expectNoProviderWork()
    })

    it('keeps a previously paying customer silent instead of sending the legacy support reply', async () => {
        mocks.getLead.mockResolvedValue({ ...lead, isNew: true, stage: 'new' })
        mocks.findCustomerByPhone.mockResolvedValue({ weddingId: 'existing-order', ownerName: 'לקוח קיים' })
        mocks.readSalesSettings.mockResolvedValue({
            revision: 2, enabled: true, mode: 'opening_only', openingText: 'פתיחה מדויקת',
            provider: 'anthropic', model: 'claude-haiku-4-5', fallbackModel: 'claude-haiku-4-5',
            businessInstructions: '', activeOpeningIds: ['question_first'], openingMediaSequence: [],
        })
        mocks.listMedia.mockResolvedValue([])
        mocks.mergeMedia.mockReturnValue({})

        const result = await post(inbound({ text: 'שאלה על ההזמנה שלי' }))

        expect(result.body).toMatchObject({
            customer: true, shouldSend: false, sendText: '', noReply: true,
            skipped: 'opening-only-customer',
        })
        expect(result.body.send).toEqual([])
        expect(mocks.ownerManageLink).not.toHaveBeenCalled()
        expect(mocks.callClaude).not.toHaveBeenCalled()
        expectNoProviderWork()
    })

    it('fails silent when lead state is unavailable rather than sending an uncontrolled fallback', async () => {
        mocks.getLead.mockRejectedValue(new Error('private-database-error'))
        mocks.readSalesSettings.mockResolvedValue({
            revision: 2, enabled: true, mode: 'opening_only', openingText: 'פתיחה מדויקת',
            provider: 'anthropic', model: 'claude-haiku-4-5', fallbackModel: 'claude-haiku-4-5',
            businessInstructions: '', activeOpeningIds: ['question_first'], openingMediaSequence: [],
        })
        mocks.listMedia.mockResolvedValue([])
        mocks.mergeMedia.mockReturnValue({})

        const result = await post(inbound({ text: 'אפשר פרטים?' }))

        expect(result.body).toMatchObject({
            shouldSend: false, sendText: '', noReply: true, skipped: 'opening-only-state-unavailable',
        })
        expect(result.body.send).toEqual([])
        expect(mocks.callClaude).not.toHaveBeenCalled()
        expectNoProviderWork()
    })
})

describe('conversation-learned decision contract', () => {
    // 1.10: Make routes media only through the openingMedia{n} slot fields
    // (the hasImage branch is gone since 24.8). A model reply with a
    // picture filled none of them, so 31 pictures in 14 days were dropped
    // at the router while the text said "הנה דוגמה". The picture now goes
    // out through slot 1, under the ledger's own outbound id for that part.
    it('routes a mid-conversation picture through Make slot 1 with the image part id', async () => {
        prepareDecisionPath()
        mocks.mergeMedia.mockReturnValue({
            book_bar_mitzvah: { url: 'https://cdn.test/bar.jpg', caption: 'ספר בר מצווה', kind: 'image' },
        })
        mocks.enforceSalesReply.mockImplementation(({ parsed }) => ({ ...parsed, image: 'book_bar_mitzvah', stage: 'offer_sent' }))

        const result = await post(inbound({ text: 'בר מצווה' }))

        expect(result.status).toBe(200)
        expect(result.body).toMatchObject({
            hasImage: true,
            sendImage: 'https://cdn.test/bar.jpg',
            openingMediaCount: 1,
            openingMedia1Kind: 'image',
            openingMedia1Url: 'https://cdn.test/bar.jpg',
            openingMedia1Caption: 'ספר בר מצווה',
            openingMedia1VoiceNote: false,
            openingSequenceParts: [],
        })
        expect(result.body.openingMedia1Id).toMatch(/^[a-z0-9:_-]{8,}$/i)
        expect(result.body.openingMedia1Id).not.toContain('test-phone-token')
        expect(result.body.openingMedia2Kind).toBeUndefined()
    })

    // One bubble: Make's text module runs on a non-empty sendText, so the words travel as the
    // picture's caption and sendText stays empty. The lead record still keeps them as our turn.
    it('sends the first free-book reply as one picture with the words under it', async () => {
        prepareDecisionPath()
        mocks.getLead.mockResolvedValue({ ...lead, isNew: true, stage: 'new' })
        mocks.enforceSalesReply.mockImplementation(({ parsed }) => ({
            ...parsed, messages: ['היי 😊 פותחים כאן: https://app.weddingtales.co.il/start'], stage: 'engaged',
        }))

        const result = await post(inbound({ text: 'ספר ברכות לחתונה' }))

        const url = 'https://app.weddingtales.co.il/first-reply/wedding.jpg'
        const caption = 'היי 😊 פותחים כאן: https://app.weddingtales.co.il/start'
        expect(result.status).toBe(200)
        expect(result.body).toMatchObject({
            shouldSend: true,
            sendText: '',
            openingAnswerText: null,
            hasImage: true,
            sendImage: url,
            sendImageCaption: caption,
            openingMediaCount: 1,
            openingMedia1Kind: 'image',
            openingMedia1Url: url,
            openingMedia1Caption: caption,
        })
        expect(result.body.openingMedia1Id).toMatch(/^[a-z0-9:_-]{8,}$/i)
        const { exchange, outcome } = mocks.completeSuccessfulExchange.mock.calls[0][0]
        expect(exchange.parsed.messages).toEqual([caption])
        expect(exchange.parsed.image).toBe('first_card_wedding')
        expect(outcome.sendText).toBe('')
    })

    // 10.12.2026: someone who presses the ad button again, long after, gets that picture too.
    it('sends the same picture to a returning lead who pressed the ad button again', async () => {
        prepareDecisionPath()
        mocks.getLead.mockResolvedValue({ ...lead, isNew: false, stage: 'engaged', turns: [{ role: 'user', text: 'היי', at: 1 }, { role: 'assistant', text: 'מזל טוב', at: 1 }] })
        mocks.enforceSalesReply.mockImplementation(({ parsed }) => ({
            ...parsed, messages: ['היי 😊 אפשר לפתוח ספר ברכות בחינם ולהתחיל לאסוף ברכות כבר עכשיו, זה לוקח דקה:\nhttps://app.weddingtales.co.il/start\nכשתרצו אותו מודפס בכריכה קשה, כתבו לי.'], stage: 'engaged',
        }))

        const result = await post(inbound({ text: 'שלום! אפשר לקבל מידע נוסף על זה?' }))

        expect(result.status).toBe(200)
        expect(result.body).toMatchObject({ shouldSend: true, sendText: '', openingMediaCount: 1, openingMedia1Kind: 'image' })
        expect(result.body.openingMedia1Url).toMatch(/\/first-reply\/[a-z_]+\.jpg$/)
        expect(result.body.openingMedia1Caption).toContain('ככה זה נראה')
        expect(mocks.completeSuccessfulExchange.mock.calls[0][0].exchange.parsed.image).toMatch(/^first_card_/)
    })

    // 23.12.2026, the owner: the bar mitzvah opening goes out as words, and after them the photos of real books.
    const bookPhotos = [1, 2, 3].map(n => ({ key: `first_card_photo_${n}`, url: `https://files.test/book-${n}.jpg`, kind: 'image' }))
    const mitzvahOpening = 'היי, מזל טוב! 🤍\nלדפדף בספר לדוגמה:\nhttps://app.weddingtales.co.il/w/noam-demo'
    const prepareMitzvahOpening = photos => {
        prepareDecisionPath()
        mocks.listMedia.mockResolvedValue(photos)
        mocks.getLead.mockResolvedValue({ ...lead, isNew: true, stage: 'new', offer: MITZVAH_OFFER })
        mocks.enforceSalesReply.mockImplementation(({ parsed }) => ({
            ...parsed, messages: [mitzvahOpening.replace('https://app.weddingtales.co.il/w/noam-demo', DEMO.link)], stage: 'engaged',
        }))
    }

    it('sends the bar mitzvah opening as words and then the three book photos', async () => {
        prepareMitzvahOpening(bookPhotos)

        const result = await post(inbound({ text: 'ספר ברכות לבר מצווה' }))

        expect(result.status).toBe(200)
        expect(result.body.sendText).toContain('מזל טוב')
        expect(result.body.sendText).toContain(DEMO.link)
        expect(result.body).toMatchObject({
            openingMediaCount: 3,
            openingMedia1Url: 'https://files.test/book-1.jpg',
            openingMedia2Url: 'https://files.test/book-2.jpg',
            openingMedia3Url: 'https://files.test/book-3.jpg',
            openingMedia1Caption: '',
        })
        expect(result.body.openingSequenceParts.map(part => part.kind)).toEqual(['text', 'image', 'image', 'image'])
        const { exchange } = mocks.completeSuccessfulExchange.mock.calls[0][0]
        expect(exchange.parsed.image).toBe('first_card_photo_1')
    })

    // As with the single picture (10.12): the ad button pressed again brings the opening as it was.
    it('sends the book photos again with a repeated opening', async () => {
        prepareMitzvahOpening(bookPhotos)
        mocks.getLead.mockResolvedValue({ ...lead, offer: MITZVAH_OFFER, turns: [{ role: 'user', text: 'היי', at: 1 }], imagesSent: ['first_card_photo_1'] })

        const result = await post(inbound({ text: 'שלום! אפשר לקבל מידע נוסף על זה?' }))

        expect(result.body).toMatchObject({ openingMediaCount: 3 })
    })

    it('keeps the one captioned picture while no book photos were uploaded', async () => {
        prepareMitzvahOpening([])

        const result = await post(inbound({ text: 'ספר ברכות לבר מצווה' }))

        expect(result.body).toMatchObject({ sendText: '', openingMediaCount: 1 })
        expect(result.body.openingMedia1Url).toMatch(/first-reply\/bar_mitzvah_noam\.jpg$/)
    })

    // Live settings add a catalogue picture to a first price or «how» question. Seen with them
    // 8.12: the new first reply must take that place, not stand beside it or lose to it.
    it('goes out instead of the opening picture, not next to it', async () => {
        prepareDecisionPath()
        mocks.getLead.mockResolvedValue({ ...lead, isNew: true, stage: 'new' })
        mocks.decideSalesTurn.mockReturnValue({
            conversationKind: 'sales', intent: 'price', nextBestAction: 'quote_price', openingBundleRequired: true,
            maxMessages: 1, maxChars: 180, maxQuestions: 1, knownFacts: [], forbiddenRepeats: [], modelEligible: false,
        })
        mocks.enforceSalesReply.mockImplementation(({ parsed }) => ({
            ...parsed, messages: ['690 ₪. https://app.weddingtales.co.il/start'], stage: 'engaged',
        }))
        mocks.buildOpeningPlan.mockReturnValue({
            eligible: true, qualificationTarget: null, closingText: '',
            mediaParts: [{ partId: 'opening-part-token', key: 'book_wedding', kind: 'image', url: 'https://cdn.test/wedding.jpg', caption: 'ספר', order: 2 }],
        })

        const result = await post(inbound({ text: 'כמה עולה ספר לחתונה?' }))

        expect(result.body).toMatchObject({
            sendText: '',
            openingMediaCount: 1,
            openingMedia1Url: 'https://app.weddingtales.co.il/first-reply/wedding.jpg',
            openingSequenceParts: [],
        })
        expect(mocks.buildOpeningPlan).not.toHaveBeenCalled()
    })

    it('keeps a later reply with the link as plain text', async () => {
        prepareDecisionPath()
        mocks.enforceSalesReply.mockImplementation(({ parsed }) => ({
            ...parsed, messages: ['פותחים כאן: https://app.weddingtales.co.il/start'],
        }))
        const result = await post(inbound({ text: 'איך מתחילים?' }))
        expect(result.body.sendText).toBe('פותחים כאן: https://app.weddingtales.co.il/start')
        expect(result.body.openingMediaCount).toBe(0)
    })

    it('fills no media slot when the reply has no picture', async () => {
        prepareDecisionPath()
        const result = await post(inbound({ text: 'תודה' }))
        expect(result.status).toBe(200)
        expect(result.body.openingMediaCount).toBe(0)
        expect(result.body.openingMedia1Kind).toBeUndefined()
    })

    it('continues a historical conversation from known facts and never builds a new-lead opening', async () => {
        prepareDecisionPath()
        mocks.getLead.mockResolvedValue({ ...lead, isNew: true })
        mocks.readPriorConversationContext.mockResolvedValue({
            state: 'found', hasPriorConversation: true, eventType: 'בר מצווה', eventDate: '2026-10-20',
            celebrantName: 'יואב', stage: 'qualified', messageCount: 8,
        })

        const result = await post(inbound({ text: 'אפשר להמשיך?' }))

        expect(result.status).toBe(200)
        expect(mocks.decideSalesTurn).toHaveBeenCalledWith(expect.objectContaining({
            lead: expect.objectContaining({
                isNew: false, hasPriorConversation: true, eventType: 'בר מצווה', eventDate: '2026-10-20',
            }),
        }))
        expect(mocks.buildOpeningPlan).toHaveBeenCalledWith(expect.objectContaining({
            lead: expect.objectContaining({ isNew: false, hasPriorConversation: true }),
        }))
        expect(result.body.openingSequenceParts).toEqual([])
    })

    it('suppresses the opening bundle on an unavailable history check but still answers once', async () => {
        prepareDecisionPath()
        mocks.getLead.mockResolvedValue({ ...lead, isNew: true })
        mocks.readPriorConversationContext.mockResolvedValue({ state: 'unknown', hasPriorConversation: true })

        const result = await post(inbound({ text: 'כמה עולה?' }))

        expect(result.status).toBe(200)
        expect(result.body.sendText).toBeTruthy()
        expect(result.body.openingSequenceParts).toEqual([])
        expect(mocks.buildOpeningPlan).toHaveBeenCalledWith(expect.objectContaining({
            lead: expect.objectContaining({ hasPriorConversation: true }),
        }))
    })

    it('allows the opening plan only after history proves the phone has no prior conversation', async () => {
        prepareDecisionPath()
        mocks.getLead.mockResolvedValue({ ...lead, isNew: true })
        mocks.readPriorConversationContext.mockResolvedValue({ state: 'none', hasPriorConversation: false })
        const occurredAt = new Date().toISOString()

        await post(inbound({ text: 'שלום', occurredAt }))

        expect(mocks.readPriorConversationContext).toHaveBeenCalledWith('test-phone-token', {
            occurredAt,
        })
        expect(mocks.buildOpeningPlan).toHaveBeenCalledWith(expect.objectContaining({
            lead: expect.objectContaining({ isNew: true, hasPriorConversation: false }),
        }))
    })

    it.each([
        ['price', 'כמה עולה הספר?', 'answer', 'המודפס עולה ₪950'],
        ['known facts', 'אפשר עוד פרטים?', 'answer_then_qualify', 'המודפס כולל כריכה קשה'],
        ['positive signal', 'וואו זה בדיוק מה שחיפשנו', 'recommend_package', 'המודפס הוא הבחירה המתאימה'],
        ['checkout friction', 'לא הצלחתי להשלים את התשלום', 'diagnose_checkout', 'איפה זה נתקע לך?'],
    ])('persists and sends only the enforced %s result', async (_name, text, nextBestAction, message) => {
        prepareDecisionPath()
        const decision = {
            conversationKind: 'sales', intent: _name, nextBestAction,
            maxMessages: 1, maxChars: 180, maxQuestions: 1,
            knownFacts: ['eventType'], forbiddenRepeats: ['eventType'], modelEligible: true,
        }
        const enforced = {
            malformed: false, messages: [message], stage: nextBestAction === 'diagnose_checkout' ? 'ready_to_pay' : 'engaged',
            handoff: false, image: null, eventType: 'bar_mitzvah', callbackPromised: null, followUpAt: null,
        }
        mocks.getLead.mockResolvedValue({ ...lead, eventType: 'bar_mitzvah' })
        mocks.decideSalesTurn.mockReturnValue(decision)
        mocks.enforceSalesReply.mockReturnValue(enforced)

        const result = await post(inbound({ text }))

        expect(mocks.decideSalesTurn).toHaveBeenCalledWith({
            lead: expect.objectContaining({ eventType: 'bar_mitzvah' }), incomingText: text, isExistingCustomer: false, pausedForHuman: false, todayISO: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        })
        expect(mocks.buildSystemPrompt).toHaveBeenCalledWith(expect.any(Object), expect.any(String), expect.objectContaining({ turnDecision: decision }))
        expect(mocks.enforceSalesReply).toHaveBeenCalledWith(expect.objectContaining({
            parsed: expect.objectContaining({ messages: ['model draft'] }), decision,
            lead: expect.objectContaining({ eventType: 'bar_mitzvah' }), incomingText: text,
        }))
        expect(result.body).toMatchObject({ send: [message], sendText: message, stage: enforced.stage, handoff: false })
        expect(mocks.completeSuccessfulExchange).toHaveBeenCalledWith(expect.objectContaining({
            exchange: expect.objectContaining({ parsed: enforced }),
            outcome: expect.objectContaining({ sendText: message, stage: enforced.stage, handoff: false }),
        }))
    })

    it('closes a clean no without handoff, owner notice, or pre-guard persistence', async () => {
        prepareDecisionPath()
        const decision = {
            conversationKind: 'sales', intent: 'negative_exit', nextBestAction: 'close_lost',
            maxMessages: 1, maxChars: 180, maxQuestions: 1, knownFacts: [], forbiddenRepeats: [], modelEligible: true,
        }
        const enforced = {
            malformed: false, messages: ['תודה שעדכנת, אנחנו כאן אם זה יחזור להיות רלוונטי.'],
            stage: 'closed_lost', handoff: false, handoffReason: null, image: null,
            eventType: null, callbackPromised: null, followUpAt: null,
        }
        mocks.decideSalesTurn.mockReturnValue(decision)
        mocks.enforceSalesReply.mockReturnValue(enforced)

        const result = await post(inbound({ text: 'החלטנו לוותר תודה' }))

        expect(result.body).toMatchObject({ stage: 'closed_lost', handoff: false, notifyOwner: null })
        expect(mocks.setHuman).not.toHaveBeenCalled()
        expect(mocks.completeSuccessfulExchange).toHaveBeenCalledWith(expect.objectContaining({
            exchange: expect.objectContaining({ parsed: enforced }),
            outcome: expect.objectContaining({ stage: 'closed_lost', handoff: false, notifyOwner: null }),
        }))
    })

    it('keeps an active human handoff outside the decision model', async () => {
        mocks.isPausedForHuman.mockReturnValue(true)

        const result = await post(inbound({ text: 'יש עדכון?' }))

        expect(result.body).toMatchObject({ noReply: true, paused: true, handoff: false })
        expect(mocks.decideSalesTurn).not.toHaveBeenCalled()
        expect(mocks.callClaude).not.toHaveBeenCalled()
    })

    // 8.12.2026: a lead wrote eleven messages while paused and none of them was kept.
    it('keeps what a paused lead writes, stamped with the time it was sent', async () => {
        mocks.isPausedForHuman.mockReturnValue(true)
        const occurredAt = new Date(Date.now() - 5000).toISOString()

        await post(inbound({ text: 'יש עדכון?', occurredAt }))

        expect(mocks.recordInboundOnly).toHaveBeenCalledWith('test-phone-token', { text: 'יש עדכון?', messageType: 'text', providerType: 'text', atMs: Date.parse(occurredAt) })
    })

    it('stays silent for a paused lead even when the message cannot be saved', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        mocks.isPausedForHuman.mockReturnValue(true)
        mocks.recordInboundOnly.mockRejectedValue(new Error('down'))

        const result = await post(inbound({ messageType: 'audio' }))

        expect(result.status).toBe(200)
        expect(result.body).toMatchObject({ noReply: true, paused: true, sendText: '' })
    })

    // A customer from before the bot has a lead document only because the
    // bot muted them once. After the mute they are neither new nor
    // closed_won, and were sold to.
    it('does not sell to a returning customer once the pause has expired', async () => {
        prepareDecisionPath()
        mocks.getLead.mockResolvedValue({ ...lead, isNew: false, stage: undefined })
        mocks.findCustomerByPhone.mockResolvedValue({ weddingId: 'test-wedding', ownerName: 'לקוח בדיקה' })

        const result = await post(inbound({ text: 'אפשר לשנות את התאריך?' }))

        expect(result.body).toMatchObject({ customer: true, handoff: true })
        expect(mocks.decideSalesTurn).not.toHaveBeenCalled()
        expect(mocks.callClaude).not.toHaveBeenCalled()
    })

    it('keeps an existing customer outside the decision model', async () => {
        mocks.getLead.mockResolvedValue({ ...lead, isNew: true })
        mocks.findCustomerByPhone.mockResolvedValue({ weddingId: 'test-wedding', ownerName: 'לקוח בדיקה' })

        const result = await post(inbound({ text: 'צריך עזרה בספר שכבר קניתי' }))

        expect(result.body).toMatchObject({ customer: true, handoff: true })
        expect(mocks.decideSalesTurn).not.toHaveBeenCalled()
        expect(mocks.callClaude).not.toHaveBeenCalled()
    })
})

afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
})

// Every WhatsApp send module in the live Make scenario is filtered on
// `shouldSend` being literally true. A reply without the field is built,
// stored as answered, and never leaves. That was the state on 25.11:
// only the opening journeys set it.
describe('Make send gate', () => {
    const makeSendsText = body => body.shouldSend === true && String(body.sendText || '').trim().length > 0
    const makePingsOwner = body => body.shouldSend === true && body.handoff === true && !!body.notifyOwner

    it('opens for an ordinary model reply', async () => {
        prepareDecisionPath()

        const result = await post(inbound({ text: 'כמה עולה?' }))

        expect(result.body.sendText).toBe('model draft')
        expect(makeSendsText(result.body)).toBe(true)
    })

    it('opens for the reply and the owner ping when the model hands the conversation over', async () => {
        prepareDecisionPath()
        mocks.parseAgentJson.mockReturnValue({
            malformed: false, messages: ['בודק וחוזר אליך'], stage: 'handoff', handoff: true,
            handoffReason: 'שאלה', image: null, eventType: null, callbackPromised: null, followUpAt: null,
        })

        const result = await post(inbound({ text: 'אפשר חשבונית?' }))

        expect(makeSendsText(result.body)).toBe(true)
        expect(makePingsOwner(result.body)).toBe(true)
    })

    it('stays shut and records noReply when the policy decides on silence', async () => {
        prepareDecisionPath()
        mocks.enforceSalesReply.mockImplementation(({ parsed }) => ({
            ...parsed, messages: [], handoff: false, noReply: true,
        }))

        const result = await post(inbound({ text: 'תודה' }))

        expect(result.body).toMatchObject({ shouldSend: false, sendText: '', noReply: true })
        // Without noReply the real commit rejects an empty outcome with a
        // 503, and three of those in a row switch the Make scenario off.
        expect(mocks.completeSuccessfulExchange).toHaveBeenCalledWith(expect.objectContaining({
            outcome: expect.objectContaining({ noReply: true, shouldSend: false }),
        }))
    })

    it('opens for the answer to an owner command', async () => {
        mocks.parseOwnerCommand.mockReturnValue({ action: 'pause', phone: '' })

        const result = await post(inbound({ phone: 'owner-token', text: 'שקט' }))

        expect(result.body.skipped).toBe('owner-command')
        expect(makeSendsText(result.body)).toBe(true)
    })

    it('opens for the line to an existing customer and the owner ping', async () => {
        mocks.getLead.mockResolvedValue({ ...lead, isNew: true })
        mocks.findCustomerByPhone.mockResolvedValue({ weddingId: 'test-wedding', ownerName: 'לקוח בדיקה' })

        const result = await post(inbound({ text: 'צריך עזרה בספר שכבר קניתי' }))

        expect(makeSendsText(result.body)).toBe(true)
        expect(makePingsOwner(result.body)).toBe(true)
    })

    it('opens for the acknowledgement of an attachment and the owner ping', async () => {
        const result = await post(inbound({ messageType: 'image' }))

        expect(makeSendsText(result.body)).toBe(true)
        expect(makePingsOwner(result.body)).toBe(true)
    })

    it('opens for the fallback line and the owner ping when the lead cannot be read', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        mocks.getLead.mockRejectedValue(new Error('database unavailable'))

        const result = await post(inbound({ text: 'כמה עולה?' }))

        expect(makeSendsText(result.body)).toBe(true)
        expect(makePingsOwner(result.body)).toBe(true)
    })
})

describe('customer inbox hook', () => {
    const handed = () => mocks.scheduleCustomerCapture.mock.calls.map(call => call[0])

    it('hands a claimed message to the inbox under its claim id', async () => {
        prepareDecisionPath()

        await post(inbound({ text: 'אפשר לשנות תאריך?' }))

        expect(handed()).toEqual([expect.objectContaining({
            eventId: expect.stringMatching(/^meta-inbound-[a-f0-9]{64}$/),
            phone: 'test-phone-token',
            body: expect.objectContaining({ text: 'אפשר לשנות תאריך?', messageType: 'text' }),
        })])
    })

    it('hands it over while the conversation is paused for Lord', async () => {
        mocks.isPausedForHuman.mockReturnValue(true)

        await post(inbound({ text: 'עוד משהו' }))

        expect(handed()).toHaveLength(1)
    })

    it('hands over a message that is too old to be answered', async () => {
        await post(inbound({ text: 'הודעה ישנה', occurredAt: '2026-10-17T20:10:00.000Z' }))

        expect(handed()).toHaveLength(1)
    })

    it('keeps the owner phone out', async () => {
        await post(inbound({ phone: 'owner-token', text: 'דוח' }))

        expect(handed()).toEqual([])
    })

    it('keeps the echo of an outgoing message out', async () => {
        await post(inbound({ text: 'תשובה שלי', from: 'business-token', businessPhone: 'business-token', to: 'test-phone-token' }))

        expect(handed()).toEqual([])
    })

    it('keeps a repeated delivery out', async () => {
        mocks.claimInboundEvent.mockResolvedValue({ action: 'cached' })

        await post(inbound({ text: 'שוב' }))

        expect(handed()).toEqual([])
    })
})

describe('stopping the customer follow-ups', () => {
    it('confirms and stops when a customer answers הסר, even while the chat is Lord\'s', async () => {
        mocks.optOutCustomer.mockResolvedValue(1)
        mocks.isPausedForHuman.mockReturnValue(true)

        const result = await post(inbound({ text: 'הסר' }))

        expect(mocks.optOutCustomer).toHaveBeenCalledWith('test-phone-token')
        expect(result.body).toMatchObject({ shouldSend: true, skipped: 'customer-opt-out' })
        expect(result.body.sendText).toContain('לא נשלח')
        expect(mocks.callClaude).not.toHaveBeenCalled()
    })

    it('treats the word from somebody who is not a customer as an ordinary message', async () => {
        prepareDecisionPath()
        mocks.optOutCustomer.mockResolvedValue(0)

        await post(inbound({ text: 'הסר' }))

        expect(mocks.decideSalesTurn).toHaveBeenCalled()
    })

    it('does not react to the word inside a sentence', async () => {
        prepareDecisionPath()

        await post(inbound({ text: 'איך אני מסיר תמונה? הסר לי אותה' }))

        expect(mocks.optOutCustomer).not.toHaveBeenCalled()
    })

    it('carries on with the reply when the stop cannot be saved', async () => {
        prepareDecisionPath()
        vi.spyOn(console, 'error').mockImplementation(() => {})
        mocks.optOutCustomer.mockRejectedValue(new Error('database unavailable'))

        const result = await post(inbound({ text: 'הסר' }))

        expect(result.status).toBe(200)
        expect(mocks.decideSalesTurn).toHaveBeenCalled()
    })
})

describe('inbound event duplicate fencing', () => {
    it('uses the original Meta message identity for both Make wrapper retries', async () => {
        prepareDecisionPath()
        const originalMetaMessage = 'wamid.same-message-through-two-wrappers'
        const first = inbound({ eventId: 'make-wrapper-a', providerMessageId: originalMetaMessage, text: 'שלום' })
        const replay = inbound({ eventId: 'make-wrapper-b', providerMessageId: originalMetaMessage, text: 'שלום' })
        mocks.claimInboundEvent
            .mockResolvedValueOnce({ action: 'process', claimToken: 'claim-token', claimGeneration: 1 })
            .mockResolvedValueOnce({ action: 'cached', outcome: { sendText: 'private prior answer', handoff: false } })

        await post(first)
        const second = await post(replay)

        const [firstClaim, secondClaim] = mocks.claimInboundEvent.mock.calls.map(([input]) => input)
        expect(firstClaim).toMatchObject({
            wrapperEventId: 'make-wrapper-a', providerMessageId: originalMetaMessage,
            providerAccountId: 'phone-number-id-token', providerChannel: 'meta_whatsapp',
        })
        expect(secondClaim).toMatchObject({
            wrapperEventId: 'make-wrapper-b', providerMessageId: originalMetaMessage,
            providerAccountId: 'phone-number-id-token', providerChannel: 'meta_whatsapp',
        })
        expect(secondClaim.eventId).toBe(firstClaim.eventId)
        expectEmptyDeliveryEnvelope(second.body, { ok: true, duplicate: true })
        expect(mocks.callClaude).toHaveBeenCalledTimes(1)
    })

    it('blocks delivery when Make omits the original Meta provider identity', async () => {
        const result = await post(inbound({
            providerMessageId: '', providerAccountId: '', providerChannel: '', text: 'שלום',
        }))

        expect(result.status).toBe(200)
        expectEmptyDeliveryEnvelope(result.body, {
            ok: true, noReply: true, skipped: 'missing-provider-identity',
        })
        expect(mocks.claimInboundEvent).not.toHaveBeenCalled()
        expect(mocks.getLead).not.toHaveBeenCalled()
        expect(mocks.sendInboundSequenceDirect).not.toHaveBeenCalled()
        expectNoProviderWork()
    })

    it.each(['2026-10-17T20:14:59.000Z', 1792268099, 1792268099000, '1792268099', '1792268099000'])('durably suppresses stale timestamp %j before lead or provider work', async occurredAt => {
        vi.useFakeTimers()
        vi.setSystemTime(new Date('2026-10-17T20:30:00.000Z'))

        const result = await post(inbound({
            text: 'stale private fixture',
            occurredAt,
        }))

        expect(result.status).toBe(200)
        expectEmptyDeliveryEnvelope(result.body, {
            ok: true, handoff: false, noReply: true, skipped: 'stale-inbound',
        })
        expect(mocks.completeInboundEvent).toHaveBeenCalledWith(expect.objectContaining({
            eventId: expect.any(String),
            claimToken: 'claim-token',
            outcome: expect.objectContaining({
                sendText: '', handoff: false, noReply: true, skipped: 'stale-inbound',
            }),
        }))
        expect(mocks.sendInboundSequenceDirect).not.toHaveBeenCalled()
        expect(mocks.listMedia).not.toHaveBeenCalled()
        expect(mocks.prepareBirthdayRuntime).not.toHaveBeenCalled()
        expect(mocks.callClaude).not.toHaveBeenCalled()
        expectNoProviderWork()
    })

    it.each(['2026-10-17T20:15:00.000Z', 1792268100, 1792268100000, '1792268100', '1792268100000'])('processes boundary timestamp %j instead of classifying it as stale', async occurredAt => {
        vi.useFakeTimers()
        vi.setSystemTime(new Date('2026-10-17T20:30:00.000Z'))

        const result = await post(inbound({
            text: '',
            messageType: 'image',
            occurredAt,
        }))

        expect(result.status).toBe(200)
        expect(result.body).toMatchObject({ stage: 'handoff', handoff: true })
        expect(result.body.skipped).toBeUndefined()
        expect(mocks.getLead).toHaveBeenCalledTimes(1)
        expect(mocks.recordMediaHandoff).toHaveBeenCalledTimes(1)
    })

    it.each(['2026-10-17T20:10:00.000Z', 1792267800, 1792267800000, '1792267800', '1792267800000'])('keeps a replay of completed stale timestamp %j silent', async occurredAt => {
        vi.useFakeTimers()
        vi.setSystemTime(new Date('2026-10-17T20:30:00.000Z'))
        const body = inbound({ text: 'stale replay fixture', occurredAt })

        const first = await post(body)
        mocks.claimInboundEvent.mockResolvedValueOnce({
            action: 'cached',
            outcome: { sendText: '', handoff: false, noReply: true, skipped: 'stale-inbound' },
        })
        const duplicate = await post(body)

        expect(first.body).toMatchObject({ shouldSend: false, noReply: true, skipped: 'stale-inbound' })
        expectEmptyDeliveryEnvelope(duplicate.body, { ok: true, duplicate: true, handoff: false })
        expect(mocks.completeInboundEvent).toHaveBeenCalledTimes(1)
        expect(mocks.callClaude).not.toHaveBeenCalled()
        expectNoProviderWork()
    })

    it.each([
        ['missing timestamp', undefined, 'invalid-inbound-timestamp'],
        ['invalid timestamp', 'not-a-provider-time', 'invalid-inbound-timestamp'],
        ['future timestamp', '2026-10-17T20:31:00.000Z', 'future-inbound-timestamp'],
    ])('durably blocks a %s before lead or provider work', async (_label, occurredAt, skipped) => {
        vi.useFakeTimers()
        vi.setSystemTime(new Date('2026-10-17T20:30:00.000Z'))

        const result = await post(inbound({ occurredAt }))

        expect(result.status).toBe(200)
        expectEmptyDeliveryEnvelope(result.body, {
            ok: true, handoff: false, noReply: true, skipped,
        })
        expect(mocks.getLead).not.toHaveBeenCalled()
        expect(mocks.callClaude).not.toHaveBeenCalled()
        expectNoProviderWork()
    })

    it('keeps a replay of a pre-cutover event silent', async () => {
        vi.useFakeTimers()
        vi.setSystemTime(new Date('2026-10-17T20:30:00.000Z'))
        const body = inbound({ eventId: 'pre-cutover-event', occurredAt: '2026-10-17T20:04:59.999Z' })

        const first = await post(body)
        mocks.claimInboundEvent.mockResolvedValueOnce({
            action: 'cached',
            outcome: { sendText: '', handoff: false, noReply: true, skipped: 'pre-cutover-inbound' },
        })
        const replay = await post(body)

        expect(first.body).toMatchObject({ shouldSend: false, noReply: true, skipped: 'pre-cutover-inbound' })
        expectEmptyDeliveryEnvelope(replay.body, { ok: true, duplicate: true })
        expect(mocks.completeInboundEvent).toHaveBeenCalledTimes(1)
        expectNoProviderWork()
    })

    it('records one privacy-safe inbound heartbeat on the existing authenticated request path', async () => {
        mocks.claimInboundEvent.mockResolvedValue({ action: 'cached', outcome: { sendText: '', handoff: false } })

        const result = await post(inbound({ text: 'heartbeat fixture text that must not be stored' }))

        expect(result.status).toBe(200)
        expect(mocks.recordInboundHeartbeat).toHaveBeenCalledTimes(1)
        expect(mocks.recordInboundHeartbeat).toHaveBeenCalledWith({ receivedAtMs: expect.any(Number) })
        expect(JSON.stringify(mocks.recordInboundHeartbeat.mock.calls)).not.toContain('heartbeat fixture text')
    })

    it('bounds a stalled heartbeat and still returns a duplicate without model or send work', async () => {
        vi.useFakeTimers()
        mocks.recordInboundHeartbeat.mockReturnValue(new Promise(() => {}))
        mocks.claimInboundEvent.mockResolvedValue({ action: 'cached', outcome: { sendText: '', handoff: false } })
        const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
        let settled = false

        const pending = post(inbound({ text: 'stalled heartbeat private fixture' })).then(result => {
            settled = true
            return result
        })
        await vi.advanceTimersByTimeAsync(INBOUND_HEARTBEAT_BUDGET_MS - 1)

        expect(settled).toBe(false)
        expect(mocks.claimInboundEvent).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(1)

        const result = await pending
        expect(result.status).toBe(200)
        expectEmptyDeliveryEnvelope(result.body, { ok: true, duplicate: true, handoff: false })
        expect(mocks.claimInboundEvent).toHaveBeenCalledTimes(1)
        expect(mocks.completeInboundEvent).not.toHaveBeenCalled()
        expect(mocks.callClaude).not.toHaveBeenCalled()
        expectNoProviderWork()
        expect(warned).toHaveBeenCalledWith('[sales-agent] inbound heartbeat timed out')
        expect(JSON.stringify(warned.mock.calls)).not.toContain('private fixture')
    })

    it('returns a completed duplicate as a no-send envelope without calling Claude', async () => {
        mocks.claimInboundEvent.mockResolvedValue({ action: 'cached', outcome: { sendText: '', handoff: false, noReply: true, skipped: 'own-echo' } })

        const result = await post(inbound({ text: 'שלום' }))

        expect(result.status).toBe(200)
        expectEmptyDeliveryEnvelope(result.body, { ok: true, duplicate: true, handoff: false })
        expect(mocks.callClaude).not.toHaveBeenCalled()
        expect(mocks.recordMediaSent).not.toHaveBeenCalled()
        expect(mocks.compactLeadBestEffort).not.toHaveBeenCalled()
        expect(mocks.loadOpeningVariableVersions).not.toHaveBeenCalled()
        expect(mocks.signOpeningVariableDownload).not.toHaveBeenCalled()
        expectNoProviderWork()
    })

    it('returns an in-flight duplicate as a no-send envelope without calling Claude', async () => {
        mocks.claimInboundEvent.mockResolvedValue({ action: 'busy' })

        const result = await post(inbound({ text: 'שלום' }))

        expect(result.status).toBe(202)
        expectEmptyDeliveryEnvelope(result.body, { ok: true, duplicate: true, processing: true })
        expect(mocks.callClaude).not.toHaveBeenCalled()
        expectNoProviderWork()
    })

    it('keeps a duplicate safe fallback cached but never sends it again', async () => {
        const safeFallback = 'קיבלתי את ההודעה שלך. מישהו מהצוות יחזור אליך בהקדם.'
        mocks.claimInboundEvent.mockResolvedValue({ action: 'cached', outcome: { sendText: safeFallback, handoff: true } })

        const result = await post(inbound({ text: 'שלום' }))

        expectEmptyDeliveryEnvelope(result.body, { ok: true, duplicate: true, handoff: false })
        expect(mocks.callClaude).not.toHaveBeenCalled()
        expectNoProviderWork()
    })
})

describe('Anthropic outage handling', () => {
    it('uses a durable catalog reply instead of a human handoff when no provider key exists', async () => {
        prepareModelPath()
        delete process.env.ANTHROPIC_API_KEY
        delete process.env.OPENAI_API_KEY

        const result = await post(inbound({ text: 'כמה עולה הספר?' }))

        expect(result.body).toMatchObject({ send: ['המחירים מתחילים ב-₪690.'], handoff: false, stage: 'engaged' })
        expect(mocks.buildDeterministicSalesReply).toHaveBeenCalledWith(expect.objectContaining({
            incomingText: 'כמה עולה הספר?', lead,
        }))
        expect(mocks.callClaude).not.toHaveBeenCalled()
        expect(mocks.acquireProviderCircuit).not.toHaveBeenCalled()
        expect(mocks.completeSuccessfulExchange).toHaveBeenCalledTimes(1)
        expect(mocks.completeProviderFallback).not.toHaveBeenCalled()
    })

    const deterministicFallback = 'המחירים מתחילים ב-₪690.'

    function prepareModelPath() {
        mocks.listMedia.mockResolvedValue([])
        mocks.mergeMedia.mockReturnValue({})
        mocks.performanceNote.mockReturnValue(null)
        mocks.creditPendingMedia.mockResolvedValue(undefined)
        mocks.buildSystemPrompt.mockReturnValue('system')
        mocks.toApiMessages.mockReturnValue([])
        mocks.priceDodged.mockReturnValue(false)
        mocks.mediaGuard.mockReturnValue(null)
        mocks.saveExchange.mockResolvedValue(undefined)
    }

    it('records what the model call says about Claude, whether it answered or not', async () => {
        prepareDecisionPath()
        const covered = { text: 'valid', usage: null, model: 'gpt-4.1-mini', provider: 'openai', fallbackFrom: 'anthropic', fallbackError: 'low_credit' }
        mocks.callClaude.mockResolvedValueOnce(covered)

        await post(inbound({ text: 'צריך מחיר' }))
        expect(mocks.noteClaudeOutcome).toHaveBeenCalledWith(covered)

        const failure = Object.assign(new Error('anthropic timeout'), { provider: 'anthropic', errorCode: 'timeout', providerStarted: true })
        mocks.callClaude.mockRejectedValueOnce(failure)

        await post(inbound({ text: 'ומה עוד', providerMessageId: 'wamid.second', eventId: 'second-event' }))
        expect(mocks.noteClaudeOutcome).toHaveBeenCalledWith(failure)
    })

    it('completes an open-breaker claim with a deterministic catalog reply and makes no model call', async () => {
        prepareModelPath()
        mocks.acquireProviderCircuit.mockResolvedValue({ allow: false, mode: 'open' })

        const result = await post(inbound({ text: 'צריך מחיר' }))

        expect(result.body).toMatchObject({ sendText: deterministicFallback, handoff: false, stage: 'engaged' })
        expect(mocks.completeSuccessfulExchange).toHaveBeenCalledTimes(1)
        expect(mocks.completeProviderFallback).not.toHaveBeenCalled()
        expect(result.body.notifyOwner).toBeNull()
        expect(mocks.callClaude).not.toHaveBeenCalled()
    })

    it('uses the POST-entry deadline before breaker acquire when preparation consumes the model budget', async () => {
        prepareModelPath()
        const startedAtMs = Date.parse('2026-10-17T20:30:00.000Z')
        let ticks = 0
        vi.spyOn(Date, 'now').mockImplementation(() => ticks++ === 0 ? startedAtMs : startedAtMs + 21_000)

        const result = await post(inbound({ text: 'צריך מחיר', occurredAt: new Date(startedAtMs).toISOString() }))

        expect(result.body).toMatchObject({ sendText: deterministicFallback, handoff: false })
        expect(mocks.acquireProviderCircuit).not.toHaveBeenCalled()
        expect(mocks.callClaude).not.toHaveBeenCalled()
    })

    it.each([
        [Object.assign(new Error('timed out'), { name: 'AbortError' }), 'timeout'],
        [new Error('anthropic 429: busy'), 'rate_limit'],
        [new Error('anthropic 400: credit_balance exhausted'), 'low_credit'],
    ])('records a normalized %s provider failure before using the catalog reply', async (error, code) => {
        prepareModelPath()
        mocks.callClaude.mockRejectedValue(error)
        vi.spyOn(console, 'error').mockImplementation(() => {})

        const result = await post(inbound({ text: 'צריך מחיר' }))

        expect(result.body).toMatchObject({ sendText: deterministicFallback, handoff: false })
        expect(mocks.recordProviderFailure).toHaveBeenCalledWith(expect.objectContaining({
            provider: 'anthropic', model: 'claude-haiku-4-5', errorCode: code,
            probeId: null, deadlineAtMs: expect.any(Number),
        }))
        expect(console.error).toHaveBeenCalledWith('[sales-agent] model provider failure', code)
        expect(mocks.completeSuccessfulExchange).toHaveBeenCalledTimes(1)
        expect(mocks.completeProviderFallback).not.toHaveBeenCalled()
    })

    it('counts two malformed model responses as one invalid-json failure and uses the catalog reply', async () => {
        prepareModelPath()
        mocks.callClaude.mockResolvedValue({ text: 'not json', usage: null, model: 'test' })
        mocks.parseAgentJson.mockReturnValue({ malformed: true, messages: [], handoff: true })
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        vi.spyOn(console, 'error').mockImplementation(() => {})

        const result = await post(inbound({ text: 'צריך מחיר' }))

        expect(result.body).toMatchObject({ sendText: deterministicFallback, handoff: false })
        expect(mocks.callClaude).toHaveBeenCalledTimes(2)
        const [firstCall, secondCall] = mocks.callClaude.mock.calls
        expect(firstCall[0].deadlineAtMs).toBe(secondCall[0].deadlineAtMs)
        expect(firstCall[0].deadlineAtMs - Date.now()).toBeLessThanOrEqual(20_000)
        expect(mocks.recordProviderFailure).toHaveBeenCalledWith(expect.objectContaining({
            errorCode: 'invalid_json', probeId: null, deadlineAtMs: expect.any(Number),
        }))
    })

    it('counts a malformed first response when repair expires before fetch and never releases its probe', async () => {
        prepareModelPath()
        const prefetchDeadline = Object.assign(new Error('provider deadline exhausted'), { providerStarted: false })
        mocks.callClaude
            .mockResolvedValueOnce({ text: 'not json', usage: null, model: 'test' })
            .mockRejectedValueOnce(prefetchDeadline)
        mocks.parseAgentJson.mockReturnValue({ malformed: true, messages: [], handoff: true })
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        vi.spyOn(console, 'error').mockImplementation(() => {})

        const first = await post(inbound({ text: 'צריך מחיר' }))

        expect(first.body).toMatchObject({ sendText: deterministicFallback, handoff: false })
        expect(mocks.recordProviderFailure).toHaveBeenCalledTimes(1)
        expect(mocks.recordProviderFailure).toHaveBeenCalledWith(expect.objectContaining({
            errorCode: 'invalid_json', probeId: null, deadlineAtMs: expect.any(Number),
        }))
        expect(mocks.releaseProviderProbe).not.toHaveBeenCalled()
        expect(mocks.completeSuccessfulExchange).toHaveBeenCalledTimes(1)

        mocks.claimInboundEvent.mockResolvedValueOnce({ action: 'cached', outcome: { sendText: deterministicFallback, handoff: false } })
        const duplicate = await post(inbound({ text: 'צריך מחיר' }))
        expect(duplicate.body).toMatchObject({ duplicate: true, shouldSend: false, sendText: '', handoff: false })
        expect(mocks.callClaude).toHaveBeenCalledTimes(2)
        expect(mocks.completeSuccessfulExchange).toHaveBeenCalledTimes(1)
    })

    it('counts an unknown-model sequence whose recursive fallback expires before fetch', async () => {
        prepareModelPath()
        const recursiveDeadline = Object.assign(new Error('anthropic timeout: provider deadline exhausted'), { providerStarted: true })
        mocks.callClaude.mockRejectedValue(recursiveDeadline)
        vi.spyOn(console, 'error').mockImplementation(() => {})

        const first = await post(inbound({ text: 'צריך מחיר' }))

        expect(first.body).toMatchObject({ sendText: deterministicFallback, handoff: false })
        expect(mocks.recordProviderFailure).toHaveBeenCalledTimes(1)
        expect(mocks.recordProviderFailure).toHaveBeenCalledWith(expect.objectContaining({
            errorCode: 'timeout', probeId: null, deadlineAtMs: expect.any(Number),
        }))
        expect(mocks.releaseProviderProbe).not.toHaveBeenCalled()
        expect(mocks.completeSuccessfulExchange).toHaveBeenCalledTimes(1)

        mocks.claimInboundEvent.mockResolvedValueOnce({ action: 'cached', outcome: { sendText: deterministicFallback, handoff: false } })
        const duplicate = await post(inbound({ text: 'צריך מחיר' }))
        expect(duplicate.body).toMatchObject({ duplicate: true, shouldSend: false, sendText: '', handoff: false })
        expect(mocks.callClaude).toHaveBeenCalledTimes(1)
        expect(mocks.completeSuccessfulExchange).toHaveBeenCalledTimes(1)
    })

    it('releases a genuinely zero-fetch sequence without incrementing provider failures', async () => {
        prepareModelPath()
        const prefetchDeadline = Object.assign(new Error('provider deadline exhausted'), { providerStarted: false })
        mocks.acquireProviderCircuit.mockResolvedValue({ allow: true, mode: 'half-open', probeId: 'probe-token' })
        mocks.callClaude.mockRejectedValue(prefetchDeadline)

        const first = await post(inbound({ text: 'צריך מחיר' }))

        expect(first.body).toMatchObject({ sendText: deterministicFallback, handoff: false })
        expect(mocks.releaseProviderProbe).toHaveBeenCalledTimes(1)
        expect(mocks.releaseProviderProbe).toHaveBeenCalledWith(expect.objectContaining({
            probeId: 'probe-token', deadlineAtMs: expect.any(Number),
        }))
        expect(mocks.recordProviderFailure).not.toHaveBeenCalled()
        expect(mocks.completeSuccessfulExchange).toHaveBeenCalledTimes(1)

        mocks.claimInboundEvent.mockResolvedValueOnce({ action: 'cached', outcome: { sendText: deterministicFallback, handoff: false } })
        const duplicate = await post(inbound({ text: 'צריך מחיר' }))
        expect(duplicate.body).toMatchObject({ duplicate: true, shouldSend: false, sendText: '', handoff: false })
        expect(mocks.callClaude).toHaveBeenCalledTimes(1)
        expect(mocks.completeSuccessfulExchange).toHaveBeenCalledTimes(1)
    })

    it('releases a half-open probe when the API key is missing before fetch, then keeps the duplicate silent', async () => {
        prepareModelPath()
        const missingKey = Object.assign(new Error('anthropic provider unavailable'), {
            providerStarted: false,
            errorCode: 'provider_error',
        })
        mocks.acquireProviderCircuit.mockResolvedValue({ allow: true, mode: 'half-open', probeId: 'missing-key-probe' })
        mocks.callClaude.mockRejectedValue(missingKey)

        const first = await post(inbound({ text: 'צריך מחיר' }))

        expect(first.body).toMatchObject({ sendText: deterministicFallback, stage: 'engaged', handoff: false })
        expect(mocks.releaseProviderProbe).toHaveBeenCalledTimes(1)
        expect(mocks.releaseProviderProbe).toHaveBeenCalledWith(expect.objectContaining({
            probeId: 'missing-key-probe', deadlineAtMs: expect.any(Number),
        }))
        expect(mocks.recordProviderFailure).not.toHaveBeenCalled()
        expect(mocks.recordProviderSuccess).not.toHaveBeenCalled()
        expect(mocks.completeSuccessfulExchange).toHaveBeenCalledTimes(1)
        expect(mocks.completeProviderFallback).not.toHaveBeenCalled()

        mocks.claimInboundEvent.mockResolvedValueOnce({ action: 'cached', outcome: { sendText: deterministicFallback, handoff: false } })
        const duplicate = await post(inbound({ text: 'צריך מחיר' }))

        expect(duplicate.body).toMatchObject({ duplicate: true, shouldSend: false, sendText: '', handoff: false })
        expect(mocks.callClaude).toHaveBeenCalledTimes(1)
        expect(mocks.releaseProviderProbe).toHaveBeenCalledTimes(1)
        expect(mocks.completeSuccessfulExchange).toHaveBeenCalledTimes(1)
    })

    it('resets the breaker only after a valid model result', async () => {
        prepareModelPath()
        mocks.callClaude.mockResolvedValue({ text: 'valid', usage: null, model: 'test' })
        mocks.parseAgentJson.mockReturnValue({
            malformed: false, messages: ['שלום'], stage: 'engaged', handoff: false,
            image: null, eventType: null, callbackPromised: null, followUpAt: null,
        })

        await post(inbound({ text: 'שלום' }))

        expect(mocks.buildSystemPrompt).toHaveBeenCalledWith(expect.any(Object), expect.any(String), expect.objectContaining({
            businessInstructions: 'תשאל שאלה אחת', activeOpeningIds: ['question_first'],
        }))
        expect(mocks.callClaude).toHaveBeenCalledWith(expect.objectContaining({
            provider: 'anthropic', model: 'claude-haiku-4-5',
        }))
        expect(mocks.recordProviderSuccess).toHaveBeenCalledTimes(1)
        expect(mocks.recordProviderFailure).not.toHaveBeenCalled()
        expect(mocks.completeSuccessfulExchange).toHaveBeenCalledTimes(1)
        expect(mocks.compactLeadBestEffort).toHaveBeenCalledWith('test-phone-token')
    })

    it('completes an intentionally silent event while the bot is disabled', async () => {
        prepareModelPath()
        mocks.readSalesSettings.mockResolvedValue({
            revision: 2, enabled: false, provider: 'auto', model: 'claude-sonnet-4-5',
            businessInstructions: '', activeOpeningIds: ['question_first'], openingMediaSequence: [],
        })

        const result = await post(inbound({ text: 'שלום' }))

        expect(result.body).toMatchObject({ ok: true, shouldSend: false, noReply: true, skipped: 'agent-disabled' })
        expect(mocks.completeInboundEvent).toHaveBeenCalledWith(expect.objectContaining({
            outcome: expect.objectContaining({ noReply: true, skipped: 'agent-disabled' }),
        }))
        expect(mocks.callClaude).not.toHaveBeenCalled()
        expectNoProviderWork()
    })

    it('attributes fallback model spend to OpenAI instead of Anthropic', async () => {
        prepareModelPath()
        const usage = { input_tokens: 120, output_tokens: 30, cache_read_input_tokens: 20 }
        mocks.costOfClaudeUsage.mockReturnValue({ usd: 0.0001, known: true })
        mocks.recordSpend.mockResolvedValue(undefined)
        mocks.callClaude.mockResolvedValue({
            text: 'valid', usage, model: 'gpt-4.1-mini', provider: 'openai', stopReason: 'stop',
        })
        mocks.parseAgentJson.mockReturnValue({
            malformed: false, messages: ['שלום'], stage: 'engaged', handoff: false,
            image: null, eventType: null, callbackPromised: null, followUpAt: null,
        })

        await post(inbound({ text: 'שלום' }))

        expect(mocks.recordSpend).toHaveBeenCalledWith(expect.objectContaining({
            provider: 'openai', model: 'gpt-4.1-mini', usage,
        }))
    })

    it('uses and attributes the configured Gemini sales model', async () => {
        prepareModelPath()
        process.env.GEMINI_API_KEY = 'test-gemini-key'
        const usage = { input_tokens: 80, output_tokens: 20 }
        mocks.readSalesSettings.mockResolvedValue({
            revision: 2, enabled: true, mode: 'full_sales', provider: 'gemini', model: 'gemini-3.6-flash',
            businessInstructions: '', activeOpeningIds: ['question_first'], openingMediaSequence: [],
        })
        mocks.costOfClaudeUsage.mockReturnValue({ usd: 0.0001, known: true })
        mocks.recordSpend.mockResolvedValue(undefined)
        mocks.callClaude.mockResolvedValue({
            text: 'valid', usage, model: 'gemini-3.6-flash', provider: 'gemini', stopReason: 'STOP',
        })
        mocks.parseAgentJson.mockReturnValue({
            malformed: false, messages: ['שלום'], stage: 'engaged', handoff: false,
            image: null, eventType: null, callbackPromised: null, followUpAt: null,
        })

        await post(inbound({ text: 'שלום' }))

        expect(mocks.callClaude).toHaveBeenCalledWith(expect.objectContaining({
            provider: 'gemini', model: 'gemini-3.6-flash',
        }))
        expect(mocks.recordSpend).toHaveBeenCalledWith(expect.objectContaining({
            provider: 'gemini', model: 'gemini-3.6-flash', usage,
        }))
    })

    it('does not credit media before delivery and compacts only after the durable exchange completes', async () => {
        prepareModelPath()
        mocks.mergeMedia.mockReturnValue({
            'image-key': { kind: 'image', url: '/test-image.jpg', caption: 'catalog caption' },
        })
        mocks.recordMediaSent.mockResolvedValue(undefined)
        mocks.callClaude.mockResolvedValue({ text: 'valid', usage: null, model: 'test' })
        mocks.parseAgentJson.mockReturnValue({
            malformed: false, messages: ['שלום'], stage: 'engaged', handoff: false,
            image: 'image-key', eventType: null, callbackPromised: null, followUpAt: null,
        })

        const result = await post(inbound({ text: 'שלום' }))

        expect(result.body).toMatchObject({ sendImage: '/test-image.jpg', hasImage: true })
        expect(mocks.completeSuccessfulExchange).toHaveBeenCalledTimes(1)
        expect(mocks.recordMediaSent).not.toHaveBeenCalled()
        expect(mocks.compactLeadBestEffort).toHaveBeenCalledWith('test-phone-token')
        expect(mocks.completeSuccessfulExchange.mock.invocationCallOrder[0]).toBeLessThan(mocks.compactLeadBestEffort.mock.invocationCallOrder[0])
    })

    it('returns direct answer, two images, then demo qualification as one phone-free ordered sequence', async () => {
        prepareModelPath()
        mocks.getLead.mockResolvedValue({ ...lead, isNew: true })
        mocks.readSalesSettings.mockResolvedValue({
            revision: 3, enabled: true, provider: 'anthropic', model: 'claude-sonnet-4-5',
            businessInstructions: '', activeOpeningIds: ['question_first'],
            openingMediaSequence: ['photo-one', 'photo-two'],
        })
        mocks.mergeMedia.mockReturnValue({
            'photo-one': { kind: 'image', url: 'https://media.test/one.jpg', caption: 'one' },
            'photo-two': { kind: 'image', url: 'https://media.test/two.jpg', caption: 'two' },
        })
        mocks.buildOpeningPlan.mockReturnValue({
            eligible: true,
            qualificationTarget: 'eventTypeAndDate',
            closingText: 'אפשר לנסות דמו: https://app.weddingtales.co.il/wedding/demo/photo\n\nלאיזה אירוע ומתי הוא מתקיים?',
            mediaParts: [
                { partId: '11111111111111111111111111111111', order: 2, key: 'photo-one', mediaKey: 'photo-one', kind: 'image', url: 'https://media.test/one.jpg', caption: 'one', demoEvidence: true },
                { partId: '22222222222222222222222222222222', order: 3, key: 'photo-two', mediaKey: 'photo-two', kind: 'image', url: 'https://media.test/two.jpg', caption: 'two', demoEvidence: true },
            ],
        })
        mocks.callClaude.mockResolvedValue({ text: 'valid', usage: null, model: 'test' })
        mocks.parseAgentJson.mockReturnValue({
            malformed: false, messages: ['הספר המודפס עולה ₪950 כולל משלוח'], stage: 'engaged', handoff: false,
            image: null, eventType: null, callbackPromised: null, followUpAt: null,
        })

        const result = await post(inbound({ text: 'כמה עולה הספר?' }))

        expect(result.body).toMatchObject({
            sendImage: 'https://media.test/one.jpg',
            hasImage: true,
            openingMediaCount: 2,
            openingMediaParts: [
                expect.objectContaining({ key: 'photo-one', kind: 'image', order: 2 }),
                expect.objectContaining({ key: 'photo-two', kind: 'image', order: 3 }),
            ],
            postOpeningText: expect.stringContaining('לאיזה אירוע ומתי'),
        })
        expect(result.body.openingSequenceParts.map(part => part.kind)).toEqual(['text', 'image', 'image', 'text'])
        expect(result.body.openingSequenceParts.map(part => part.order)).toEqual([1, 2, 3, 4])
        expect(result.body.openingSequenceParts[0].text).toContain('₪950')
        expect(result.body.openingSequenceParts[3].text).toContain('/photo')
        expect(result.body.openingSequenceParts[3].text).toContain('לאיזה אירוע ומתי')
        expect(result.body).toMatchObject({
            openingAnswerId: result.body.openingSequenceParts[0].partId,
            openingAnswerText: result.body.openingSequenceParts[0].text,
            openingImage1Id: '11111111111111111111111111111111',
            openingImage1Url: 'https://media.test/one.jpg',
            openingImage2Id: '22222222222222222222222222222222',
            openingImage2Url: 'https://media.test/two.jpg',
            openingClosingId: result.body.openingSequenceParts[3].partId,
            openingClosingText: result.body.openingSequenceParts[3].text,
        })
        const serialized = JSON.stringify(result.body.openingSequenceParts)
        expect(serialized).not.toContain('test-phone-token')
        expect(new Set(result.body.openingSequenceParts.map(part => part.partId)).size).toBe(4)
        expect(mocks.completeSuccessfulExchange).toHaveBeenCalledWith(expect.objectContaining({
            outcome: expect.objectContaining({ openingSequenceParts: result.body.openingSequenceParts }),
            exchange: expect.objectContaining({
                parsed: expect.objectContaining({ openingMediaKeys: ['photo-one', 'photo-two'] }),
            }),
        }))
    })

    it('does not attach the configured opening sequence to an existing lead', async () => {
        prepareModelPath()
        mocks.readSalesSettings.mockResolvedValue({
            revision: 3, enabled: true, provider: 'anthropic', model: 'claude-sonnet-4-5',
            businessInstructions: '', activeOpeningIds: ['question_first'], openingMediaSequence: ['photo-one'],
        })
        mocks.mergeMedia.mockReturnValue({ 'photo-one': { kind: 'image', url: 'https://media.test/one.jpg', caption: 'one' } })
        mocks.callClaude.mockResolvedValue({ text: 'valid', usage: null, model: 'test' })
        mocks.parseAgentJson.mockReturnValue({
            malformed: false, messages: ['שלום'], stage: 'engaged', handoff: false,
            image: null, eventType: null, callbackPromised: null, followUpAt: null,
        })

        const result = await post(inbound({ text: 'שלום' }))
        expect(result.body.openingMediaCount).toBe(0)
        expect(result.body.openingMediaParts).toEqual([])
        expect(result.body.hasImage).toBe(false)
    })

    it.each([
        ['cached', { action: 'cached', outcome: { sendText: 'already durable', handoff: false } }, 200, ''],
        ['busy', { action: 'busy' }, 503, 'success-commit-stale'],
        ['stale', { action: 'stale' }, 503, 'success-commit-stale'],
        ['deadline', { action: 'deadline' }, 503, 'success-commit-deadline-exhausted'],
    ])('does not run media analytics or compaction for durable %s', async (_name, durable, status, error) => {
        prepareModelPath()
        mocks.mergeMedia.mockReturnValue({
            'image-key': { kind: 'image', url: '/test-image.jpg', caption: 'catalog caption' },
        })
        mocks.callClaude.mockResolvedValue({ text: 'valid', usage: null, model: 'test' })
        mocks.parseAgentJson.mockReturnValue({
            malformed: false, messages: ['שלום'], stage: 'engaged', handoff: false,
            image: 'image-key', eventType: null, callbackPromised: null, followUpAt: null,
        })
        mocks.completeSuccessfulExchange.mockResolvedValue(durable)

        const result = await post(inbound({ text: 'שלום' }))

        expect(result.status).toBe(status)
        if (error) expect(result.body.error).toBe(error)
        else expect(result.body).toMatchObject({ duplicate: true, shouldSend: false, sendText: '' })
        expect(mocks.recordMediaSent).not.toHaveBeenCalled()
        expect(mocks.compactLeadBestEffort).not.toHaveBeenCalled()
    })

    it('does not run media analytics or compaction when the durable exchange rejects', async () => {
        prepareModelPath()
        mocks.callClaude.mockResolvedValue({ text: 'valid', usage: null, model: 'test' })
        mocks.parseAgentJson.mockReturnValue({
            malformed: false, messages: ['שלום'], stage: 'engaged', handoff: false,
            image: null, eventType: null, callbackPromised: null, followUpAt: null,
        })
        mocks.completeSuccessfulExchange.mockRejectedValue(new Error('transaction rejected'))
        vi.spyOn(console, 'error').mockImplementation(() => {})

        const result = await post(inbound({ text: 'שלום' }))

        expect(result).toEqual({ status: 503, body: { error: 'success-commit-failed' } })
        expect(mocks.recordMediaSent).not.toHaveBeenCalled()
        expect(mocks.compactLeadBestEffort).not.toHaveBeenCalled()
    })

    it('persists deterministic fallback through the normal durable success path', async () => {
        prepareModelPath()
        mocks.callClaude.mockRejectedValue(Object.assign(new Error('anthropic timeout'), { providerStarted: true }))
        vi.spyOn(console, 'error').mockImplementation(() => {})

        const result = await post(inbound({ text: 'שלום' }))

        expect(result.body).toMatchObject({ sendText: deterministicFallback, handoff: false })
        expect(mocks.completeSuccessfulExchange).toHaveBeenCalledTimes(1)
        expect(mocks.recordMediaSent).not.toHaveBeenCalled()
        expect(mocks.compactLeadBestEffort).toHaveBeenCalledTimes(1)
    })

    it('returns an honest no-send 503 when deterministic exchange persistence fails', async () => {
        prepareModelPath()
        mocks.acquireProviderCircuit.mockResolvedValue({ allow: false, mode: 'open' })
        mocks.completeSuccessfulExchange.mockRejectedValue(new Error('persistence unavailable'))
        vi.spyOn(console, 'error').mockImplementation(() => {})

        const result = await post(inbound({ text: 'צריך מחיר' }))

        expect(result).toEqual({ status: 503, body: { error: 'success-commit-failed' } })
        expect(mocks.setHuman).not.toHaveBeenCalled()
        expect(mocks.callClaude).not.toHaveBeenCalled()
    })

    it('returns an honest no-send 503 for a stale deterministic claim', async () => {
        prepareModelPath()
        mocks.acquireProviderCircuit.mockResolvedValue({ allow: false, mode: 'open' })
        mocks.completeSuccessfulExchange.mockResolvedValue({ action: 'stale' })

        const result = await post(inbound({ text: 'צריך מחיר' }))

        expect(result).toEqual({ status: 503, body: { error: 'success-commit-stale' } })
        expect(mocks.callClaude).not.toHaveBeenCalled()
    })
})

describe('free sign sample', () => {
    const talking = extra => ({ ...lead, turns: [{ role: 'user', text: 'זה לבר מצווה' }, { role: 'assistant', text: 'מעולה' }], ...extra })
    async function modelTurn(held) {
        prepareDecisionPath()
        mocks.getLead.mockResolvedValue(held)
        mocks.decideSalesTurn.mockReturnValue({ intent: 'general', nextBestAction: 'answer_then_qualify' })
        mocks.enforceSalesReply.mockImplementation(({ parsed }) => parsed)
        mocks.readDesignSettings.mockResolvedValue({ enabled: true, testPhones: [] })
        mocks.markSampleOffered.mockResolvedValue(undefined)
    }
    const invited = () => talking({ designSample: { status: 'offered', kind: 'bar', offeredAt: Date.now() - 1000 } })
    const photo = () => inbound({ messageType: 'image', mediaId: 'meta-media-1', profileName: 'דנה' })

    it('adds the fixed offer to the reply once and marks the lead after it is saved', async () => {
        await modelTurn(talking())

        const result = await post(inbound({ text: 'איך זה עובד' }))

        expect(result.body.sendText).toContain('model draft')
        expect(result.body.sendText).toContain('ללא עלות')
        expect(result.body.sendText).toContain('הבן שלכם')
        expect(mocks.markSampleOffered).toHaveBeenCalledWith('test-phone-token', 'bar')
    })

    it('says nothing about a sample while the switch is off', async () => {
        await modelTurn(talking())
        mocks.readDesignSettings.mockResolvedValue({ enabled: false, testPhones: [] })

        const result = await post(inbound({ text: 'איך זה עובד' }))

        expect(result.body.sendText).not.toContain('ללא עלות')
        expect(mocks.markSampleOffered).not.toHaveBeenCalled()
    })

    // What the real event ledger accepts and keeps.
    async function accepted() {
        const core = await vi.importActual('@/lib/salesAgent/inboundEventsCore')
        const { outcome } = mocks.completeInboundEvent.mock.calls.at(-1)[0]
        const kept = core.sanitizeInboundOutcome(outcome)
        core.assertCompletableInboundOutcome(kept)
        return kept
    }

    it('queues the invited photo, answers without a promise, and keeps the chat with the bot', async () => {
        prepareDecisionPath()
        mocks.getLead.mockResolvedValue(invited())
        mocks.receiveSamplePhoto.mockResolvedValue({ id: 'sample-1', repeat: false })

        const result = await post(photo())

        // No handoff: Make reports that onward as a human takeover.
        expect(result.body).toMatchObject({ shouldSend: true, handoff: false })
        expect(result.body.sendText).toContain('קיבלתי את התמונה')
        expect(mocks.notifyOwnerOfPhoto).toHaveBeenCalledWith(expect.stringContaining('דוגמת שלט'))
        expect(await accepted()).toMatchObject({ handoff: false, noReply: false })
        expect(mocks.receiveSamplePhoto).toHaveBeenCalledWith(expect.objectContaining({ phone: 'test-phone-token', mediaId: 'meta-media-1' }))
        expect(mocks.scheduleSamplePhoto).toHaveBeenCalledWith('sample-1', 'meta-media-1')
        expect(mocks.setHuman).not.toHaveBeenCalled()
        expect(mocks.callClaude).not.toHaveBeenCalled()
    })

    it('takes a second picture quietly', async () => {
        prepareDecisionPath()
        mocks.getLead.mockResolvedValue(invited())
        mocks.receiveSamplePhoto.mockResolvedValue({ id: 'sample-1', repeat: true })

        const result = await post(photo())

        expect(result.body).toMatchObject({ shouldSend: false, handoff: false })
        expect(await accepted()).toMatchObject({ noReply: true, skipped: 'sample-extra-photo' })
        expect(mocks.notifyOwnerOfPhoto).not.toHaveBeenCalled()
        expect(mocks.scheduleSamplePhoto).toHaveBeenCalled()
        expect(mocks.setHuman).not.toHaveBeenCalled()
    })

    it.each([
        ['the request cannot be saved', () => mocks.receiveSamplePhoto.mockRejectedValue(new Error('down')), invited],
        ['nobody was offered a sample', () => {}, () => talking()],
    ])('hands the picture to Lord when %s', async (_, arrange, who) => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        prepareDecisionPath()
        mocks.getLead.mockResolvedValue(who())
        arrange()

        const result = await post(photo())

        expect(mocks.recordMediaHandoff).toHaveBeenCalledWith('test-phone-token', expect.objectContaining({ messageType: 'image', reason: expect.any(String) }))
        expect(result.body.handoff).toBe(true)
    })
})

// 4.12.2026: the price answer now offers a free sample cover (a name and a photo). A lead who
// does exactly that must get a warm line and Bar must hear about it: never dead air.
describe('a photo sent after the free-cover offer in the price answer', () => {
    it('is acknowledged in the chat and handed to Lord, not met with silence', async () => {
        prepareDecisionPath()
        const offered = ({ ...lead, turns: [
            { role: 'user', text: 'כמה עולה?' },
            { role: 'assistant', text: '690 ₪ כולל משלוח עד הבית.\nאפשר לראות איך זה ייראה אצלכם: שלחו שם ותמונה של החוגג/ת ואכין כריכה לדוגמה, בחינם ובלי התחייבות.\nכשתרצו להזמין, כתבו לי.' },
        ] })
        mocks.getLead.mockResolvedValue(offered)

        const result = await post(inbound({ messageType: 'image', mediaId: 'meta-media-1', profileName: 'דנה' }))

        expect(result.body).toMatchObject({ shouldSend: true, handoff: true })
        expect(result.body.sendText).toMatch(/קיבלתי את התמונה/)
        expect(mocks.recordMediaHandoff).toHaveBeenCalledWith('test-phone-token', expect.objectContaining({ messageType: 'image' }))
        expect(result.body.notifyOwner).toBeTruthy()
        expect(mocks.callClaude).not.toHaveBeenCalled()
    })
})

describe('customer requests', () => {
    const owner = text => inbound({ phone: 'owner-token', text })

    it('prepares a draft after a customer message is stored', async () => {
        prepareDecisionPath()

        await post(inbound({ text: 'אפשר לשנות תאריך?' }))

        const [args, options] = mocks.scheduleCustomerCapture.mock.calls.at(-1)
        await options.onStored()
        expect(mocks.draftForCustomer).toHaveBeenCalledWith({ eventId: args.eventId, phone: 'test-phone-token' })
    })

    it('sends a draft on Lord\'s word and says what is left for him', async () => {
        mocks.decideDraft.mockResolvedValue({ number: 3, status: 'sent', tasks: ['לשנות תאריך'] })

        const result = await post(owner('שלח 3'))

        expect(mocks.decideDraft).toHaveBeenCalledWith(3, 'send')
        expect(result.body.sendText).toContain('בקשה 3 נשלחה')
        expect(result.body.sendText).toContain('לשנות תאריך')
    })

    it('cancels on his word', async () => {
        mocks.decideDraft.mockResolvedValue({ number: 3, status: 'rejected' })

        expect((await post(owner('בטל 3'))).body.sendText).toContain('בוטלה')
    })

    it.each([
        ['WINDOW_CLOSED', '24 שעות'],
        ['NEWER_MESSAGE', 'כתב שוב'],
        ['DRAFT_NOT_PENDING', 'כבר'],
        ['DRAFT_NOT_FOUND', 'לא נמצאה'],
        ['NOTHING_TO_SEND', 'אין טיוטה'],
        ['SEND_FAILED', 'לא נשלחה'],
    ])('explains %s', async (code, words) => {
        mocks.decideDraft.mockRejectedValue(Object.assign(new Error('x'), { code }))

        expect((await post(owner('שלח 3'))).body.sendText).toContain(words)
    })

    it('remembers that Lord wrote, so he can be reached', async () => {
        await post(owner('סתם'))

        expect(mocks.noteOwnerWrote).toHaveBeenCalled()
    })

    it('drops the waiting draft when Lord answers the chat himself', async () => {
        prepareDecisionPath()

        await post(inbound({ phone: 'owner-business', from: 'business-token', businessPhone: 'business-token', to: 'test-phone-token', text: 'עניתי' }))

        expect(mocks.cancelDraftsFor).toHaveBeenCalledWith('test-phone-token')
    })
})

describe('the owner report', () => {
    it('carries the Claude alert', async () => {
        mocks.parseOwnerCommand.mockReturnValue({ action: 'digest' })
        mocks.listLeads.mockResolvedValue([])
        mocks.sortLeads.mockImplementation(items => items)
        mocks.isoInIsrael.mockReturnValue('2026-12-09')
        mocks.readClaudeHealth.mockResolvedValueOnce({ alert: 'alert-words' })
        mocks.sampleAlerts.mockResolvedValueOnce(['sample-words'])
        mocks.draftAlerts.mockResolvedValueOnce(['request-words'])
        mocks.buildDigest.mockReturnValue({ hasNews: true, text: 'report-words' })

        const result = await post(inbound({ phone: 'owner-token', text: 'דוח' }))

        expect(result.body.sendText).toBe('report-words')
        expect(mocks.buildDigest).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ alerts: ['alert-words', 'request-words', 'sample-words'] }))
    })
})

describe('inbound failure logging', () => {
    it('logs only the parse reason, never the raw inbound payload', async () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {})

        const result = await postRaw('raw-customer-transcript-token')

        expect(result).toEqual({ status: 400, body: { error: 'bad-json', reason: 'no-fields' } })
        expect(error).toHaveBeenCalledWith('[sales-agent] unreadable body', 'no-fields')
    })
})

describe('non-text inbound media', () => {
    for (const [requestedType, normalizedType] of [
        ['image', 'image'], ['video', 'video'], ['document', 'document'],
    ]) {
        it(`hands off ${requestedType} as ${normalizedType} without calling Claude`, async () => {
            const result = await post(inbound({ messageType: requestedType }))
            const reason = normalizedType === 'image' ? 'הלקוח שלח תמונה' : `הלקוח שלח ${normalizedType}`

            // One warm line goes out (22.9: a customer's document got hours
            // of silence); the human still owns the conversation.
            expect(result.body).toMatchObject({ ok: true, hasImage: false, hasVideo: false, stage: 'handoff', handoff: true })
            expect(result.body.sendText).toMatch(/^קיבלתי/)
            expect(result.body.send).toEqual([result.body.sendText])
            expect(mocks.recordMediaHandoff).toHaveBeenCalledWith('test-phone-token', expect.objectContaining({ messageType: normalizedType, reason: expect.stringContaining(reason), ack: result.body.sendText }))
            expect(mocks.completeInboundEvent).toHaveBeenCalledWith(expect.objectContaining({
                outcome: expect.objectContaining({ handoff: true, noReply: false, stage: 'handoff' }),
            }))
            expect(mocks.callClaude).not.toHaveBeenCalled()
            expectNoProviderWork()
        })
    }

    // 30.11: a new lead's button tap arrived with no words, was filed as a
    // document, and she was told a person would get back to her.
    for (const messageType of ['button', 'interactive', 'unsupported', 'sticker']) {
        it(`answers a new lead whose first message is an unreadable ${messageType} like a greeting`, async () => {
            vi.spyOn(console, 'warn').mockImplementation(() => {})
            prepareDecisionPath()
            mocks.getLead.mockResolvedValue({ ...lead, isNew: true, stage: 'new' })

            const result = await post(inbound({ messageType }))

            expect(result.body).toMatchObject({ handoff: false, sendText: 'model draft' })
            expect(mocks.setHuman).not.toHaveBeenCalled()
            expect(mocks.decideSalesTurn).toHaveBeenCalledWith(expect.objectContaining({ incomingText: 'היי' }))
            // the record says what really arrived, not words she never wrote
            expect(mocks.completeSuccessfulExchange).toHaveBeenCalledWith(expect.objectContaining({
                exchange: expect.objectContaining({ incomingText: `[הודעה שלא נקראה: ${messageType}]` }),
            }))
        })
    }

    // 8.12.2026, the owner wants a funnel nobody has to work in: what the bot cannot
    // hear or open it says so and stays in the chat, instead of muting itself for 48h.
    const VOICE_LINE = 'אי אפשר להאזין כאן להודעות קוליות 🙂 אפשר לכתוב לי?'
    const UNOPENED_LINE = 'ההודעה הזו לא נפתחה אצלי. אפשר לכתוב לי כאן?'
    for (const [messageType, line] of [['audio', VOICE_LINE], ['unsupported', UNOPENED_LINE]]) {
        it(`asks for words after ${messageType} and keeps the chat`, async () => {
            const result = await post(inbound({ messageType }))

            expect(result.body).toMatchObject({ send: [line], sendText: line, handoff: false, noReply: false })
            expect(result.body.notifyOwner).toBeFalsy()
            expect(mocks.setHuman).not.toHaveBeenCalled()
            expect(mocks.recordMediaHandoff).not.toHaveBeenCalled()
            expect(mocks.recordInboundOnly).toHaveBeenCalledWith('test-phone-token', expect.objectContaining({ providerType: messageType, ack: line }))
            expect(mocks.callClaude).not.toHaveBeenCalled()
        })
    }

    // A voice note as the very first message used to get "someone will get back", and the
    // lead never received the free book.
    it('answers a new lead whose first message is a voice note like a greeting', async () => {
        prepareDecisionPath()
        mocks.getLead.mockResolvedValue({ ...lead, isNew: true, stage: 'new' })

        const result = await post(inbound({ messageType: 'audio' }))

        expect(result.body).toMatchObject({ handoff: false, sendText: 'model draft' })
        expect(mocks.decideSalesTurn).toHaveBeenCalledWith(expect.objectContaining({ incomingText: 'היי' }))
        expect(mocks.completeSuccessfulExchange).toHaveBeenCalledWith(expect.objectContaining({
            exchange: expect.objectContaining({ incomingText: '[הודעה קולית]' }),
        }))
        expect(mocks.recordMediaHandoff).not.toHaveBeenCalled()
    })

    it('does not repeat the same line to a second voice note a moment later', async () => {
        mocks.getLead.mockResolvedValue({ ...lead, turns: [{ role: 'user', text: '[הודעה קולית]', at: Date.now() }, { role: 'assistant', text: VOICE_LINE, at: Date.now() }] })

        const result = await post(inbound({ messageType: 'audio' }))

        expect(result.body).toMatchObject({ send: [], sendText: '', noReply: true, handoff: false })
        expect(mocks.recordInboundOnly).toHaveBeenCalledWith('test-phone-token', expect.objectContaining({ messageType: 'audio', ack: '' }))
    })

    it('does not greet a number with earlier history as a new lead', async () => {
        mocks.getLead.mockResolvedValue({ ...lead, isNew: true, stage: 'new' })
        mocks.readPriorConversationContext.mockResolvedValue({ state: 'unavailable', hasPriorConversation: true })

        const result = await post(inbound({ messageType: 'button' }))

        expect(result.body).toMatchObject({ sendText: UNOPENED_LINE, handoff: false })
        expect(mocks.decideSalesTurn).not.toHaveBeenCalled()
    })

    for (const messageType of ['reaction', 'system']) {
        it(`stays quiet and keeps the bot on a ${messageType}`, async () => {
            const result = await post(inbound({ messageType }))

            expect(result.body).toMatchObject({ send: [], sendText: '', noReply: true, handoff: false, skipped: 'not-a-message' })
            expect(mocks.setHuman).not.toHaveBeenCalled()
            expect(mocks.callClaude).not.toHaveBeenCalled()
        })
    }

    it('quotes what arrived, not the stand-in word, when such a chat reaches the owner', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        prepareDecisionPath()
        mocks.getLead.mockResolvedValue({ ...lead, isNew: true, stage: 'new' })
        mocks.parseAgentJson.mockReturnValue({
            malformed: false, messages: ['model draft'], stage: 'handoff', handoff: true, handoffReason: 'בדיקה',
            image: null, eventType: null, callbackPromised: null, followUpAt: null,
        })

        const result = await post(inbound({ messageType: 'button' }))

        expect(result.body.notifyOwner).toContain('[הודעה שלא נקראה: button]')
        expect(result.body.notifyOwner).not.toContain('"היי"')
    })

    for (const messageType of ['image', 'document']) {
        it(`still hands a new lead's real ${messageType} to a person`, async () => {
            mocks.getLead.mockResolvedValue({ ...lead, isNew: true, stage: 'new' })

            const result = await post(inbound({ messageType, mediaId: 'opaque-media-id' }))

            expect(result.body).toMatchObject({ handoff: true, stage: 'handoff' })
        })
    }

    it('does not silence a message that carries words, whatever type it came as', async () => {
        prepareDecisionPath()

        const result = await post(inbound({ messageType: 'system', text: 'כמה זה עולה?' }))

        expect(result.body).toMatchObject({ sendText: 'model draft' })
    })

    it('leaves the claim retriable when media handoff persistence fails', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        mocks.recordMediaHandoff.mockRejectedValue(new Error('persistence unavailable'))

        const result = await post(inbound({ messageType: 'document' }))

        expect(result).toEqual({ status: 503, body: { error: 'media-handoff-persist-failed' } })
        expect(mocks.completeInboundEvent).not.toHaveBeenCalled()
        expect(mocks.callClaude).not.toHaveBeenCalled()
        expectNoProviderWork()
    })

    // 21-27.9: seven variant-B leads were handed to a human "because the
    // customer sent a document" in the minute the opening's pricing sheet
    // went out. That was Meta echoing our own document. Nobody is handed
    // off over our own message, and the bot stays on the lead.
    it('stays quiet and keeps the bot on an echo of the media it just sent', async () => {
        mocks.isOwnMediaEcho.mockReturnValue(true)
        const result = await post(inbound({ text: '', messageType: 'document', mediaId: 'opaque-media-id' }))
        expect(result.status).toBe(200)
        expect(result.body).toMatchObject({ send: [], sendText: '', noReply: true, handoff: false, skipped: 'own-media-echo' })
        expect(mocks.setHuman).not.toHaveBeenCalled()
        expect(mocks.callClaude).not.toHaveBeenCalled()
    })

    it('answers conflicting text once and keeps the duplicate delivery silent', async () => {
        prepareDecisionPath()
        const body = inbound({
            text: 'שלום! אפשר לקבל מידע נוסף על זה?',
            messageType: 'document',
            mediaId: '',
        })

        const first = await post(body)
        mocks.claimInboundEvent.mockResolvedValueOnce({
            action: 'cached',
            outcome: { sendText: first.body.sendText, handoff: false, stage: first.body.stage },
        })
        const duplicate = await post(body)

        expect(first.body).toMatchObject({
            sendText: 'model draft',
            send: ['model draft'],
            handoff: false,
        })
        expect(duplicate.body).toMatchObject({
            duplicate: true,
            shouldSend: false,
            sendText: '',
            handoff: false,
        })
        expect(mocks.callClaude).toHaveBeenCalledTimes(1)
        expect(mocks.setHuman).not.toHaveBeenCalled()
    })
})

describe('silent terminal outcomes keep their real meaning', () => {
    it('records an empty text event as noReply rather than a handoff', async () => {
        const result = await post(inbound())

        expect(result.body).toMatchObject({ ok: true, skipped: 'empty-text', handoff: false, noReply: true })
        expect(mocks.completeInboundEvent).toHaveBeenCalledWith(expect.objectContaining({
            outcome: expect.objectContaining({ handoff: false, noReply: true, skipped: 'empty-text' }),
        }))
        expectNoProviderWork()
    })

    it('records the bot own echo as noReply rather than a handoff', async () => {
        mocks.isOwnEcho.mockReturnValue(true)

        const result = await post(inbound({ text: 'bot echo', from: 'business-token', businessPhone: 'business-token', to: 'test-phone-token' }))

        expect(result.body).toMatchObject({ skipped: 'own-echo', handoff: false, noReply: true })
        expect(mocks.completeInboundEvent).toHaveBeenCalledWith(expect.objectContaining({ outcome: expect.objectContaining({ handoff: false, noReply: true }) }))
        expectNoProviderWork()
    })

    it('keeps a non-command owner message ahead of media handoff', async () => {
        const result = await post(inbound({ phone: 'owner-token', text: 'not-a-command', messageType: 'image' }))

        expect(result.body).toMatchObject({ skipped: 'owner-message', handoff: false, noReply: true })
        expect(mocks.setHuman).not.toHaveBeenCalled()
        expect(mocks.callClaude).not.toHaveBeenCalled()
        expectNoProviderWork()
    })

    it('keeps an already-paused conversation ahead of media handoff', async () => {
        mocks.isPausedForHuman.mockReturnValue(true)

        const result = await post(inbound({ text: 'image caption', messageType: 'image' }))

        expect(result.body).toMatchObject({ paused: true, handoff: false, noReply: true })
        expect(mocks.setHuman).not.toHaveBeenCalled()
        expect(mocks.callClaude).not.toHaveBeenCalled()
        expectNoProviderWork()
    })

    it('hands over a print request from a book opened on the site, and does not sell to them again', async () => {
        mocks.getLead.mockResolvedValue({ ...lead, isNew: true })

        const result = await post(inbound({ text: 'היי, פתחתי ספר ברכות באתר ואשמח להדפיס אותו (הספר של רות)' }))

        expect(result.body).toMatchObject({ handoff: true })
        expect(result.body.sendText).toContain('690')
        // 8.12.2026: they are told where to pay, instead of waiting for a person to send a link
        expect(result.body.sendText).toContain('https://app.weddingtales.co.il/login')
        expect(result.body.notifyOwner).toBeTruthy()
        expect(mocks.setHuman).toHaveBeenCalledWith('test-phone-token', true, 'בקשה להדפסה מספר שנפתח באתר')
        expect(mocks.callClaude).not.toHaveBeenCalled()
        expectNoProviderWork()
    })

    it('keeps an existing customer ahead of media handoff', async () => {
        mocks.getLead.mockResolvedValue({ ...lead, isNew: true })
        mocks.findCustomerByPhone.mockResolvedValue({ ownerName: 'לקוח קיים' })

        const result = await post(inbound({ text: 'image caption', messageType: 'image' }))

        expect(result.body).toMatchObject({ customer: true, handoff: true })
        expect(mocks.setHuman).toHaveBeenCalledWith('test-phone-token', true, 'לקוח קיים כתב')
        expect(mocks.callClaude).not.toHaveBeenCalled()
        expectNoProviderWork()
    })
})

describe('owner takeover persistence and transport', () => {
    const ownerEcho = { text: 'owner takeover', from: 'business-token', businessPhone: 'business-token', to: 'test-phone-token' }

    it('stores the owner takeover durably but returns only a no-send response', async () => {
        const result = await post(inbound(ownerEcho))

        expect(mocks.setHuman).toHaveBeenCalledWith('test-phone-token', true, 'ענית בעצמך בשיחה')
        expect(mocks.completeInboundEvent).toHaveBeenCalledWith(expect.objectContaining({
            outcome: expect.objectContaining({ handoff: true, noReply: false }),
        }))
        expect(result.status).toBe(200)
        expectEmptyDeliveryEnvelope(result.body, {
            ok: true, handoff: false, noReply: true, paused: true, reason: 'owner-replied',
        })
        expect(mocks.callClaude).not.toHaveBeenCalled()
        expectNoProviderWork()
    })

    it('leaves an owner takeover retriable when the human pause cannot persist', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        mocks.setHuman.mockRejectedValue(new Error('persistence unavailable'))

        const result = await post(inbound(ownerEcho))

        expect(result).toEqual({ status: 503, body: { error: 'owner-takeover-persist-failed' } })
        expect(mocks.completeInboundEvent).not.toHaveBeenCalled()
        expect(mocks.callClaude).not.toHaveBeenCalled()
        expectNoProviderWork()
    })
})

describe('real contextual policy at the transport boundary', () => {
    async function realPolicy() {
        prepareDecisionPath()
        const policy = await vi.importActual('@/lib/salesAgent/decisionPolicy')
        mocks.decideSalesTurn.mockImplementation(policy.decideSalesTurn)
        mocks.enforceSalesReply.mockImplementation(policy.enforceSalesReply)
        mocks.buildDeterministicSalesReply.mockImplementation(policy.buildDeterministicSalesReply)
    }

    it('persists a human-owned unanswered policy question and notifies the owner without checkout', async () => {
        await realPolicy()
        mocks.getLead.mockResolvedValue({ ...lead, eventType: 'bar_mitzvah', stage: 'offer_sent' })
        const result = await post(inbound({ text: 'אני רוצה להזמין אבל לפני כן מה מדיניות הביטול?' }))
        expect(result.status).toBe(200)
        expect(result.body).toMatchObject({ stage: 'handoff', handoff: true, hasImage: false })
        expect(result.body.sendText).not.toContain('checkout')
        expect(result.body.notifyOwner).toBeTruthy()
        expect(mocks.completeSuccessfulExchange).toHaveBeenCalledWith(expect.objectContaining({
            exchange: expect.objectContaining({ parsed: expect.objectContaining({ stage: 'handoff', handoff: true }) }),
        }))
        expect(mocks.sendInboundSequenceDirect).not.toHaveBeenCalled()
    })

    it('keeps two-book clarification after the route price guard adds a price list', async () => {
        await realPolicy()
        mocks.getLead.mockResolvedValue({ ...lead, eventType: 'bar_mitzvah', stage: 'offer_sent' })
        mocks.priceDodged.mockReturnValue(true)
        mocks.priceFallbackMessage.mockReturnValue('דיגיטלי 690 שח, מודפס 990 שח')
        const result = await post(inbound({ text: 'כמה יעלו שני ספרים' }))
        expect(result.status).toBe(200)
        expect(result.body.sendText).toContain('ספר נפרד לכל אירוע')
        expect(result.body.sendText).not.toMatch(/690|990|checkout/)
        expect(result.body.stage).toBe('offer_sent')
    })
})

describe('real opening runtime reaches the contextual reply policy', () => {
    async function realOpeningPath() {
        prepareDecisionPath()
        const runtime = await vi.importActual('@/lib/salesAgent/openingRuntime')
        const policy = await vi.importActual('@/lib/salesAgent/decisionPolicy')
        const plan = await vi.importActual('@/lib/salesAgent/openingPlan')
        const { DEFAULT_OPENING_EXPERIMENT } = await vi.importActual('@/lib/salesAgent/openingExperiment')
        mocks.prepareOpeningRuntime.mockImplementation(runtime.prepareOpeningRuntime)
        mocks.decideSalesTurn.mockImplementation(policy.decideSalesTurn)
        mocks.enforceSalesReply.mockImplementation(policy.enforceSalesReply)
        mocks.buildDeterministicSalesReply.mockImplementation(policy.buildDeterministicSalesReply)
        mocks.buildOpeningPlan.mockImplementation(plan.buildOpeningPlan)
        mocks.mergeMedia.mockReturnValue({
            cover_personalised: { kind: 'image', url: 'https://media.test/cover.jpg', caption: 'דוגמת כריכה' },
            book_open_spread: { kind: 'image', url: 'https://media.test/spread.jpg', caption: 'דוגמת עמודים' },
        })
        mocks.readSalesSettings.mockResolvedValue({
            enabled: true, mode: 'full_sales', provider: 'anthropic', model: 'claude-haiku-4-5',
            activeOpeningIds: ['answer_first'], openingMediaSequence: [],
            openingExperiment: { ...DEFAULT_OPENING_EXPERIMENT, enabled: true },
        })
        return DEFAULT_OPENING_EXPERIMENT
    }

    it('answers a first price question instead of running a published child-photo request', async () => {
        await realOpeningPath()
        mocks.getLead.mockResolvedValue({ ...lead, isNew: true, stage: 'new' })

        const result = await post(inbound({ text: 'כמה עולה ספר מודפס?' }))

        expect(result.status).toBe(200)
        expect(mocks.decideSalesTurn).toHaveBeenCalledWith(expect.objectContaining({ incomingText: 'כמה עולה ספר מודפס?' }))
        expect(mocks.callClaude).toHaveBeenCalledTimes(1)
        expect(mocks.buildSystemPrompt).toHaveBeenCalledWith(expect.objectContaining({
            openingNote: expect.stringContaining('תסריט הפתיחה לא נשלח'),
        }), expect.any(String), expect.any(Object))
        // The first reply hands over the free book, so the price is read under its picture
        expect(result.body.sendText).toBe('')
        expect(result.body.sendImageCaption).toMatch(/90/)
        expect(result.body.sendImageCaption).toMatch(/690/)
        expect(result.body.sendImageCaption).not.toMatch(/990/)
        expect(JSON.stringify(result.body)).not.toMatch(/שלחי תמונה|תמונה של הבן|שם הילד|אכין.*דוגמה|checkout/)
        expect(result.body.openingExperiment).toBeUndefined()
        expect(mocks.completeSuccessfulExchange.mock.calls[0][0].exchange.openingRuntime).toBeUndefined()
        expect(mocks.loadOpeningVariableVersions).not.toHaveBeenCalled()
        expect(mocks.signOpeningVariableDownload).not.toHaveBeenCalled()
    })

    it('captures an event answer from pinned C without emitting its next photo-request block', async () => {
        const experiment = await realOpeningPath()
        const pinned = {
            ...lead, openingVariantId: 'C', openingVariantRevision: 1,
            openingFlow: experiment.variants.find(variant => variant.id === 'C'),
            openingState: { cursor: 1, waitingFor: 'event' }, openingStateVersion: 4,
            openingExposedAt: '2026-09-25T09:00:00.000Z',
        }
        mocks.getLead.mockResolvedValue(pinned)

        const result = await post(inbound({ text: 'בר מצווה בדצמבר' }))

        expect(result.status).toBe(200)
        expect(mocks.decideSalesTurn).toHaveBeenCalledTimes(1)
        expect(mocks.callClaude).toHaveBeenCalledTimes(1)
        expect(JSON.stringify(result.body)).not.toMatch(/שלחי תמונה|תמונה של הבן|שם הילד|אכין.*דוגמה/)
        expect(result.body.openingExperiment).toBeUndefined()
        const saved = mocks.completeSuccessfulExchange.mock.calls[0][0].exchange
        expect(saved.parsed.eventType).toBe('bar_mitzvah')
        expect(saved.openingRuntime).toBeUndefined()
        expect(pinned.openingState).toEqual({ cursor: 1, waitingFor: 'event' })
    })

    it('keeps a human-paused lead silent before either real runtime or model can run', async () => {
        const experiment = await realOpeningPath()
        mocks.getLead.mockResolvedValue({
            ...lead, human: true, stage: 'handoff', openingVariantId: 'C',
            openingFlow: experiment.variants.find(variant => variant.id === 'C'),
            openingState: { cursor: 1, waitingFor: 'event' },
        })
        mocks.isPausedForHuman.mockReturnValue(true)

        const result = await post(inbound({ text: 'בר מצווה, כמה עולה?' }))

        expect(result.status).toBe(200)
        expect(result.body).toMatchObject({ paused: true, noReply: true, send: [] })
        expect(mocks.prepareOpeningRuntime).not.toHaveBeenCalled()
        expect(mocks.decideSalesTurn).not.toHaveBeenCalled()
        expect(mocks.callClaude).not.toHaveBeenCalled()
        expect(mocks.completeSuccessfulExchange).not.toHaveBeenCalled()
    })

    it('routes a new attachment to human review without enrolling it into a photo-request script', async () => {
        await realOpeningPath()
        mocks.getLead.mockResolvedValue({ ...lead, isNew: true, stage: 'new' })
        const result = await post(inbound({ messageType: 'image', mediaId: 'new-image' }))
        expect(result.status).toBe(200)
        expect(result.body).toMatchObject({ handoff: true, noReply: false })
        expect(mocks.recordMediaHandoff).toHaveBeenCalledTimes(1)
        expect(mocks.callClaude).not.toHaveBeenCalled()
        expect(mocks.completeSuccessfulExchange).not.toHaveBeenCalled()
    })

    it.each([
        ['negative exit', 'לא תודה', 'closed_lost'],
        ['unverified policy', 'מה מדיניות הביטול?', 'handoff'],
        ['customer timing', 'לא עכשיו, אחזור אליכם', 'commit_later'],
        // 8.12.2026: nobody who has not opened a book yet is ready to pay
        // It hands over the free book, so it goes out under the first-reply picture
        ['order request', 'אני רוצה להזמין', 'engaged', 1],
        ['two-book scope', 'כמה יעלו שני ספרים', 'engaged'],
        ['question before checkout', 'רוצה להזמין אבל מתי הספר מגיע?', 'engaged'],
    ])('does not append an opening bundle after a first-message %s', async (_label, text, stage, pictures = 0) => {
        await realOpeningPath()
        mocks.getLead.mockResolvedValue({ ...lead, isNew: true, stage: 'engaged' })

        const result = await post(inbound({ text }))

        expect(result.status).toBe(200)
        expect(result.body.stage).toBe(stage)
        expect(result.body.openingSequenceParts).toEqual([])
        expect(result.body.openingMediaParts).toEqual([])
        expect(result.body.openingMediaCount).toBe(pictures)
        expect(result.body.postOpeningText).toBe('')
        expect(`${result.body.sendText}${result.body.sendImageCaption || ''}`).not.toContain('app.weddingtales.co.il/demo')
        expect(mocks.buildOpeningPlan).not.toHaveBeenCalled()
        expect(mocks.completeSuccessfulExchange).toHaveBeenCalledTimes(1)
    })

    it('tells a lead with a free book where to pay, even when the model asks for a person', async () => {
        await realOpeningPath()
        const turns = [{ role: 'assistant', text: 'פותחים כאן: https://app.weddingtales.co.il/start' }]
        mocks.getLead.mockResolvedValue({ ...lead, eventType: 'bar_mitzvah', turns })
        mocks.parseAgentJson.mockReturnValue({ malformed: false, messages: ['בודקים'], stage: 'handoff', handoff: true, handoffReason: 'x', image: null })

        const result = await post(inbound({ text: 'איך משלמים?' }))

        expect(result.body.handoff).toBe(false)
        expect(result.body.sendText).toContain('https://app.weddingtales.co.il/login')
        expect(result.body.notifyOwner).toContain('קיבלו את הדרך לשלם מתוך הספר')
        expect(mocks.setHuman).not.toHaveBeenCalled()
    })

    it('does not repeat event or date facts captured in the current first message', async () => {
        await realOpeningPath()
        mocks.getLead.mockResolvedValue({ ...lead, isNew: true, stage: 'new' })
        mocks.parseAgentJson.mockReturnValue({
            malformed: false, messages: ['תשובה'], stage: 'engaged', handoff: false,
            image: null, eventType: 'wedding', eventDate: '2026-12-15', callbackPromised: null, followUpAt: null,
        })

        const result = await post(inbound({ text: 'חתונה ב-15/12/2026, כמה עולה?' }))

        expect(result.status).toBe(200)
        // The first-reply picture takes the opening picture's place (8.12.2026)
        expect(mocks.buildOpeningPlan).not.toHaveBeenCalled()
        expect(result.body.openingMedia1Url).toBe('https://app.weddingtales.co.il/first-reply/wedding.jpg')
        expect(result.body.sendImageCaption).toContain('app.weddingtales.co.il/start')
        expect(result.body.sendImageCaption).not.toMatch(/לאיזה אירוע|מתי האירוע|מתי הוא מתקיים/)
        expect(result.body.sendText).toBe('')
        expect(result.body.postOpeningText).toBe('')
        expect(result.body.openingSequenceParts).toEqual([])
    })

    it('does not append evidence when the model hands an otherwise general inquiry to a human', async () => {
        await realOpeningPath()
        mocks.getLead.mockResolvedValue({ ...lead, isNew: true, stage: 'new' })
        mocks.parseAgentJson.mockReturnValue({
            malformed: false, messages: ['נדרשת בדיקה של הצוות.'], stage: 'handoff', handoff: true,
            handoffReason: 'מידע שאינו מופיע בקטלוג', image: null, eventType: null, callbackPromised: null, followUpAt: null,
        })

        const result = await post(inbound({ text: 'האם אפשר לקבל אישור נגישות?' }))

        expect(result.status).toBe(200)
        expect(result.body.handoff).toBe(true)
        expect(result.body.openingSequenceParts).toEqual([])
        expect(result.body.postOpeningText).toBe('')
        expect(mocks.buildOpeningPlan).not.toHaveBeenCalled()
    })

    it('continues a previously promised manual photo handoff through the real runtime', async () => {
        await realOpeningPath()
        mocks.getLead.mockResolvedValue({
            ...lead, openingVariantId: 'A', openingVariantRevision: 1,
            openingFlow: {
                id: 'A', label: 'previous manual promise', revision: 1,
                blocks: [
                    { id: 'photo', type: 'ask_photo', text: 'שלחו תמונה לדוגמה' },
                    { id: 'received', type: 'text', text: 'התמונה התקבלה, הצוות ימשיך כאן בשיחה.' },
                    { id: 'stop', type: 'stop' },
                ],
            },
            openingState: { cursor: 1, waitingFor: 'photo' }, openingStateVersion: 2,
        })

        const result = await post(inbound({ messageType: 'image', mediaId: 'promised-photo' }))

        expect(result.status).toBe(200)
        expect(result.body).toMatchObject({
            stage: 'handoff', handoff: true, followUpAt: null,
            sendText: 'התמונה התקבלה, הצוות ימשיך כאן בשיחה.',
        })
        expect(result.body.notifyOwner).toBeTruthy()
        expect(mocks.callClaude).not.toHaveBeenCalled()
        expect(mocks.loadOpeningVariableVersions).toHaveBeenCalledTimes(1)
        expect(mocks.completeSuccessfulExchange).toHaveBeenCalledWith(expect.objectContaining({
            exchange: expect.objectContaining({
                openingRuntime: expect.objectContaining({
                    expectedStateVersion: 2, enrollment: null, completed: true,
                    captures: expect.objectContaining({ childPhotoReceived: true, childPhotoMediaId: 'promised-photo' }),
                }),
            }),
        }))
    })
})

describe('the owner trying the bot as a lead', () => {
    const TEST_PHONE = '972500000999'
    const owner = text => inbound({ phone: 'owner-token', from: 'owner-token', text })
    const newLead = { isNew: true, stage: 'new', turns: [], followUpCount: 0, imagesSent: [], mediaSent: [] }

    it.each([['בדיקה', 'startOwnerTest'], ['בדיקה.', 'startOwnerTest'], ['סיום', 'stopOwnerTest']])('answers "%s" as a command, without a model', async (text, call) => {
        const result = await post(owner(text))
        expect(mocks[call]).toHaveBeenCalledTimes(1)
        expect(result.body.sendText).toContain('בדיקה')
        expect(mocks.claimInboundEvent).toHaveBeenCalledWith(expect.objectContaining({ phone: 'owner-token' }))
        expect(mocks.callClaude).not.toHaveBeenCalled()
        expect(mocks.parseOwnerCommand).not.toHaveBeenCalled()
    })

    it('says so when the test could not be opened', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        mocks.startOwnerTest.mockRejectedValue(new Error('down'))
        const result = await post(owner('בדיקה'))
        expect(result.body.sendText).toContain('לא הצלחתי')
    })

    it('runs the owner message as a new lead under the test number while the test is open', async () => {
        prepareDecisionPath()
        mocks.ownerTestActive.mockResolvedValue(true)
        mocks.getLead.mockResolvedValue({ ...newLead })
        const result = await post(owner('מעניין אותי ספר ברכות לבר מצווה'))
        expect(mocks.claimInboundEvent).toHaveBeenCalledWith(expect.objectContaining({ phone: TEST_PHONE }))
        expect(mocks.getLead).toHaveBeenCalledWith(TEST_PHONE)
        expect(mocks.decideSalesTurn).toHaveBeenCalledWith(expect.objectContaining({ lead: expect.objectContaining({ isNew: true }) }))
        expect(result.body.sendText).toBe('model draft')
        // An older chat in BusinessOS, or a customer record, must not turn the test lead into someone known.
        expect(mocks.readPriorConversationContext).not.toHaveBeenCalled()
        expect(mocks.findCustomerByPhone).not.toHaveBeenCalled()
        expect(mocks.scheduleCustomerCapture).not.toHaveBeenCalled()
        expect(mocks.noteOwnerWrote).toHaveBeenCalled()
        expect(mocks.touchOwnerTest).toHaveBeenCalled()
    })

    it.each([
        ['דוח', { action: 'digest', phone: null }],
        ['שקט 0501234567', { action: 'pause', phone: '0501234567' }],
        ['שלח 12', null],
    ])('still obeys "%s" in the middle of a test', async (text, command) => {
        mocks.ownerTestActive.mockResolvedValue(true)
        mocks.parseOwnerCommand.mockReturnValue(command)
        mocks.decideDraft.mockResolvedValue('בוצע')
        mocks.listLeads.mockResolvedValue([])
        await post(owner(text))
        expect(mocks.claimInboundEvent).toHaveBeenCalledWith(expect.objectContaining({ phone: 'owner-token' }))
        expect(mocks.callClaude).not.toHaveBeenCalled()
    })

    it('reads a bare command word in a test as something the lead said', async () => {
        prepareDecisionPath()
        mocks.ownerTestActive.mockResolvedValue(true)
        mocks.parseOwnerCommand.mockReturnValue({ action: 'pause', phone: null })
        await post(owner('stop'))
        expect(mocks.claimInboundEvent).toHaveBeenCalledWith(expect.objectContaining({ phone: TEST_PHONE }))
    })

    it('keeps the owner commands when no test is open', async () => {
        const result = await post(owner('היי'))
        expect(mocks.claimInboundEvent).toHaveBeenCalledWith(expect.objectContaining({ phone: 'owner-token' }))
        expect(mocks.parseOwnerCommand).toHaveBeenCalledWith('היי')
        expect(result.body.sendText).toBe('')
        expect(mocks.callClaude).not.toHaveBeenCalled()
    })

    it('treats the owner as the owner when the test state cannot be read', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        mocks.ownerTestActive.mockRejectedValue(new Error('down'))
        await post(owner('היי'))
        expect(mocks.claimInboundEvent).toHaveBeenCalledWith(expect.objectContaining({ phone: 'owner-token' }))
        expect(mocks.callClaude).not.toHaveBeenCalled()
    })

    it('ignores the echo of its own answer during a test', async () => {
        mocks.ownerTestActive.mockResolvedValue(true)
        const result = await post(inbound({ businessPhone: 'business-token', from: 'business-token', to: 'owner-token', phone: 'owner-token', text: 'model draft', field: 'smb_message_echoes' }))
        expect(mocks.setHuman).not.toHaveBeenCalled()
        expect(mocks.callClaude).not.toHaveBeenCalled()
        expect(result.body.shouldSend).toBe(false)
    })

    it('answers a sample photo in a test without queuing a drawing', async () => {
        mocks.ownerTestActive.mockResolvedValue(true)
        mocks.getLead.mockResolvedValue({ ...newLead, isNew: false, stage: 'engaged', designSample: { kind: 'sign', status: 'offered', offeredAt: Date.now() } })
        const result = await post(inbound({ phone: 'owner-token', from: 'owner-token', messageType: 'image', mediaId: 'media-token' }))
        expect(mocks.receiveSamplePhoto).not.toHaveBeenCalled()
        expect(mocks.notifyOwnerOfPhoto).not.toHaveBeenCalled()
        expect(result.body.sendText).toContain('בבדיקה')
    })

    it('sends the owner both follow-up wordings on "תזכורת", also during a test', async () => {
        mocks.ownerTestActive.mockResolvedValue(true)
        const result = await post(owner('תזכורת'))
        expect(mocks.sendNudgePreview).toHaveBeenCalledWith('owner-token')
        expect(mocks.claimInboundEvent).toHaveBeenCalledWith(expect.objectContaining({ phone: 'owner-token' }))
        expect(result.body.sendText).toContain('כבוי')
        expect(mocks.callClaude).not.toHaveBeenCalled()
    })

    it('says the follow-up is on when it is', async () => {
        mocks.readNudgeSwitch.mockResolvedValue({ enabled: true, sinceMs: 5 })
        const result = await post(owner('תזכורת'))
        expect(result.body.sendText).toContain('פעילה')
    })

    it('tells the owner why the preview could not be sent', async () => {
        mocks.sendNudgePreview.mockResolvedValue({ ok: false, code: 190 })
        const result = await post(owner('תזכורת'))
        expect(result.body.sendText).toContain('190')
        expect(result.body.sendText).toContain('לא נשלחה')
    })

    it('does not send the preview for a customer who writes the word', async () => {
        prepareDecisionPath()
        await post(inbound({ text: 'תזכורת' }))
        expect(mocks.sendNudgePreview).not.toHaveBeenCalled()
    })

    it('leaves a customer who writes the word as a customer', async () => {
        prepareDecisionPath()
        await post(inbound({ text: 'בדיקה' }))
        expect(mocks.startOwnerTest).not.toHaveBeenCalled()
        expect(mocks.ownerTestActive).not.toHaveBeenCalled()
        expect(mocks.claimInboundEvent).toHaveBeenCalledWith(expect.objectContaining({ phone: 'test-phone-token' }))
    })
})

// 12.12.2026, the owner: bar and bat mitzvah leads are on a track of their own. Run with the real
// policy, to see what is actually handed to Make for sending.
describe('the bar mitzvah track, as sent', () => {
    const fresh = { isNew: true, stage: 'new', turns: [], followUpCount: 0, imagesSent: [], mediaSent: [] }
    async function real(held) {
        const policy = await vi.importActual('@/lib/salesAgent/decisionPolicy')
        prepareDecisionPath()
        mocks.getLead.mockResolvedValue(held)
        for (const name of ['decideSalesTurn', 'enforceSalesReply', 'buildDeterministicSalesReply']) mocks[name].mockImplementation(policy[name])
        mocks.readDesignSettings.mockResolvedValue({ enabled: true, testPhones: [] })
        mocks.markSampleOffered.mockResolvedValue(undefined)
    }
    const saved = () => mocks.completeSuccessfulExchange.mock.calls[0][0].exchange.parsed

    it('a new lead gets one picture with the words and the sample offer under it, and nothing else', async () => {
        await real(fresh)

        const result = await post(inbound({ text: 'מעניין אותי ספר ברכות לבר מצווה' }))

        const caption = result.body.sendImageCaption
        expect(result.body.sendImage).toBe('https://app.weddingtales.co.il/first-reply/bar_mitzvah_noam.jpg')
        expect(caption).toContain('https://app.weddingtales.co.il/demo')
        // 13.12: one easy question, the son's name, and it closes the message.
        expect(caption.endsWith('\n\nאיך קוראים לבן? שלחו שם, ותקבלו כאן את הכריכה עם השם, בלי עלות.')).toBe(true)
        expect(caption).not.toMatch(/מתי האירוע|תמונה של/)
        expect(caption).not.toMatch(/₪|690|990|\/start/)
        expect(result.body.sendText).toBe('')
        expect(result.body.openingSequenceParts).toEqual([])
        expect(result.body.send).toEqual([caption])
        expect(mocks.buildOpeningPlan).not.toHaveBeenCalled()
        expect(mocks.prepareOpeningRuntime).not.toHaveBeenCalled()
        expect(mocks.markSampleOffered).toHaveBeenCalledWith('test-phone-token', 'bar')
        expect(saved().offer).toBe('mitzvah_990')
    })

    // The ad's headline reaches us with the first message, so a lead who deleted the prepared
    // words is still sold on the right track, before the free book is ever offered.
    it.each([
        ['ספר ברכות לבר מצווה', 'bar', 'איך קוראים לבן?', 'bar_mitzvah_noam'],
        // The words on the live ad.
        ['ספר הברכות לבר המצווה', 'bar', 'איך קוראים לבן?', 'bar_mitzvah_noam'],
        ['ספר ברכות לבת מצווה', 'bat', 'איך קוראים לבת?', 'bat_mitzvah'],
    ])('«היי» from the ad «%s» is on the track', async (headline, kind, child, picture) => {
        await real(fresh)

        const result = await post(inbound({ text: 'היי אשמח לפרטים', referral: { headline } }))

        const caption = result.body.sendImageCaption
        expect(result.body.sendImage).toBe(`https://app.weddingtales.co.il/first-reply/${picture}.jpg`)
        expect(caption).toContain(child)
        expect(caption).not.toMatch(/₪|690|990|\/start|בחינם/)
        expect(mocks.markSampleOffered).toHaveBeenCalledWith('test-phone-token', kind)
        expect(saved().offer).toBe('mitzvah_990')
        expect(saved().eventType).toBe(`${kind}_mitzvah`)
    })

    it('writes down what the ad said, so a real tap can be checked', async () => {
        await real(fresh)
        const log = vi.spyOn(console, 'log').mockImplementation(() => {})

        await post(inbound({ text: 'היי', referral: { headline: 'ספר ברכות לבר מצווה' } }))

        expect(log).toHaveBeenCalledWith('[sales-agent] first message from an ad', { headline: 'ספר ברכות לבר מצווה', track: 'mitzvah_990' })
        log.mockRestore()
    })

    it('an ad for both gets the track without guessing which child', async () => {
        await real(fresh)

        const result = await post(inbound({ text: 'היי', referral: { headline: 'ספר ברכות לבר/בת מצווה' } }))

        expect(result.body.sendImageCaption).toContain('איך קוראים לילד? שלחו שם')
        expect(saved().offer).toBe('mitzvah_990')
        expect(saved().eventType || null).toBeNull()
    })

    it('asks the daughter\'s name in her own words', async () => {
        await real(fresh)

        const result = await post(inbound({ text: 'מעניין אותי ספר ברכות לבת מצווה' }))

        expect(result.body.sendImageCaption).toContain('איך קוראים לבת? שלחו שם, ותקבלו כאן את הכריכה עם השם, בלי עלות.')
    })

    it('without a sample to offer, the date stays the closing question', async () => {
        await real(fresh)
        mocks.readDesignSettings.mockResolvedValue({ enabled: false, testPhones: [] })

        const result = await post(inbound({ text: 'מעניין אותי ספר ברכות לבר מצווה' }))

        expect(result.body.sendImageCaption.endsWith('\nמתי האירוע?')).toBe(true)
        expect(result.body.sendImageCaption).not.toContain('איך קוראים')
        expect(mocks.markSampleOffered).not.toHaveBeenCalled()
    })

    it.each([
        ['a lead who names another event', 'ספר ליום הולדת', 'ספר ברכות לבר מצווה'],
        ['another ad', 'היי', 'ספר ברכות מהאורחים'],
        ['an ad that names other events too', 'היי', 'ספר ברכות לחתונה, לבר מצווה וליום הולדת'],
    ])('%s is not', async (_, text, headline) => {
        await real(fresh)

        const result = await post(inbound({ text, referral: { headline } }))

        expect(result.body.sendImageCaption).toContain('https://app.weddingtales.co.il/start')
        expect(saved()).not.toHaveProperty('offer')
    })

    // 13.12, the owner: whenever the link is sent, the picture goes with it, as one message.
    describe('a later reply that carries the link', () => {
        const talking = extra => ({
            isNew: false, stage: 'engaged', offer: 'mitzvah_990', eventType: 'bar_mitzvah', followUpCount: 0, imagesSent: [], mediaSent: [],
            turns: [{ role: 'user', text: 'כמה עולה ספר לבר מצווה?' }, { role: 'assistant', text: '990 ₪. מתי האירוע?' }],
            designSample: { status: 'ready', kind: 'bar', offeredAt: 1 }, ...extra,
        })
        const model = () => mocks.parseAgentJson.mockReturnValue({
            malformed: false, messages: ['בשמחה, הנה: https://app.weddingtales.co.il/demo'], stage: 'engaged', handoff: false,
            image: null, eventType: null, callbackPromised: null, followUpAt: null,
        })

        it('leaves as the picture with the words under it', async () => {
            await real(talking())
            model()

            const result = await post(inbound({ text: 'אפשר לראות דוגמה?' }))

            const caption = result.body.sendImageCaption
            expect(result.body.sendImage).toBe('https://app.weddingtales.co.il/first-reply/bar_mitzvah_noam.jpg')
            expect(caption).toContain('https://app.weddingtales.co.il/demo')
            expect(result.body.sendText).toBe('')
            expect(result.body.send).toEqual([caption])
            expect(result.body.openingSequenceParts).toEqual([])
            expect(result.body.openingMedia1Url).toBe(result.body.sendImage)
            expect(result.body.openingMedia1Caption).toBe(caption)
        })

        it('is words alone for a lead who already has the picture', async () => {
            await real(talking({ mediaSent: ['first_card_bar_mitzvah'] }))
            model()

            const result = await post(inbound({ text: 'אפשר לראות דוגמה?' }))

            expect(result.body.sendImage).toBeNull()
            expect(result.body.sendText).toContain('https://app.weddingtales.co.il/demo')
        })
    })

    // A first message that asked something got no offer; it comes on a later turn, in the same words.
    it('offers the sample on a later turn by asking for the name, never for a photo', async () => {
        await real({
            isNew: false, stage: 'engaged', offer: 'mitzvah_990', eventType: 'bar_mitzvah', followUpCount: 0, imagesSent: [], mediaSent: [],
            turns: [{ role: 'user', text: 'ספר לבר מצווה, איזה נייר?' }, { role: 'assistant', text: 'נייר איכותי.' }],
        })
        mocks.parseAgentJson.mockReturnValue({
            malformed: false, messages: ['האורחים סורקים וכותבים מהטלפון.'], stage: 'engaged', handoff: false,
            image: null, eventType: null, callbackPromised: null, followUpAt: null,
        })

        const result = await post(inbound({ text: 'ואיך האורחים כותבים?' }))

        const words = result.body.send.join('\n')
        expect(words).toContain('קישור אחד לשיתוף')
        expect(words).toContain('איך קוראים לבן? שלחו שם')
        expect(words).not.toMatch(/תמונה שלו|מתי האירוע/)
        expect(mocks.markSampleOffered).toHaveBeenCalledWith('test-phone-token', 'bar')
    })

    // 13.12, the owner: the name alone is enough for the sign sample.
    describe('the name they send back', () => {
        // The caption as the first reply really ends.
        const card = 'היי, מזל טוב! 🎉\nהכי קל לראות: https://app.weddingtales.co.il/demo\n\nאיך קוראים לבן? שלחו את השם ונעצב לכם דוגמה של שלט "ברכו את" איתו, ללא עלות.'
        const waiting = {
            isNew: false, stage: 'engaged', offer: 'mitzvah_990', eventType: 'bar_mitzvah', followUpCount: 0, imagesSent: [], mediaSent: [],
            designSample: { status: 'offered', kind: 'bar', offeredAt: Date.now() - 1000 },
            turns: [{ role: 'user', text: 'מעניין אותי ספר ברכות לבר מצווה' }, { role: 'assistant', text: card }],
        }
        const modelSays = (name, words = 'רשמתי, מחכים לתמונה.') => mocks.parseAgentJson.mockReturnValue({
            malformed: false, messages: [words], stage: 'engaged', handoff: false, image: null,
            eventType: null, callbackPromised: null, followUpAt: null, celebrantName: name,
        })
        // 14.12 the reply to the name spelled out the two ways; since 23.12 the opening does, so it only
        // asks which suits them.
        const LINK_ONLY = 'מקבלים קישור לשיתוף, ואליו כולם מעלים ברכות ותמונות לספר. בנוסף יש אזור אישי, שבו מנהלים את הברכות ובוחרים את עיצוב הספר. אחרי זה הספר מודפס ומגיע עד הבית 📖'
        const answer = 'איזה כיף 🙂 ככה הכריכה של איתמר יכולה להיראות.\n\nמה מתאים לכם יותר: הספר כבר באירוע, או אחריו, עם המעמדים?\n\nמתי האירוע?'

        it('opens the request, tells the owner and answers in fixed words', async () => {
            await real(waiting)
            modelSays('איתמר')
            mocks.requestNameSample.mockResolvedValue({ id: 'sample-1', repeat: false })

            const result = await post(inbound({ text: 'איתמר' }))

            expect(mocks.requestNameSample).toHaveBeenCalledWith(expect.objectContaining({ phone: 'test-phone-token', childName: 'איתמר' }))
            expect(mocks.notifyOwnerOfPhoto).toHaveBeenCalledWith(expect.stringMatching(/שם לדוגמה של כריכה ושלט[\s\S]*איתמר/))
            // The words and the picture they speak of, on the same turn (28.12.2026).
            expect(result.body.send).toEqual([answer])
            expect(result.body.sendImage).toContain('/api/og/name-cover?name=')
            expect(result.body.openingMedia1Url).toBe(result.body.sendImage)
            expect(result.body.handoff).toBe(false)
        })

        // Names that are also everyday words.
        it.each(['אור', 'טל', 'בר', 'חן', 'שי', 'גיל', 'שחר'])('takes «%s» as a name', async name => {
            await real(waiting)
            modelSays(name)
            mocks.requestNameSample.mockResolvedValue({ id: 'sample-1', repeat: false })

            const result = await post(inbound({ text: name }))

            expect(mocks.requestNameSample).toHaveBeenCalledWith(expect.objectContaining({ childName: name }))
            expect(result.body.send.join(' ')).toContain(`הכריכה של ${name}`)
        })

        // 14.12: a kindergarten age came in through the bar mitzvah ad and was carried on as one.
        it('takes a child who is not of mitzvah age off the mitzvah track', async () => {
            await real(waiting)
            modelSays('נדב')
            mocks.requestNameSample.mockResolvedValue({ id: 'sample-1', repeat: false })

            const result = await post(inbound({ text: 'נדב, חוגג 4' }))

            expect(result.body.send.join('\n')).toContain('מזל טוב ליום ההולדת 🎉 ככה הכריכה של נדב יכולה להיראות')
            expect(result.body.send.join('\n')).toContain(LINK_ONLY)
            expect(result.body.send.join('\n')).not.toContain('מעמדי')
            expect(mocks.completeSuccessfulExchange.mock.calls.at(-1)[0].exchange.parsed.eventType).toBe('birthday')
        })

        it('answers what they also asked, with what they get', async () => {
            await real(waiting)
            modelSays('איתמר', 'האורחים סורקים וכותבים.')
            mocks.requestNameSample.mockResolvedValue({ id: 'sample-1', repeat: false })

            const result = await post(inbound({ text: 'איתמר. ואיך האורחים כותבים?' }))

            expect(mocks.requestNameSample).toHaveBeenCalled()
            expect(result.body.send.join(' ')).toContain('קישור אחד לשיתוף')
        })

        it('promises nothing when the request cannot be saved', async () => {
            await real(waiting)
            modelSays('איתמר', 'רשמתי.')
            mocks.requestNameSample.mockRejectedValue(new Error('down'))
            const log = vi.spyOn(console, 'error').mockImplementation(() => {})

            const result = await post(inbound({ text: 'איתמר' }))

            expect(result.body.send.join(' ')).not.toContain('נעצב')
            expect(mocks.notifyOwnerOfPhoto).not.toHaveBeenCalled()
            log.mockRestore()
        })

        it('does nothing with a word that is not a name', async () => {
            await real(waiting)
            modelSays('תודה', 'בכיף.')

            await post(inbound({ text: 'תודה' }))

            expect(mocks.requestNameSample).not.toHaveBeenCalled()
        })

        it('in the owner test answers the same and queues nothing', async () => {
            await real(waiting)
            modelSays('איתמר')
            mocks.ownerTestActive.mockResolvedValue(true)

            const result = await post(inbound({ phone: 'owner-token', from: 'owner-token', text: 'איתמר' }))

            expect(mocks.requestNameSample).not.toHaveBeenCalled()
            expect(mocks.notifyOwnerOfPhoto).not.toHaveBeenCalled()
            expect(result.body.send).toEqual([answer])
        })
    })

    it('a new birthday lead is not marked', async () => {
        await real(fresh)

        const result = await post(inbound({ text: 'ספר ברכות ליום הולדת' }))

        expect(result.body.sendImageCaption).toContain('https://app.weddingtales.co.il/start')
        expect(saved()).not.toHaveProperty('offer')
    })

    // 15.12: two messages seconds apart ran at the same time; the second opened the chat a second time.
    it('reads the lead only after the earlier message of the same person has been answered', async () => {
        await real(fresh)
        const order = []
        mocks.waitForEarlierInbound.mockImplementation(async () => { order.push('wait'); return 0 })
        mocks.getLead.mockImplementation(async () => { order.push('read'); return fresh })

        await post(inbound({ text: 'ספר ברכות ליום הולדת' }))

        expect(mocks.waitForEarlierInbound).toHaveBeenCalledWith({ eventId: expect.anything(), phone: 'test-phone-token' })
        expect(order.slice(0, 2)).toEqual(['wait', 'read'])
    })
})

// 23.12.2026: an existing customer gets the one link of their book. It needs no password, so any doubt means none.
describe('the link of the book, for an existing customer', () => {
    const TOKEN = 'T'.repeat(43)
    const NO_LINK = 'היי! את ההודעה העברתי להצוות, נחזור אליך בקרוב 🙏'
    const ask = extra => post(inbound({ text: 'איפה הספר שלי?', ...extra }))

    beforeEach(() => {
        mocks.findCustomerByPhone.mockResolvedValue({ weddingId: 'w1', ownerName: 'לקוח בדיקה' })
        mocks.matchBookOfPhone.mockResolvedValue({ weddingId: 'w1' })
    })

    it('sends the link of the one book of this number', async () => {
        const { body } = await ask()

        expect(body.sendText).toBe(`היי! הנה הקישור לניהול הספר שלכם: https://app.weddingtales.co.il/manage/${TOKEN}\nהוא נכנס בלי סיסמה, אז כדאי לשמור אותו אצלכם. את ההודעה עצמה העברתי להצוות, נחזור אליך בקרוב 🙏`)
        expect(body).toMatchObject({ customer: true, handoff: true, shouldSend: true })
        expect(mocks.matchBookOfPhone).toHaveBeenCalledWith('test-phone-token')
        expect(mocks.ownerManageLink).toHaveBeenCalledWith('w1', expect.objectContaining({ by: 'bot', byPhone: true }))
    })

    it('keeps the link out of the event record, the owner ping and the log', async () => {
        const said = ['log', 'warn', 'error'].map(level => vi.spyOn(console, level).mockImplementation(() => {}))
        const { body } = await ask({ text: `זה לא נפתח https://app.weddingtales.co.il/manage/${TOKEN}` })

        expect(body.sendText).toContain(TOKEN)
        expect(body.notifyOwner).not.toContain(TOKEN)
        expect(JSON.stringify(mocks.completeInboundEvent.mock.calls)).not.toContain(TOKEN)
        expect(JSON.stringify(said.map(spy => spy.mock.calls))).not.toContain(TOKEN)
    })

    it('sends it when the lead record names the same book', async () => {
        mocks.getLead.mockResolvedValue({ ...lead, stage: 'closed_won', weddingId: 'w1' })
        expect((await ask()).body.sendText).toContain(TOKEN)
    })

    it.each([
        ['no book', () => mocks.matchBookOfPhone.mockResolvedValue({ weddingId: null, why: 'none' }), 'אין ספר על המספר הזה', false],
        ['several books', () => mocks.matchBookOfPhone.mockResolvedValue({ weddingId: null, why: 'several' }), 'יש כמה ספרים על המספר הזה', false],
        ['a lead record that names another book', () => mocks.getLead.mockResolvedValue({ ...lead, stage: 'closed_won', weddingId: 'w9' }), 'בשיחה רשום ספר אחר', false],
        ['a failed search', () => mocks.matchBookOfPhone.mockRejectedValue(new Error('down')), 'תקלה', false],
        ['a book that changed owner', () => mocks.ownerManageLink.mockRejectedValue(Object.assign(new Error('x'), { code: 'PHONE_UNCONFIRMED' })), 'הספר עבר לבעלים אחרים', true],
        ['a link that could not be made', () => mocks.ownerManageLink.mockRejectedValue(new Error('down')), 'תקלה', true],
    ])('sends no link with %s, and tells the owner why', async (_, given, why, asked) => {
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        given()

        const { body } = await ask()

        expect(body.sendText).toBe(NO_LINK)
        expect(body.shouldSend).toBe(true)
        expect(body.notifyOwner).toContain('קישור לניהול הספר לא נשלח')
        expect(body.notifyOwner).toContain(why)
        expect(mocks.ownerManageLink).toHaveBeenCalledTimes(asked ? 1 : 0)
    })

    // Exactly what was sent before there was one link (dbbb3f9).
    const OLD = 'היי! אם אתם מחפשים את הקישור לספר או את הכניסה לאזור האישי: https://app.weddingtales.co.il/login (כותבים את המייל ומקבלים קישור כניסה). את ההודעה עצמה העברתי להצוות, נחזור אליך בקרוב 🙏'
    const named = weddingId => mocks.getLead.mockResolvedValue({ ...lead, stage: 'closed_won', weddingId })

    it.each([
        ['the one book of the number', () => mocks.matchBookOfPhone.mockResolvedValue({ weddingId: 'w1', foreign: true })],
        ['all the books of the number', () => mocks.matchBookOfPhone.mockResolvedValue({ weddingId: null, why: 'several', foreign: true })],
        ['a book known only from the conversation', () => { mocks.matchBookOfPhone.mockResolvedValue({ weddingId: null, why: 'none' }); named('w9'); mocks.isForeignBook.mockResolvedValue(true) }],
    ])('says what it always said when %s is in another language', async (_, given) => {
        given()
        const { body } = await ask()
        expect(body.sendText).toBe(OLD)
        expect(body.notifyOwner).toContain('לקוח קיים כתב — הבוט לא מכר לו, השיחה שלך')
        expect(body.notifyOwner).not.toContain('לא נשלח')
        expect(mocks.ownerManageLink).not.toHaveBeenCalled()
    })

    it('does not speak of another language when only one of two books is', async () => {
        mocks.matchBookOfPhone.mockResolvedValue({ weddingId: 'w1', foreign: true })
        named('w9')
        expect((await ask()).body.sendText).toBe(NO_LINK)
    })

    it('does not keep the customer waiting for a database that does not answer', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        try {
            mocks.matchBookOfPhone.mockReturnValue(new Promise(() => {}))
            const waiting = ask()
            await vi.waitFor(() => expect(mocks.matchBookOfPhone).toHaveBeenCalled())
            await vi.advanceTimersByTimeAsync(5_000)
            expect((await waiting).body.sendText).toBe(NO_LINK)
        } finally {
            vi.useRealTimers()
        }
    })

    it('neither looks for a book nor makes a link in the owner test', async () => {
        mocks.ownerTestActive.mockResolvedValue(true)
        mocks.getLead.mockResolvedValue({ ...lead, stage: 'closed_won' })

        const { body } = await ask({ phone: 'owner-token' })

        expect(body.sendText).toBe(NO_LINK)
        expect(mocks.matchBookOfPhone).not.toHaveBeenCalled()
        expect(mocks.ownerManageLink).not.toHaveBeenCalled()
    })

    it('leaves the print request as it was', async () => {
        const { body } = await ask({ text: 'היי, פתחתי ספר ברכות באתר ואשמח להדפיס אותו (הספר של רות)' })

        expect(body.sendText).toContain('/login')
        expect(mocks.ownerManageLink).not.toHaveBeenCalled()
    })
})

describe('a planned review message', () => {
    beforeEach(prepareDecisionPath)

    it('is cancelled when the lead writes, with the lead the route read', async () => {
        const result = await post(inbound({ text: 'יש לי שאלה' }))
        expect(result.status).toBe(200)
        expect(mocks.cancelPlanOnInbound).toHaveBeenCalledTimes(1)
        expect(mocks.cancelPlanOnInbound).toHaveBeenCalledWith('test-phone-token', lead)
    })
    // Someone who opened a free book is found by phone and leaves through the existing-customer door.
    it('is cancelled before the route takes the existing-customer way out', async () => {
        const { cancelPlanOnInbound } = await vi.importActual('@/lib/salesAgent/leadReviewPlan')
        const stored = { ...lead, isNew: false, review: { status: 'approved', message: 'טיוטה', basedOnInboundMs: 1 } }
        const updates = []
        const db = {
            collection: () => ({ doc: id => ({ id }) }),
            runTransaction: work => work({ get: async () => ({ exists: true, data: () => stored }), update: (ref, patch) => updates.push({ id: ref.id, patch }) }),
        }
        const order = []
        mocks.cancelPlanOnInbound.mockImplementationOnce(async (phone, read) => {
            const done = await cancelPlanOnInbound(phone, read, { db, nowMs: 1000 })
            order.push('cancelled')
            return done
        })
        mocks.setHuman.mockImplementationOnce(async () => { order.push('human') })
        mocks.getLead.mockResolvedValue(stored)
        mocks.findCustomerByPhone.mockResolvedValue({ weddingId: 'open-book', ownerName: null })

        const result = await post(inbound({ text: 'איך מוסיפים ברכה?' }))

        expect(result.body).toMatchObject({ customer: true, handoff: true })
        expect(order).toEqual(['cancelled', 'human'])
        expect(updates).toEqual([{ id: 'test-phone-token', patch: { 'review.status': 'cancelled', 'review.cancelledBy': 'inbound', 'review.cancelledAtMs': 1000, 'review.whenMs': null } }])
    })
    it('does not cost the lead an answer when the cancel fails', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        const before = await post(inbound({ text: 'יש לי שאלה' }))
        mocks.cancelPlanOnInbound.mockRejectedValue(new Error('down'))
        const after = await post(inbound({ text: 'יש לי שאלה' }))
        expect(after).toEqual(before)
    })
    it('waits a second and a half for a cancel that hangs, and then answers', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        const before = await post(inbound({ text: 'יש לי שאלה' }))
        mocks.cancelPlanOnInbound.mockReturnValue(new Promise(() => {}))
        const startedAt = Date.now()
        const after = await post(inbound({ text: 'יש לי שאלה' }))
        expect(after).toEqual(before)
        expect(Date.now() - startedAt).toBeGreaterThanOrEqual(1400)
        expect(Date.now() - startedAt).toBeLessThan(3500)
        expect(mocks.recordOptOutOnInbound).toHaveBeenCalledTimes(2)
    })
    it('hands every message of the lead to the refusal record, even when the cancel fails', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        mocks.cancelPlanOnInbound.mockRejectedValue(new Error('down'))
        await post(inbound({ text: 'לא רלוונטי, תודה' }))
        expect(mocks.recordOptOutOnInbound).toHaveBeenCalledWith('test-phone-token', lead, 'לא רלוונטי, תודה')
    })
    it('does not cost the lead an answer when the refusal is not recorded', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        const before = await post(inbound({ text: 'יש לי שאלה' }))
        mocks.recordOptOutOnInbound.mockRejectedValue(new Error('down'))
        expect(await post(inbound({ text: 'יש לי שאלה' }))).toEqual(before)
    })
    describe('when the message arrives late', () => {
        const late = (over = {}) => {
            vi.useFakeTimers()
            vi.setSystemTime(new Date('2026-10-17T20:30:00.000Z'))
            return post(inbound({ occurredAt: '2026-10-17T20:10:00.000Z', ...over }))
        }
        const silent = result => {
            expect(result.status).toBe(200)
            expectEmptyDeliveryEnvelope(result.body, { ok: true, handoff: false, noReply: true, skipped: 'stale-inbound' })
            expect(mocks.sendInboundSequenceDirect).not.toHaveBeenCalled()
            expect(mocks.callClaude).not.toHaveBeenCalled()
        }

        it('is cancelled too, a refusal is recorded, and the bot stays silent', async () => {
            silent(await late({ text: 'הסר' }))
            expect(mocks.cancelPlanOnInbound).toHaveBeenCalledWith('test-phone-token', lead)
            expect(mocks.recordOptOutOnInbound).toHaveBeenCalledWith('test-phone-token', lead, 'הסר')
        })
        it.each(['getLead', 'cancelPlanOnInbound', 'recordOptOutOnInbound'])('ends the same way when %s fails', async name => {
            vi.spyOn(console, 'error').mockImplementation(() => {})
            mocks[name].mockRejectedValue(new Error('down'))
            silent(await late({ text: 'הסר' }))
            expect(mocks.completeInboundEvent).toHaveBeenCalledTimes(1)
        })
        it('is not touched by a late echo of our own message', async () => {
            await late({ text: 'תשובה', from: 'business-token', businessPhone: 'business-token', to: 'test-phone-token' })
            expect(mocks.getLead).not.toHaveBeenCalled()
            expect(mocks.cancelPlanOnInbound).not.toHaveBeenCalled()
        })
        it('is not touched by an empty text event, as on time', async () => {
            silent(await late({ text: '' }))
            expect(mocks.cancelPlanOnInbound).not.toHaveBeenCalled()
        })
    })
    it('is not touched by the echo of our own message', async () => {
        await post(inbound({ text: 'תשובה', from: 'business-token', businessPhone: 'business-token', to: 'test-phone-token' }))
        expect(mocks.cancelPlanOnInbound).not.toHaveBeenCalled()
        expect(mocks.recordOptOutOnInbound).not.toHaveBeenCalled()
    })
})
