import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEMO } from '@/lib/salesAgent/catalog'
import { MITZVAH_OFFER } from '@/lib/salesAgent/mitzvahTrack'
import { TIMING_LINE } from '@/lib/salesAgent/mitzvah'
import { INBOUND_HEARTBEAT_BUDGET_MS } from '@/lib/salesAgent/circuitBreaker'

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
const taliMail = vi.hoisted(() => ({ mailTaliAlert: vi.fn() }))
vi.mock('@/lib/salesAgent/taliMail', () => taliMail)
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

import { detailsIn, taliOffer, taliTurn } from '@/lib/salesAgent/tali'

// ── Tali (24.12.2026) ────────────────────────────────────────────────
const OFFER = taliOffer()
const PAY = OFFER.link
const fresh = { isNew: true, stage: 'new', turns: [], followUpCount: 0, imagesSent: [], mediaSent: [] }
const known = tali => ({ ...lead, ...(tali ? { tali } : {}) })
let n = 0
async function say(text, state = fresh, extra = {}) {
    mocks.getLead.mockResolvedValue(state)
    const { body } = await post(inbound({ text, providerMessageId: `wamid-tali-${++n}`, ...extra }))
    const exchange = mocks.completeSuccessfulExchange.mock.calls.at(-1)?.[0]?.exchange
    return { body, parsed: exchange?.parsed, text: body.sendText }
}
const BANNED = [/(?<!\d)690(?!\d)/, /690\s*\+\s*90/, /1[,.]?490/, /מתי לחזור/, /אני בר(?![א-ת])/, /מקדמה/, /בחינם/, /weddingtales\.co\.il\/start/]
const clean = text => BANNED.forEach(pattern => expect(text).not.toMatch(pattern))
const questions = text => (text.match(/\?(?=\s|$)/g) || []).length

describe('Tali sales flow', () => {
    beforeEach(() => { process.env.TALI_FLOW_ENABLED = 'true'; prepareDecisionPath() })
    afterEach(() => { delete process.env.TALI_FLOW_ENABLED })

    it('opens a bar mitzvah chat short and warm, with one question for the name and the date', async () => {
        const r = await say('מעניין אותי ספר ברכות לבר מצווה')
        expect(r.text).toBe([
            'היי, מזל טוב! 🤍',
            'כאן טלי, העוזרת הדיגיטלית של Wedding Tales. כל הברכות והתמונות מהבר מצווה נכנסות לספר שנשאר אצלכם לתמיד.',
            'איך קוראים לבן, ומתי בר המצווה?\nאכין לכם מיד את הכריכה עם השם שלו.',
        ].join('\n\n'))
        expect(questions(r.text)).toBe(1)
        expect(r.body.shouldSend).toBe(true)
        expect(r.body.openingMediaCount).toBe(0)
        expect(r.parsed.tali.asked).toBe('details')
        expect(mocks.callClaude).not.toHaveBeenCalled()
        clean(r.text)
    })
    it('opens a bat mitzvah chat for a daughter', async () => {
        const r = await say('מעניין אותי ספר ברכות לבת מצווה')
        expect(r.text).toContain('מהבת מצווה')
        expect(r.text).toContain('איך קוראים לבת, ומתי בת המצווה?')
        clean(r.text)
    })
    it('opens any other chat with the general words', async () => {
        const r = await say('היי')
        expect(r.text).toMatch(/איזה אירוע אתם חוגגים, ומתי\?$/)
        expect(r.text).not.toContain('₪')
        clean(r.text)
    })
    // 28.12.2026: the first message the bot could not read (a button tap, an unsupported type).
    it('says so and asks one question when the first message could not be read', async () => {
        const r = await say('', fresh, { messageType: 'unsupported', providerType: 'unsupported' })
        expect(r.text).toContain('לא נפתחה אצלי')
        expect(r.text).toContain('איזה אירוע אתם חוגגים')
        clean(r.text)
    })
    const coverOf = r => r.body.openingSequenceParts.filter(p => p.kind === 'image')
    const barLeadAsked = async () => (await say('מעניין אותי ספר ברכות לבר מצווה')).parsed.tali
    it.each([
        'עידו 14.3', 'עידו, 14/3/27', '14.3 עידו', 'עידו בפברואר', 'עידו ב12 למרץ', 'קוראים לו עידו ובר המצווה ב-14.3',
        'עידו\nאחרי פסח', 'היי, עידו. עוד לא סגרנו תאריך', 'עידו כו באדר',
    ])('sends the cover with the name and no price on «%s»', async words => {
        const tali = await barLeadAsked()
        const r = await say(words, barLead({ ...tali }))
        expect(coverOf(r)).toHaveLength(1)
        expect(r.body.openingMedia1Url).toContain('/api/og/name-cover?')
        expect(decodeURIComponent(r.body.openingMedia1Url)).toContain('עידו')
        expect(r.text).toContain('ככה הכריכה של עידו')
        expect(r.text).not.toContain('₪')
        expect(r.text).not.toContain(PAY)
        expect(r.parsed.celebrantName).toBe('עידו')
        expect(r.parsed.tali.asked).toBe('option')
        expect(questions(r.text)).toBe(1)
        clean(r.text)
    })
    it('sends the cover on a name alone and asks the date, then does not send it twice', async () => {
        const named = await say('איתי', barLead(await barLeadAsked()))
        expect(coverOf(named)).toHaveLength(1)
        expect(named.text).toContain('מתי בר המצווה?')
        const dated = await say('בפברואר', barLead(named.parsed.tali))
        expect(coverOf(dated)).toHaveLength(0)
        expect(dated.text).toContain('1. הספר מוכן לאירוע')
        expect(dated.text).not.toContain('₪')
    })
    it('asks the name on a date alone, and remembers the date', async () => {
        const dated = await say('14.3', barLead(await barLeadAsked()))
        expect(dated.text).toContain('איך קוראים לבן?')
        const named = await say('איתי', barLead(dated.parsed.tali))
        expect(coverOf(named)).toHaveLength(1)
        expect(named.parsed.tali.asked).toBe('option')
        expect(named.text).not.toContain('מתי בר המצווה')
    })
    it('asks again rather than putting a month on the cover', async () => {
        const r = await say('ניסן', barLead(await barLeadAsked()))
        expect(coverOf(r)).toHaveLength(0)
        expect(r.parsed.celebrantName).toBeFalsy()
        const again = await say('ניסן', barLead(r.parsed.tali))
        expect(coverOf(again)).toHaveLength(1)
    })
    it.each(['נשמע מעניין', 'תשלחו פרטים', 'עוד לא יודעים', 'יש לנו בן'])('never draws «%s» on a cover', async words => {
        const r = await say(words, barLead(await barLeadAsked()))
        expect(coverOf(r)).toHaveLength(0)
        expect(r.parsed.celebrantName).toBeFalsy()
    })
    it.each(['אשמח לפרטים', 'תשלחו פרטים', 'נשמע מעניין', 'מה זה?', 'כן', '👍', 'אוקיי'])(
        'explains in a line and asks again on «%s», without the team', async words => {
            for (const asked of ['details', 'name', 'option']) {
                const r = await say(words, barLead({ asked, sampled: asked === 'option', name: asked === 'option' ? 'עידו' : null }))
                expect(r.text, asked).toContain('בקצרה:')
                expect(r.text, asked).toContain(DEMO.link)
                expect(r.text, asked).toMatch(/קוראים לבן|איך נוח לכם/)
                expect(r.body.notifyOwner, asked).toBeFalsy()
                expect(r.parsed.tali.asked).toBe(asked)
            }
        })
    it.each([
        ['בן', 'בן'], ['שלו', 'שלו'], ['יהונתן דוד', 'יהונתן דוד'], ['הבן שלנו עידו', 'עידו'], ['עידו, חוגגים במרץ', 'עידו'],
        ['האירוע ב-14.3, עידו', 'עידו'], ['עידו והאירוע במרץ', 'עידו'], ['השם שלו עידו', 'עידו'], ['אורי! 14.3', 'אורי'],
        ['בר, 14.3', 'בר'], ['שמו נועם והתאריך 14.3', 'נועם'], ['חוגגים בשבת', null], ['יש לנו בן', null],
        ['האירוע במרץ', null], ['לא יודעים עדיין', null], ['בעוד חודשיים', null], ['תודה רבה', null],
    ])('reads the name in «%s»', (words, name) => {
        expect(detailsIn(words, 'details').name).toBe(name)
    })
    it('asks the name again when a few words held none', async () => {
        const r = await say('חוגגים בקרוב מאוד', barLead(await barLeadAsked()))
        expect(r.text).toContain('איך קוראים לבן')
        expect(r.body.openingMediaCount).toBe(0)
    })
    it('never promises the cover without carrying it', async () => {
        const tali = await barLeadAsked()
        for (const words of ['עידו', 'כמה זה עולה?', 'אפשר לראות דוגמה?', 'זה יקר לי', '14.3', 'איך זה עובד?', 'כן', '2']) {
            const r = await say(words, barLead({ ...tali, name: words === 'עידו' ? null : 'עידו' }))
            if (/ככה הכריכה/.test(r.text)) expect(coverOf(r), words).toHaveLength(1)
        }
    })
    it('frames the price as a gift when it is asked', async () => {
        const r = await say('כמה זה עולה?', barLead({ name: 'איתי', sampled: true }))
        expect(r.text).toMatch(/^זו מתנה שנשארת לאיתי/)
        expect(r.text).toContain(OFFER.line)
    })
    it('keeps the payment link until the price was said', async () => {
        const r = await say('2', barLead({ asked: 'option', sampled: true, name: 'איתי' }))
        expect(r.text).not.toContain('₪')
        expect(r.text).not.toContain(PAY)
    })
    it.each(['זה קצת יקר לי, יש משהו שאפשר להוזיל?', 'יקר, יש הנחה?'])('answers the worry and not only the discount on «%s»', async words => {
        const r = await say(words, barLead({ priced: true, name: 'איתי', sampled: true }))
        expect(r.text).toContain('מבינה לגמרי')
        expect(r.text).toContain('זו מתנה שנשארת לאיתי')
        expect(r.text).toContain('אבדוק עם הצוות')
        expect(r.text).not.toMatch(/אין הנחות|יש הנחה|מקדמה|בחינם/)
        expect(r.body.notifyOwner).toBeTruthy()
        expect(r.parsed.stage).toBe('objection')
    })
    it('answers a name that follows a greeting of an older script with the cover', async () => {
        const r = await say('קוראים לו איתי', barLead({ asked: 'name' }))
        expect(r.text).toContain('ככה הכריכה של איתי')
        expect(r.body.openingMediaCount).toBe(1)
        expect(r.parsed.celebrantName).toBe('איתי')
        clean(r.text)
    })
    it('gives the price with both ways, the link and one question, after a yes', async () => {
        const r = await say('כן', known({ asked: 'price_offer', name: 'איתי' }))
        expect(r.text).toContain('1. הספר מוכן לאירוע')
        expect(r.text).toContain('2. מברכים באירוע')
        expect(r.text).toContain(OFFER.line)
        expect(r.text).toContain('עם השם של איתי')
        expect(r.text).toContain('12 מעמדי "ברכו את"')
        expect(r.text).toContain(PAY)
        expect(r.text).toMatch(/איזו אפשרות מתאימה לכם\?$/)
        expect(questions(r.text)).toBe(1)
        expect(r.parsed.tali.asked).toBe('option')
        expect(r.parsed.stage).toBe('ready_to_pay')
        expect(r.body.notifyOwner).toContain('ליד חם')
        clean(r.text)
    })
    it('includes the link when the price is asked first thing', async () => {
        const r = await say('כמה זה עולה?')
        expect(r.text).toContain('כאן טלי')
        expect(r.text).toContain(`${OFFER.price} ₪`)
        expect(r.text).toContain(PAY)
        clean(r.text)
    })
    it('closes with the link when they ask how to order', async () => {
        const r = await say('איך מזמינים?', known({ priced: true, name: 'נועה' }))
        expect(r.text).toContain('מעולה')
        expect(r.text).toContain(PAY)
        expect(r.text).toContain('למייל')
        clean(r.text)
    })
    it('closes with the link on a yes after the price', async () => {
        const r = await say('כן', known({ priced: true }))
        expect(r.text).toContain(PAY)
    })
    it('explains how it works', async () => {
        const r = await say('איך זה עובד?', known({}))
        expect(r.text).toContain('בלי אפליקציה')
    })
    it('answers the book at the event with the real print time', async () => {
        const r = await say('אפשר שהספר יהיה כבר באירוע?', known({}))
        expect(r.text).toContain('14 ימי עסקים')
    })
    it('answers too dear without a new price or a free option', async () => {
        const r = await say('זה יקר לי', known({ priced: true, name: 'איתי' }))
        expect(r.text).toContain('מבינה לגמרי')
        expect(r.text).not.toContain(PAY)
        expect(r.parsed.stage).toBe('objection')
        clean(r.text)
    })
    it('gives time to think, with the demo', async () => {
        const r = await say('אנחנו נחשוב על זה', known({ priced: true }))
        expect(r.text).toContain('קחו את הזמן')
        expect(r.text).toContain(DEMO.link)
        expect(r.text).not.toContain(PAY)
    })
    it.each(['לא תודה', 'לא רלוונטי', 'כבר הזמנתי במקום אחר בזול', 'כבר סגרנו, היה זול יותר'])('says goodbye and closes on %s', async words => {
        const r = await say(words, known({ priced: true }))
        expect(r.text).toContain('תודה שעניתם, ומזל טוב')
        expect(r.text).not.toMatch(/₪|690|checkout/)
        expect(r.parsed.stage).toBe('closed_lost')
        expect(r.parsed.followUpAt).toBeNull()
        clean(r.text)
    })
    it('keeps the link open for later payment', async () => {
        const r = await say('אפשר לשלם בהמשך?', known({ priced: true }))
        expect(r.text).toContain(PAY)
    })
    it('hands a call request to Bar', async () => {
        const r = await say('אפשר שיחה בטלפון?', known({}))
        expect(r.text).toContain('מהצוות')
        expect(r.body.handoff).toBe(true)
        expect(r.body.notifyOwner).toBeTruthy()
    })
    it('says how many blessings without a minimum', async () => {
        const r = await say('כמה ברכות צריך?', known({}))
        expect(r.text).toContain('אין מינימום')
    })
    it('hands a claimed payment to Bar', async () => {
        const r = await say('כבר שילמתי', known({ priced: true }))
        expect(r.body.handoff).toBe(true)
        expect(r.text).not.toContain(PAY)
    })
    it.each(['את בוט?', 'אתה אדם אמיתי?', 'זה מענה אוטומטי?'])('answers %s honestly', async words => {
        const r = await say(words, known({}))
        expect(r.text).toContain('כן, אני טלי, העוזרת הדיגיטלית')
        clean(r.text)
    })
    it('says the stands are in the price', async () => {
        const r = await say('זה כולל מעמדים?', known({ priced: true }))
        expect(r.text).toContain('כולל 12 מעמדי')
        expect(r.body.notifyOwner).toBeNull()
    })
    it('asks the team about the look of a stand', async () => {
        const r = await say('באיזה גודל המעמד?', known({ priced: true }))
        expect(r.body.notifyOwner).toBeTruthy()
    })
    it('promises no stands to a birthday', async () => {
        const r = await say('כמה זה עולה?', { ...known({}), eventType: 'birthday' })
        expect(r.text).toContain(OFFER.line)
        expect(r.text).not.toContain('מעמד')
        expect(r.text).toMatch(/מתי האירוע\?$/)
    })
    it('does not answer a discount question itself', async () => {
        const r = await say('יש הנחה?', known({ priced: true }))
        expect(r.text).not.toMatch(/אין הנחות|יש הנחה/)
        expect(r.body.notifyOwner).toBeTruthy()
        clean(r.text)
    })
    it('hands an unknown question to Bar rather than guessing', async () => {
        const r = await say('אפשר להזמין שני עותקים לסבתות?', known({}))
        expect(r.body.handoff).toBe(false)
        expect(r.body.notifyOwner).toBeTruthy()
        expect(r.text).toContain('מהצוות')
        expect(mocks.callClaude).not.toHaveBeenCalled()
    })
    it('never takes a number or a phrase for a name', async () => {
        const r = await say('990', known({ asked: 'name' }))
        expect(r.text).not.toContain('שם יפה')
    })
    it('stays out of a chat a person holds', async () => {
        mocks.isPausedForHuman.mockReturnValue(true)
        const r = await say('כמה זה עולה?', known({}))
        expect(r.body.shouldSend).toBe(false)
        expect(mocks.completeSuccessfulExchange).not.toHaveBeenCalled()
    })
    it('offers no sign sample and opens none', async () => {
        mocks.readDesignSettings.mockResolvedValue({ enabled: true, testPhones: [] })
        await say('מעניין אותי ספר ברכות לבר מצווה')
        await say('איתי', known({ asked: 'name' }))
        expect(mocks.markSampleOffered).not.toHaveBeenCalled()
        expect(mocks.requestNameSample).not.toHaveBeenCalled()
    })
    it('changes nothing while the switch is off', async () => {
        delete process.env.TALI_FLOW_ENABLED
        const r = await say('איך זה עובד?', known({}))
        expect(r.text).not.toContain('טלי')
    })
    it.each(['כבר יש לנו תאריך', 'כבר סגרנו אולם לאירוע', 'אני לא רוצה אפליקציה, אפשר בלי?'])('does not close the lead on %s', async words => {
        const r = await say(words, known({ priced: true }))
        expect(r.parsed.stage).not.toBe('closed_lost')
    })
    it.each(['לא רוצים', 'כבר הזמנו.', 'לא צריך תודה'])('still closes on %s', async words => {
        const r = await say(words, known({ priced: true }))
        expect(r.parsed.stage).toBe('closed_lost')
    })
    it.each(['אפשר לשלם בתשלומים?', 'אפשר בביט?', 'מקבלים חשבונית?'])('asks the team about %s', async words => {
        const r = await say(words, known({ priced: true }))
        expect(r.body.notifyOwner).toBeTruthy()
    })
    it('repeats what is included only to whoever heard the price', async () => {
        const after = await say('מה זה כולל?', known({ priced: true }))
        expect(after.text).toContain('כלול במחיר')
        const before = await say('מה זה כולל?', known({}))
        expect(before.text).not.toContain('₪')
    })
    it('does not read a talk at home as a phone call', async () => {
        const r = await say('אחרי שיחה עם בעלי נחשוב', known({ priced: true }))
        expect(r.text).toContain('קחו את הזמן')
    })
    // Real wording from leads, 24.12.2026.
    it.each(['מה העלות', 'מה העלות של הספר?', 'ומה העלויות?', 'כמה צריך לשלם?'])('answers the price to %s', async words => {
        const r = await say(words, known({ asked: 'name' }))
        expect(r.text).toContain(OFFER.line)
    })
    it.each(['אפשר לשלם אחרי האירוע?', 'אני אשלם אחרי ה-1.9'])('keeps the link open for %s', async words => {
        const r = await say(words, known({ priced: true }))
        expect(r.text).toContain('הקישור לתשלום פתוח')
    })
    it('does not send a payment link for a question about the last day to order', async () => {
        const r = await say('עד מתי אפשר להזמין?', known({}))
        expect(r.text).not.toContain(PAY)
    })
    it('asks the date again on a second tap of the ad button', async () => {
        const r = await say('מעניין אותי ספר ברכות לבר מצווה', { ...known({ asked: 'date' }), eventType: 'bar_mitzvah' })
        expect(r.text).toBe('מתי בר המצווה?')
        expect(r.body.handoff).toBe(false)
    })
    it.each(['שבוע טוב', 'תודה לך', 'אה אוקיי', 'ממש יפה'])('answers %s without telling the team', async words => {
        const r = await say(words, known({}))
        expect(r.body.notifyOwner).toBeNull()
        expect(r.text).not.toContain('רשמתי')
    })
    it('says it is checking only once in a row, and tells the team both times', async () => {
        const r = await say('ומה עם הזמנות?', known({ waiting: true }))
        expect(r.body.shouldSend).toBe(false)
        expect(r.body.notifyOwner).toBeTruthy()
    })
    it('leaves a lead of the earlier script where they were', async () => {
        const r = await say('איך זה עובד?', known())
        expect(r.text || '').not.toContain('מהטלפון. בלי אפליקציה ובלי הרשמה')
    })
    it('never quotes over a price already agreed', async () => {
        const r = await say('סגרנו על מחיר אחר, אני רוצה לשלם', known({ priced: true }))
        expect(r.text).not.toContain(PAY)
        expect(r.body.handoff).toBe(true)
    })
    it('walks a whole chat, each turn reading what the last one saved', async () => {
        const { buildExchangePatch } = await vi.importActual('@/lib/salesAgent/leads')
        let state = fresh
        const chat = []
        for (const words of ['מעניין אותי ספר ברכות לבר מצווה', 'איתי, בפברואר', 'כמה זה עולה?', 'איך מזמינים?']) {
            const r = await say(words, state)
            chat.push(r.text)
            const { patch } = buildExchangePatch({ phone: '972500000000', incomingText: words, parsed: r.parsed, followUpAt: null, isNew: state === fresh })
            state = {
                ...lead, stage: patch.stage, tali: patch.tali, celebrantName: patch.celebrantName || state.celebrantName, eventType: patch.eventType || state.eventType,
                turns: [...state.turns, { role: 'user', text: words }, { role: 'assistant', text: r.text }],
            }
        }
        expect(chat[0]).toContain('מתי בר המצווה?')
        expect(chat[1]).toContain('ככה הכריכה של איתי')
        // what was saved between turns, so the cover is not drawn twice
        expect(state.tali.sampled).toBe(true)
        expect(chat.slice(2).join(' ')).not.toContain('ככה הכריכה')
        expect(chat[2]).toContain(OFFER.line)
        expect(chat[3]).toContain('מעולה')
        chat.forEach(clean)
    })
    it('mails the team what it passes on, and nothing when there is nothing to pass', async () => {
        await say('איך זה עובד?', known({}))
        expect(taliMail.mailTaliAlert).not.toHaveBeenCalled()
        await say('אפשר שיחה בטלפון?', known({}))
        expect(taliMail.mailTaliAlert).toHaveBeenCalledTimes(1)
    })
    it('charges the launch price until the end of 31.1 in Israel, and 990 after', () => {
        const ask = at => taliTurn({ lead: { turns: [], tali: {} }, text: 'כמה זה עולה?', nowMs: Date.parse(at) })
        const last = ask('2027-01-31T23:59:00+02:00').message
        expect(last).toContain('מחיר השקה לעיצובים החדשים: 792 ₪')
        expect(last).toContain('https://weddingtales.co.il/checkout-link/?products=6967:1&coupon=wt20bar')
        const after = ask('2027-02-01T00:00:00+02:00').message
        expect(after).toContain('המחיר 990 ₪')
        expect(after).toContain('https://weddingtales.co.il/checkout/?add-to-cart=6967')
        expect(after).not.toMatch(/792|wt20bar|מחיר השקה/)
    })
    it.each([['1', 'לפני החגיגה'], ['אפשרות 2', 'מעמדי "ברכו את" על השולחנות'], ['לפני האירוע', 'לפני החגיגה'], ['שניהם', 'אפשר גם וגם']])('takes %s as the chosen way and closes with the link', async (words, said) => {
        const r = await say(words, known({ asked: 'option', priced: true }))
        expect(r.text).toContain(said)
        expect(r.text).toContain(PAY)
        expect(mocks.callClaude).not.toHaveBeenCalled()
    })
    const pictureRow = { key: 'tali_price_options', url: 'https://x.test/price.png', caption: '' }
    const barLead = tali => ({ ...known(tali), eventType: 'bar_mitzvah' })
    const at = when => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(when)) }
    it('sends the price picture to a bar mitzvah when one is uploaded, and none otherwise', async () => {
        at('2027-01-15T12:00:00+02:00')
        const without = await say('כמה זה עולה?', barLead({}))
        expect(without.body.openingMediaCount).toBe(0)
        mocks.listMedia.mockResolvedValue([pictureRow])
        const withOne = await say('כמה זה עולה?', barLead({}))
        expect(withOne.body.openingSequenceParts.map(p => p.kind)).toEqual(['text', 'image'])
        expect(withOne.body.openingMedia1Url).toBe('https://x.test/price.png')
        expect(withOne.body.openingMedia1Kind).toBe('image')
        expect(withOne.body.openingMedia1Id).toMatch(/^[0-9a-f]{32}$/)
        const later = await say('את בוט?', barLead({ asked: 'option', priced: true }))
        expect(later.body.openingMediaCount).toBe(0)
        vi.useRealTimers()
    })
    it.each(['bat_mitzvah', 'wedding', 'birthday', 'brit', null])('does not send the bar mitzvah picture to %s', async eventType => {
        at('2027-01-15T12:00:00+02:00')
        mocks.listMedia.mockResolvedValue([pictureRow])
        const r = await say('כמה זה עולה?', { ...known({}), eventType })
        expect(r.text).toContain('₪')
        expect(r.body.openingMediaCount).toBe(0)
        vi.useRealTimers()
    })
    it('drops the picture, which states 792, the moment the launch price ends', () => {
        const picture = when => taliTurn({ lead: barLead({}), text: 'כמה זה עולה?', nowMs: Date.parse(when) }).picture
        expect(picture('2027-01-31T23:59:59+02:00')).toBe(true)
        expect(picture('2027-02-01T00:00:00+02:00')).toBe(false)
    })
    it('does not send the same picture to one lead twice', async () => {
        at('2027-01-15T12:00:00+02:00')
        mocks.listMedia.mockResolvedValue([pictureRow])
        const priced = await say('כמה זה עולה?', barLead({ sampled: true }))
        expect(priced.body.openingMediaCount).toBe(1)
        const again = await say('כמה זה עולה?', barLead(priced.parsed.tali))
        expect(again.body.openingMediaCount).toBe(0)
        vi.useRealTimers()
    })
    it('takes the name asked for right after a price with its link', async () => {
        const priced = await say('כמה זה עולה?', barLead({ asked: 'details' }))
        const named = await say('עידו', { ...barLead(priced.parsed.tali), turns: [{ role: 'assistant', text: priced.text }] })
        expect(named.text).toContain('ככה הכריכה של עידו')
        expect(named.body.openingMedia1Url).toContain('/api/og/name-cover?')
    })
    it('sends their own cover with a price asked before it went', async () => {
        const r = await say('כמה זה עולה?', barLead({ name: 'איתי' }))
        expect(r.body.openingMedia1Url).toContain('/api/og/name-cover?')
        expect(r.body.openingMediaCount).toBe(1)
    })
    const OFFERED = 'רוצים שאשלח'
    const WHEN_REPLIES = ['בפברואר', '15.2', 'ב12 למרץ', 'בעוד חודשיים', 'עוד שלושה חודשים', 'אחרי פסח', 'בקיץ', 'כו באדר', 'בחודש הבא', 'ניסן']
    const expectTwoWays = r => {
        expect(r.text).toContain('1. הספר מוכן לאירוע')
        expect(r.text).toContain('כשלושה שבועות לפני')
        expect(r.text).toMatch(/איזו אפשרות מתאימה לכם\?$/)
        expect(r.text).not.toContain('שם יפה')
        expect(r.text).not.toContain('₪')
        expect(questions(r.text)).toBe(1)
        expect(r.parsed.celebrantName).toBeFalsy()
        expect(r.parsed.tali.asked).toBe('option')
        expect(r.body.notifyOwner).toBeFalsy()
        clean(r.text)
    }
    it.each(WHEN_REPLIES)('answers the date %s with what fits it', async words => {
        const r = await say(words, barLead({ asked: 'date', shown: true }))
        expect(r.text).toContain('מעולה')
        expectTwoWays(r)
    })
    // Leads already holding the name question, sent the date question by hand through the outbox.
    const sentByHand = text => ({ ...barLead({ asked: 'name', shown: true }), turns: [{ role: 'assistant', text }] })
    it.each([
        ['מתי בר המצווה? אגיד לכם איזו אפשרות הכי מתאימה לתאריך.', 'בפברואר'],
        ['מתי בר המצווה? אגיד לכם איזו אפשרות הכי מתאימה לתאריך.', 'אביב'],
        ['מתי החאלקה?', 'בעוד חודש'],
    ])('reads the answer to a hand sent "%s" as a date: %s', async (question, words) => {
        expectTwoWays(await say(words, sentByHand(question)))
    })
    const SENT = 'מתי בר המצווה? אגיד לכם איזו אפשרות הכי מתאימה לתאריך.'
    it.each(['בשבת הקרובה', 'בראש השנה', 'סוף השנה'])('reads %s as a date after the hand sent question', async words => {
        expectTwoWays(await say(words, sentByHand(SENT)))
    })
    it('takes nothing for a name once the date was asked', async () => {
        const r = await say('כשיתאים', sentByHand(SENT))
        expect(r.text).not.toContain('שם יפה')
        expect(r.parsed.celebrantName).toBeFalsy()
    })
    it.each(['בפברואר', 'בעוד חודשיים', 'אדר ב הקרוב'])('never saves %s as the name of a lead still asked for it', async words => {
        const r = await say(words, barLead({ asked: 'name', shown: true }))
        expect(r.text).not.toContain('שם יפה')
        expect(r.parsed.celebrantName).toBeFalsy()
    })
    it.each(['יוני', 'ניסן', 'אביב'])('still takes %s for a name when the name was asked', async words => {
        const r = await say(words, barLead({ asked: 'name', shown: true }))
        expect(r.text).toContain(`ככה הכריכה של ${words}`)
    })
    it('answers a date that is not set yet without pressing', async () => {
        const r = await say('עוד לא יודעים', barLead({ asked: 'date', shown: true }))
        expect(r.text).toContain('אין בעיה')
        expectTwoWays(r)
    })
    it('offers the price after the date when no picture showed it', async () => {
        const r = await say('בפברואר', barLead({ asked: 'date' }))
        expect(r.text).toContain('14 ימי עסקים')
        expect(r.text).toContain(OFFERED)
        expect(r.parsed.tali.asked).toBe('price_offer')
        clean(r.text)
    })
    it.each(['תשלחו לי קישור לתשלום', 'כמה זה עולה ב15.2?'])('still answers %s while the date is asked', async words => {
        const r = await say(words, barLead({ asked: 'date', shown: true }))
        expect(r.text).toContain(PAY)
    })
    // «מתי האירוע?» also closes the answer to how long it takes.
    const afterTiming = tali => ({ ...barLead({ asked: 'date', ...tali }), turns: [{ role: 'assistant', text: `${TIMING_LINE}\nמתי האירוע?` }] })
    it('does not repeat the timing to whoever just heard it', async () => {
        const r = await say('במרץ', afterTiming({}))
        expect(r.text).not.toContain('14 ימי עסקים')
        expect(r.text).toContain(OFFERED)
    })
    it('does not ask a lead who already got the payment link to choose again', async () => {
        const chose = { role: 'assistant', text: `מעולה\n\n${PAY}` }
        const lead = afterTiming({ priced: true })
        const r = await say('במרץ', { ...lead, turns: [chose, ...lead.turns] })
        expect(r.text).not.toContain('איזו אפשרות')
        expect(r.text).toContain('מעולה')
    })
    it('asks for the date, not the name, after the general question', async () => {
        const r = await say('בר מצווה', known({ asked: 'event' }))
        expect(r.text).toContain('איך קוראים לבן, ומתי בר המצווה?')
        expect(r.parsed.tali.asked).toBe('details')
    })
    it('keeps the price picture out of the library the other bot picks from', async () => {
        const { mergeMedia } = await vi.importActual('@/lib/salesAgent/mediaLibrary')
        expect(mergeMedia({}, [pictureRow, { key: 'another', url: 'https://x.test/a.png' }])).toEqual({
            another: expect.objectContaining({ url: 'https://x.test/a.png' }),
        })
    })
    it('lets the model answer what has no fixed words', async () => {
        mocks.callClaude.mockResolvedValue({ text: '{"reply":"בטח, כל ברכה יכולה להיות גם באנגלית."}', usage: null, model: 'test' })
        const r = await say('אפשר ברכה באנגלית?', known({}))
        expect(r.text).toBe('בטח, כל ברכה יכולה להיות גם באנגלית.')
        expect(r.body.notifyOwner).toBeNull()
        expect(r.parsed.tali.waiting).toBe(false)
        expect(mocks.callClaude.mock.calls[0][0].system).toContain('את טלי')
    })
    it.each([
        '{"team":true}',
        'לא json',
        '{"reply":"זה עולה 690 ₪"}',
        '{"reply":"המחיר 500 שקל"}',
        '{"reply":"הנה: https://weddingtales.co.il/start"}',
        '{"reply":"כאן בר, אשמח לעזור"}',
        '{"reply":"אפשר לפתוח בחינם"}',
        '{"reply":"רשמתי את התאריך"}',
        '{"reply":"אבדוק ואחזור אליכם."}',
        '{"reply":"אעביר את זה לבר."}',
        '{"reply":"הצוות שלנו יעזור בזה."}',
        '{"reply":"נשלח לכם דוגמה של הכריכה."}',
    ])('keeps the team answer when the model says %s', async answer => {
        mocks.callClaude.mockResolvedValue({ text: answer, usage: null, model: 'test' })
        const r = await say('אפשר ברכה באנגלית?', known({}))
        expect(r.text).toContain('אני בודקת את זה עם בר מהצוות')
        expect(r.body.notifyOwner).toBeTruthy()
    })
    it('lets the model say the book is sent home', async () => {
        mocks.callClaude.mockResolvedValue({ text: '{"reply":"כן, הספר נשלח עד הבית."}', usage: null, model: 'test' })
        expect((await say('ומה עם המשלוח לצפון?', known({}))).text).toBe('כן, הספר נשלח עד הבית.')
    })
    it('lets the model speak of a bar mitzvah', async () => {
        mocks.callClaude.mockResolvedValue({ text: '{"reply":"זה מתאים לבר ובת מצווה."}', usage: null, model: 'test' })
        const r = await say('אפשר ברכה באנגלית?', known({}))
        expect(r.text).toBe('זה מתאים לבר ובת מצווה.')
    })
    it('keeps the team answer when the model fails', async () => {
        mocks.callClaude.mockRejectedValue(new Error('down'))
        const r = await say('אפשר ברכה באנגלית?', known({}))
        expect(r.text).toContain('אני בודקת')
        expect(r.body.shouldSend).toBe(true)
    })
    it.each(['חחח', 'נראה', 'אחר כך', 'בודקת', 'שנייה', 'שלח'])('does not take %s for a name', async words => {
        const r = await say(words, known({ asked: 'name' }))
        expect(r.text).not.toContain('שם יפה')
    })
    it('takes a name that follows a greeting', async () => {
        const r = await say('היי, איתי', known({ asked: 'name' }))
        expect(r.text).toContain('ככה הכריכה של איתי')
    })
    it('answers a page limit with what the shop publishes', async () => {
        const r = await say('זה מוגבל במספר עמודים?', known({}))
        expect(r.text).toContain('אין מכסת עמודים')
    })
    it('does not nudge a lead who was told she is checking', async () => {
        const { nudgeBlock } = await vi.importActual('@/lib/salesAgent/leadNudgeCore')
        const quiet = { createdAt: Date.now() - 5 * 3600e3, stage: 'engaged', turns: [{ role: 'user', text: 'היי' }, { role: 'assistant', text: 'בודקת' }], lastInboundAt: Date.now() - 5 * 3600e3 }
        expect(nudgeBlock({ ...quiet, tali: { waiting: true } }, { nowMs: Date.now(), sinceMs: 1 })).toBe('waiting-for-team')
    })
})

describe('the same price for more pages', () => {
    const lead = { turns: [{ role: 'assistant', text: 'ב-792 ₪ כולל משלוח' }], tali: { seen: true, priced: true, asked: 'option' }, eventType: 'bar_mitzvah' }
    it('is answered yes, without the price list again', () => {
        const turn = taliTurn({ lead, text: 'זה אותו מחיר ל30 עמודים?', nowMs: Date.parse('2026-12-27T10:00:00+02:00') })
        expect(turn.message).toContain('כן, אותו מחיר')
        expect(turn.message).not.toContain('שתי אפשרויות')
    })
    it('does not call the stands a bare number that reads as pages', () => {
        const turn = taliTurn({ lead, text: 'המחיר יקר לי', nowMs: Date.parse('2026-12-27T10:00:00+02:00') })
        expect(turn.message).toContain('12 מעמדי "ברכו את"')
    })
})

// ── Open free, pay at the end (27.12.2026) ───────────────────────────
describe('Tali with TALI_PAY_AT_END', () => {
    beforeEach(() => { process.env.TALI_FLOW_ENABLED = 'true'; prepareDecisionPath() })
    afterEach(() => { delete process.env.TALI_FLOW_ENABLED; delete process.env.TALI_PAY_AT_END })
    const FIRST = 'מעניין אותי ספר ברכות לבר מצווה'

    it('changes nothing while the flag is off', async () => {
        const r = await say(FIRST)
        expect(r.parsed.tali.flow).toBeUndefined()
        expect(r.text).toContain('ומתי בר המצווה?')
    })

    it('asks a new bar mitzvah lead for the name, with no price and no code to scan', async () => {
        process.env.TALI_PAY_AT_END = 'true'
        const r = await say(FIRST)
        expect(r.parsed.tali).toMatchObject({ flow: 'free', asked: 'details' })
        expect(r.text).toContain('איך קוראים לבן, ומתי בר המצווה?')
        expect(r.text).not.toMatch(/₪|QR|ברקוד|checkout/)
    })

    it('sends the cover with the name as the picture', async () => {
        process.env.TALI_PAY_AT_END = 'true'
        const r = await say('נועם', known({ flow: 'free', kind: 'bar', asked: 'name' }))
        expect(r.body.sendImage).toContain('/api/og/name-cover?name=')
        expect(r.body.openingSequenceParts.map(part => part.kind)).toEqual(['text', 'image'])
        expect(r.parsed.tali).toMatchObject({ asked: 'date', name: 'נועם' })
    })

    it('leaves a lead who is already in the other script there', async () => {
        process.env.TALI_PAY_AT_END = 'true'
        const r = await say('כמה זה עולה?', known({ seen: true, asked: 'date' }))
        expect(r.parsed.tali.flow).toBeUndefined()
    })
})
