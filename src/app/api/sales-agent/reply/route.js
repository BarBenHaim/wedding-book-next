// POST /api/sales-agent/reply
//
// The brain of the WhatsApp sales agent. Make is a dumb pipe around it:
//
//   WhatsApp Cloud (Watch Events)
//        → POST here  { phone, text, profileName?, source? }
//        → { send: [...], notifyOwner, stage, handoff }
//        → Make sends each string in `send` back to the customer,
//          and `notifyOwner` to Lord when it is not null.
//
// Keeping the logic here rather than inside Make buys three things that
// matter: the whole conversation costs Make ~3 operations instead of a
// dozen (the account is on the Free plan), prices and links live in one
// versioned file instead of inside a visual module, and the agent sits
// next to the Firestore that already knows which customers exist.
//
// AUTH: a shared secret header. This endpoint spends money (model calls)
// and speaks to customers, so it is not open to the internet. Set
// SALES_AGENT_SECRET in Vercel and in the Make HTTP module.
//
// FAILURE POLICY: every unexpected path ends in a handoff, never in
// silence and never in an invented answer. A customer waiting on a human
// is recoverable; a customer told the wrong price is not.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const fetchCache = 'force-no-store'
// The reply itself is bounded at 26s (INBOUND_ROUTE_DEADLINE_MS) and its model
// call at 20s. The rest of this is for the work done after the response has
// left: saving a customer's file and preparing the draft Lord approves.
export const maxDuration = 60

import { NextResponse, after } from 'next/server'
import { scheduleCustomerCapture } from '@/lib/salesAgent/customerInbox'
import { optOutCustomer } from '@/lib/customerData'

const OPT_OUT = /^["'״]?הסר["'״]?[.!]?$/
const OPT_OUT_REPLY = 'בסדר, לא נשלח עוד עדכונים. אם צריך משהו, כתבו לנו כאן.'
import { createHash } from 'crypto'
import { createOutboundId } from '@/lib/salesAgent/delivery'
import { buildSystemPrompt, addDaysISO } from '@/lib/salesAgent/prompt'
import { callClaude, parseAgentJson, normalizePhone, resolveFollowUp } from '@/lib/salesAgent/agent'
import {
    getLead, toApiMessages, isPausedForHuman,
    isOwnEcho, isOwnMediaEcho, parseOwnerCommand, setHuman, recordMediaHandoff, recordInboundOnly, findCustomerByPhone, listLeads, recordSpend,
    listMedia, creditPendingMedia,
    claimInboundEvent, completeInboundEvent, waitForEarlierInbound,
    acquireProviderCircuit, recordProviderFailure, recordProviderSuccess, releaseProviderProbe, completeProviderFallback as persistProviderFallback, completeSuccessfulExchange, compactLeadBestEffort,
    recordInboundHeartbeat,
    resolveOrEnrollModelAssignment,
} from '@/lib/salesAgent/leads'
import { costOfClaudeUsage } from '@/lib/salesAgent/pricing'
import { parseInboundBody, isUnreadableInbound, QUIET_INBOUND_TYPES } from '@/lib/salesAgent/inbound'
import { resolveSource } from '@/lib/salesAgent/attribution'
import { BUSINESS, MEDIA, recordedEvent } from '@/lib/salesAgent/catalog'
import * as mz from '@/lib/salesAgent/mitzvah'
import { nameCoverParts, openingPhotoParts, taliPriceParts } from '@/lib/salesAgent/openingPhotos'
import { taliOn, taliTurn } from '@/lib/salesAgent/tali'
import { payAtEndOn } from '@/lib/payAtEnd'
import { startsFree, taliFreeTurn } from '@/lib/salesAgent/taliFree'
import { openForLead } from '@/lib/salesAgent/taliFreeRun'
import { mailTaliAlert } from '@/lib/salesAgent/taliMail'
import { answerMiss } from '@/lib/salesAgent/taliModel'
import { chosenWay, firstMessageKind, isMitzvahLead, nameReceived, offerForNewLead, statesOtherAge, withSampleQuestion } from '@/lib/salesAgent/mitzvah'
import { mergeMedia, performanceNote } from '@/lib/salesAgent/mediaLibrary'
import { priceDodged, priceFallbackMessage } from '@/lib/salesAgent/selling'
import { eventTypeOf } from '@/lib/salesAgent/eventType'
import { mediaGuard } from '@/lib/salesAgent/mediaGuard'
import { DEFAULT_SALES_SETTINGS, resolveSalesSettings } from '@/lib/salesAgent/settings'
import { readSalesSettings } from '@/lib/salesAgent/settingsStore'
import { assignVariant, summarizeExperiments, summarizeGaps } from '@/lib/salesAgent/experiments'
import { deriveLead, sortLeads, isoInIsrael } from '@/lib/salesAgent/leadsView'
import { adminDb } from '@/lib/firebaseAdmin'
import { readBookPhones } from '@/lib/salesAgent/bookPhones'
import { buildDigest } from '@/lib/salesAgent/digest'
import { noteClaudeOutcome, readClaudeHealth } from '@/lib/salesAgent/claudeHealth'
import { acceptsSamplePhoto, nameForSample, offerText, samplePhotoAck, shouldOfferSample } from '@/lib/salesAgent/designSamplesCore'
import { parseOwnerDraftCommand } from '@/lib/salesAgent/customerAgentCore'
import { cancelDraftsFor, decideDraft, draftAlerts, draftForCustomer, noteOwnerWrote } from '@/lib/salesAgent/customerAgent'
import { markSampleOffered, notifyOwnerOfPhoto, readDesignSettings, receiveSamplePhoto, requestNameSample, sampleAlerts, scheduleSamplePhoto } from '@/lib/salesAgent/designSamples'
import { normalizeProviderError, INBOUND_ROUTE_DEADLINE_MS, INBOUND_HEARTBEAT_BUDGET_MS, FALLBACK_COMMIT_RESERVE_MS } from '@/lib/salesAgent/circuitBreaker'
import { decideInboundAge, parseOccurredAt } from '@/lib/salesAgent/transportPolicy'
import { buildDeterministicSalesReply, decideSalesTurn, enforceSalesReply, firstReplyCard, liftInlineImageMarkers } from '@/lib/salesAgent/decisionPolicy'
import { buildOpeningPlan } from '@/lib/salesAgent/openingPlan'
import { isPrintRequest, PRINT_IN_BOOK_REPLY } from '@/lib/onboarding'
import { hideManageLinks } from '@/lib/manageLinks'
import { isForeignBook, matchBookOfPhone, ownerManageLink } from '@/lib/server/ownerLink'
import { buildOpeningOnlyPlan } from '@/lib/salesAgent/openingOnly'
import { prepareOpeningRuntime, openingNoteFor } from '@/lib/salesAgent/openingRuntime'
import { prepareBirthdayRuntime } from '@/lib/salesAgent/birthdayExperiment'
import {
    loadBirthdayVariableVersions,
    loadOpeningVariableVersions,
    signOpeningVariableDownload,
} from '@/lib/salesAgent/openingVariableRuntimeStore'
import { readPriorConversationContext } from '@/lib/salesAgent/priorContext'
import { OWNER_TEST_PHONE, parseOwnerTestCommand } from '@/lib/salesAgent/ownerTestCore'
import { isNudgePreviewCommand } from '@/lib/salesAgent/leadNudgeCore'
import { readNudgeSwitch, sendNudgePreview } from '@/lib/salesAgent/leadNudge'
import { cancelPlanOnInbound, recordOptOutOnInbound } from '@/lib/salesAgent/leadReviewPlan'
import { ownerTestActive, startOwnerTest, stopOwnerTest, touchOwnerTest } from '@/lib/salesAgent/ownerTest'

// What the customer sees when the machinery breaks. Deliberately honest
// and short — no apology theatre, no invented reason.
const FALLBACK_REPLY = 'רגע אחד, אני מעבירה אותך לנציג שלנו 🙏'
const AI_OUTAGE_REPLY = 'קיבלתי את ההודעה שלך. מישהו מהצוות יחזור אליך בהקדם.'
// What the customer hears when they send something the bot cannot read.
const MEDIA_ACK = {
    image: 'קיבלתי את התמונה, תודה. מישהו מהצוות מסתכל וחוזר אליך כאן בקרוב.',
    document: 'קיבלתי, תודה. מישהו מהצוות עובר על זה וחוזר אליך כאן עוד היום.',
    video: 'קיבלתי את הסרטון, תודה. מישהו מהצוות מסתכל וחוזר אליך כאן בקרוב.',
}
const AI_OUTAGE_REASON = 'תקלה בשירות ה-AI'
// 8.12.2026: what the bot cannot hear or open it says so, and stays in the chat.
const VOICE_LINE = 'אי אפשר להאזין כאן להודעות קוליות 🙂 אפשר לכתוב לי?'
const UNOPENED_LINE = 'ההודעה הזו לא נפתחה אצלי. אפשר לכתוב לי כאן?'
const saidWithinTheHour = (lead, line) => (lead?.turns || []).some(turn => turn?.role === 'assistant'
    && turn.text === line && Date.now() - Number(turn.at) < 3_600_000)

// What an existing customer hears. Deliberately not a sales sentence: they already bought. They get
// the one link of their book (/manage/<token>), and the message still goes to a person. The link needs no
// password, so it is sent only when this number owns exactly one book (lib/server/ownerLink.js).
const PASSED_ON = `העברתי ל${BUSINESS.ownerName || 'צוות'}, נחזור אליך בקרוב 🙏`
const customerReply = link => (link
    ? `היי! הנה הקישור לניהול הספר שלכם: ${link}\nהוא נכנס בלי סיסמה, אז כדאי לשמור אותו אצלכם. את ההודעה עצמה ${PASSED_ON}`
    : `היי! את ההודעה ${PASSED_ON}`)
// The owner of a book in another language than Hebrew hears what they heard before there was one link.
const FOREIGN_CUSTOMER_REPLY = `היי! אם אתם מחפשים את הקישור לספר או את הכניסה לאזור האישי: https://app.weddingtales.co.il/login (כותבים את המייל ומקבלים קישור כניסה). את ההודעה עצמה ${PASSED_ON}`
// How long the reply waits for the link. Without it the reply goes out as it is.
const CUSTOMER_LINK_BUDGET_MS = 4_000
const NO_LINK_WHY = {
    none: 'אין ספר על המספר הזה',
    several: 'יש כמה ספרים על המספר הזה',
    other: 'בשיחה רשום ספר אחר',
    unconfirmed: 'הספר עבר לבעלים אחרים והטלפון עוד לא אושר',
    failed: 'תקלה בקריאת הקישור',
    test: 'מצב בדיקה',
}

/** { link } for the one book of this number, else { why }, or { foreign: true }. Never throws and never waits past its budget. */
async function customerLink(phone, lead, deadlineAtMs) {
    const untilMs = Math.min(Date.now() + CUSTOMER_LINK_BUDGET_MS, deadlineAtMs)
    const find = async () => {
        const { weddingId, why, foreign } = await matchBookOfPhone(phone)
        const linked = lead.weddingId && String(lead.weddingId) !== weddingId ? String(lead.weddingId) : null
        // Another language only when each book this may be about is.
        if (foreign !== false && (linked ? await isForeignBook(linked) : foreign)) return { foreign: true }
        if (!weddingId) return { why }
        if (linked) return { why: 'other' }
        return { link: await ownerManageLink(weddingId, { by: 'bot', byPhone: true, deadlineAtMs: untilMs }) }
    }
    let timer
    const tooLate = new Promise(resolve => {
        timer = setTimeout(() => resolve({ why: 'failed' }), Math.max(0, untilMs - Date.now()))
    })
    try {
        return await Promise.race([find(), tooLate])
    } catch (error) {
        if (error?.code === 'PHONE_UNCONFIRMED') return { why: 'unconfirmed' }
        console.warn('[sales-agent] customer link failed', error?.code || 'UNKNOWN')
        return { why: 'failed' }
    } finally {
        clearTimeout(timer)
    }
}

// The owner's own WhatsApp number, in 972… form. When set, messages
// arriving FROM it are treated as commands rather than as a customer,
// so Lord can mute the bot mid-conversation from his phone. Unset means
// the feature is simply off.
const OWNER_PHONE = normalizePhone(process.env.SALES_AGENT_OWNER_PHONE || '')

// The owner trying the bot as a lead (ownerTestCore.js).
const TEST_STARTED = [
    'מצב בדיקה פעיל 🧪 מעכשיו הבוט עונה לך כמו לליד חדש.',
    'אפשר לפתוח כמו לקוח, למשל: מעניין אותי ספר ברכות לבר מצווה',
    'אם הבוט משתתק אחרי העברה לאדם, כותבים שוב: בדיקה',
    'דוח, שקט <מספר> ובוט <מספר> ממשיכים לעבוד כרגיל',
    'לסיום כותבים: סיום (נסגר לבד אחרי שעתיים בלי הודעות)',
].join('\n')
const TEST_STOPPED = 'מצב הבדיקה הסתיים. הפקודות הרגילות חזרו (דוח, שקט, בוט).'
const TEST_FAILED = 'לא הצלחתי לעדכן את מצב הבדיקה. אפשר לנסות שוב.'
const TEST_PHOTO = 'קיבלתי את התמונה. בבדיקה לא נוצרת דוגמת עיצוב אמיתית.'

function authorized(req) {
    const secret = process.env.SALES_AGENT_SECRET
    if (!secret) return false // fail CLOSED: an unset secret must not open the door
    const given = req.headers.get('x-wt-secret') || ''
    return given === secret
}

function metaInboundIdentity(body) {
    const providerMessageId = typeof body?.providerMessageId === 'string' ? body.providerMessageId.trim() : ''
    const providerAccountId = typeof body?.providerAccountId === 'string' ? body.providerAccountId.trim() : ''
    const providerChannel = typeof body?.providerChannel === 'string' ? body.providerChannel.trim() : ''
    if (!providerMessageId || !providerAccountId || providerChannel !== 'meta_whatsapp') return null
    if (providerMessageId.length > 500 || providerAccountId.length > 500) return null
    return { providerMessageId, providerAccountId, providerChannel }
}

function inboundClaimEventId(identity) {
    return `meta-inbound-${createHash('sha256')
        .update(JSON.stringify([identity.providerChannel, identity.providerAccountId, identity.providerMessageId]))
        .digest('hex')}`
}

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
    ...Object.fromEntries([1, 2, 3].flatMap(slot => [
        [`openingMedia${slot}Id`, null],
        [`openingMedia${slot}Kind`, null],
        [`openingMedia${slot}Url`, null],
        [`openingMedia${slot}Caption`, null],
        [`openingMedia${slot}VoiceNote`, false],
    ])),
}

function noDeliveryEnvelope(details = {}) {
    return {
        ok: details.ok !== false,
        ...(details.duplicate ? { duplicate: true } : {}),
        ...(details.processing ? { processing: true } : {}),
        handoff: false,
        noReply: details.noReply === true,
        ...(details.skipped ? { skipped: details.skipped } : {}),
        ...(details.paused ? { paused: true } : {}),
        ...(details.reason ? { reason: details.reason } : {}),
        ...EMPTY_DELIVERY_FIELDS,
    }
}

function hasDeliveryInstruction(payload) {
    if (!payload || typeof payload !== 'object') return false
    if (Array.isArray(payload.send) && payload.send.some(item => String(item || '').trim())) return true
    return [
        payload.sendText, payload.sendImage, payload.sendVideo, payload.sendAudio, payload.notifyOwner,
    ].some(value => typeof value === 'string' && value.trim())
}

// Every WhatsApp module in the live Make scenario is filtered on
// `shouldSend` being literally true, so a reply without the field never
// leaves. A path that already decided (opening, birthday, takeover,
// opening-only) keeps its own answer.
function withSendGate(payload) {
    if (typeof payload.shouldSend === 'boolean') return payload
    return { ...payload, shouldSend: payload.noReply !== true && hasDeliveryInstruction(payload) }
}

function transportEnvelope(payload) {
    return hasDeliveryInstruction(payload) ? withSendGate(payload) : noDeliveryEnvelope(payload)
}

function todayISO() {
    // Israel is UTC+2/+3; using local server time (UTC on Vercel) would
    // roll the date over at 02:00 or 03:00 Israel time and schedule
    // follow-ups a day early. Asia/Jerusalem is the business's clock.
    return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' })
}

async function recordInboundHeartbeatBestEffort(receivedAtMs) {
    let timeoutId
    const timeout = new Promise(resolve => {
        timeoutId = setTimeout(() => resolve('timeout'), INBOUND_HEARTBEAT_BUDGET_MS)
    })
    const write = Promise.resolve()
        .then(() => recordInboundHeartbeat({ receivedAtMs }))
        .then(() => 'recorded', () => 'failed')
    const result = await Promise.race([write, timeout])
    clearTimeout(timeoutId)
    if (result === 'timeout') console.warn('[sales-agent] inbound heartbeat timed out')
    if (result === 'failed') console.warn('[sales-agent] inbound heartbeat write failed')
}

const CANCEL_PLAN_BUDGET_MS = 1500

// The lead wrote: a message planned for them before that no longer fits, and a request to stop ends the
// messages we start, for good. Neither may cost the lead an answer, so neither can throw.
async function noteLeadWrote(phone, lead, text) {
    // A cancel that hangs is left behind: the release checks again that the lead has not written since.
    let timer
    const timeout = new Promise(resolve => { timer = setTimeout(() => resolve('timeout'), CANCEL_PLAN_BUDGET_MS) })
    const cancel = cancelPlanOnInbound(phone, lead).catch(() => console.error('[sales-agent] planned message not cancelled'))
    if (await Promise.race([cancel, timeout]) === 'timeout') console.warn('[sales-agent] planned message cancel timed out')
    clearTimeout(timer)
    await recordOptOutOnInbound(phone, lead, text).catch(() => console.error('[sales-agent] refusal not recorded'))
}

export async function POST(req) {
    // One end-to-end deadline starts before body parsing and claim work. It
    // leaves a fenced final reserve for durable fallback and HTTP transport.
    const routeDeadlineAtMs = Date.now() + INBOUND_ROUTE_DEADLINE_MS
    if (!authorized(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    // Not req.json(). Make builds the body by interpolating values into a
    // raw string, so one newline or quote in a customer's message makes it
    // stop being JSON — and a strict parse turns that into a 400, which
    // turns into silence for someone who asked a question. See inbound.js.
    let body, repaired
    {
        const raw = await req.text().catch(() => '')
        const parsed = parseInboundBody(raw)
        if (!parsed.body) {
            console.error('[sales-agent] unreadable body', parsed.reason)
            return NextResponse.json({ error: 'bad-json', reason: parsed.reason }, { status: 400 })
        }
        body = parsed.body
        repaired = parsed.repaired
    }
    if (repaired) {
        // Not an error — the customer is answered either way. Logged
        // because a rising count is the signal to go fix Make's body
        // template, and without this line nobody would ever know.
        console.warn('[sales-agent] repaired a malformed body from Make')
    }

    const wrapperEventId = String(body.eventId || '').trim()
    if (!wrapperEventId) return NextResponse.json({ error: 'missing-event-id' }, { status: 400 })
    const providerIdentity = metaInboundIdentity(body)
    if (!providerIdentity) {
        return NextResponse.json(noDeliveryEnvelope({
            ok: true,
            noReply: true,
            skipped: 'missing-provider-identity',
        }))
    }
    // Make can wrap one Meta delivery in more than one execution. Only the
    // original provider identity may fence the send; never derive it from
    // text, time, or Make's mutable wrapper id.
    const eventId = inboundClaimEventId(providerIdentity)

    // This authenticated request is already the Make heartbeat. Persist a
    // timestamp only; never copy the event ID, phone, message, or payload.
    // Give the health write a brief durability opportunity, then continue.
    // A stalled or failed monitoring write must never delay event claiming,
    // duplicate fencing, or the customer response.
    await recordInboundHeartbeatBestEffort(Date.now())

    let text = String(body?.text || '').trim()
    let messageType = body.messageType
    const unreadable = isUnreadableInbound(body)
    // What the lead record keeps instead of words that never arrived.
    let heard = null

    // Who sent this, and to whom. On a coexistence number Meta echoes
    // the business's OWN outgoing messages back through the same webhook,
    // so "the sender" is not automatically the customer.
    const businessPhone = normalizePhone(body?.businessPhone)
    const from = normalizePhone(body?.from)
    const to = normalizePhone(body?.to)
    const fieldName = String(body?.field || '')
    const outgoing =
        (!!businessPhone && !!from && from === businessPhone) || /echo/i.test(fieldName)

    // For an echo the customer is the RECIPIENT; for a normal message the
    // sender. `body.phone` stays the fallback so the older Make mapping,
    // which sent only that, keeps working unchanged.
    const sender = outgoing ? to || normalizePhone(body?.phone) : normalizePhone(body?.phone) || from
    if (!sender) return NextResponse.json({ error: 'bad-phone' }, { status: 400 })
    // Lord can try the bot as a lead from his own phone: "בדיקה" opens the test
    // and "סיום" closes it. While it is open his messages run as a new lead under
    // a test number; Make still sends the answers to the phone that wrote.
    const fromOwner = !!OWNER_PHONE && sender === OWNER_PHONE
    const testCommand = fromOwner && !outgoing ? parseOwnerTestCommand(text) : null
    // The report, mute, draft and follow-up preview commands keep working in the middle of a test.
    let ownerCommand = false
    if (fromOwner && !outgoing && !testCommand) {
        const named = parseOwnerCommand(text)
        ownerCommand = !!parseOwnerDraftCommand(text) || named?.action === 'digest' || !!named?.phone
            || isNudgePreviewCommand(text)
    }
    let testing = false
    if (fromOwner && !testCommand && !ownerCommand) {
        try {
            testing = await ownerTestActive()
        } catch {
            console.error('[sales-agent] owner test state unreadable')
        }
    }
    const phone = testing ? OWNER_TEST_PHONE : sender
    if (Date.now() >= routeDeadlineAtMs) return NextResponse.json({ error: 'inbound-deadline-exhausted' }, { status: 503 })

    let claim
    try {
        claim = await claimInboundEvent({
            eventId,
            wrapperEventId,
            ...providerIdentity,
            phone,
            occurredAt: body.occurredAt,
        })
    } catch {
        console.error('[sales-agent] event claim failed')
        return NextResponse.json({ error: 'event-claim-failed' }, { status: 503 })
    }
    if (claim.action === 'cached') {
        return NextResponse.json(noDeliveryEnvelope({ ok: true, duplicate: true }))
    }
    if (claim.action === 'busy') {
        return NextResponse.json(noDeliveryEnvelope({ ok: true, duplicate: true, processing: true }), { status: 202 })
    }
    // Keep what an identified customer sent, before any exit below (stale,
    // paused, existing customer) can end the request without saving it. It
    // runs after the response, so it cannot delay or change the reply.
    // Lord's own phone and the echoes of outgoing messages are not customers.
    if (!outgoing && !fromOwner) {
        scheduleCustomerCapture({ eventId, phone, body }, { onStored: () => draftForCustomer({ eventId, phone }) })
    }
    const providerDeadlineAtMs = routeDeadlineAtMs - FALLBACK_COMMIT_RESERVE_MS

    // Once this worker owns the event, no response may leave without
    // finalizing it. A stale worker must go silent rather than replaying
    // an answer that a newer worker has already made durable.
    const complete = async (payload, transport = payload) => {
        const outcome = {
            sendText: payload.sendText || '',
            sendImage: payload.sendImage || null,
            sendImageCaption: payload.sendImageCaption || null,
            sendVideo: payload.sendVideo || null,
            sendVideoCaption: payload.sendVideoCaption || null,
            // Handoff is reserved for an actual human takeover. An
            // intentional no-send event remains truthful in the event
            // record, so a duplicate cannot turn silence into a handoff.
            handoff: payload.handoff === true,
            noReply: payload.noReply === true,
            skipped: payload.skipped || null,
            stage: payload.stage || null,
            followUpAt: payload.followUpAt || null,
            notifyOwner: payload.notifyOwner || null,
        }
        try {
            const result = await completeInboundEvent({ eventId, claimToken: claim.claimToken, outcome })
            if (result.action === 'completed') return NextResponse.json(transportEnvelope(transport))
            if (result.action === 'cached') {
                return NextResponse.json(noDeliveryEnvelope({ ok: true, duplicate: true }))
            }
            return NextResponse.json(noDeliveryEnvelope({ ok: true, duplicate: true, processing: true }), { status: 202 })
        } catch {
            console.error('[sales-agent] event completion failed')
            return NextResponse.json({ error: 'event-completion-failed' }, { status: 503 })
        }
    }

    // A provider queue can survive an outage longer than the customer's
    // context. Replaying those records as fresh conversations produces the
    // worst possible recovery: a surprise sales reply hours later. Complete
    // the event durably so provider retries stay silent, but do no
    // conversation, media, breaker, or model work.
    const inboundAge = decideInboundAge({ occurredAt: body.occurredAt })
    if (inboundAge.action !== 'process') {
        // Late, but the lead did write: a message planned for them before that must not go out. A
        // reaction or an empty event is not a message, as below.
        const isMessage = text || (messageType !== 'text' && !QUIET_INBOUND_TYPES.has(body.providerType))
        if (inboundAge.action === 'skip-stale' && !outgoing && !fromOwner && isMessage) {
            try {
                await noteLeadWrote(phone, await getLead(phone), text)
            } catch {
                console.error('[sales-agent] lead read failed for a late message')
            }
        }
        const skipped = {
            'skip-stale': 'stale-inbound',
            'skip-pre-cutover': 'pre-cutover-inbound',
            'skip-invalid-timestamp': 'invalid-inbound-timestamp',
            'skip-future-timestamp': 'future-inbound-timestamp',
        }[inboundAge.action] || 'invalid-inbound-timestamp'
        return complete({
            ok: true,
            shouldSend: false,
            send: [],
            sendText: '',
            handoff: false,
            noReply: true,
            skipped,
        })
    }

    // A breaker fallback is not durable until the handoff state and inbound
    // completion both succeed. If either write fails, leave the claim for a
    // retry rather than claiming that a human was notified when they were not.
    const completeProviderFallback = async () => {
        try {
            if (Date.now() >= routeDeadlineAtMs) return NextResponse.json({ error: 'provider-fallback-deadline-exhausted' }, { status: 503 })
            const result = await persistProviderFallback({
                eventId,
                claimToken: claim.claimToken,
                claimGeneration: claim.claimGeneration,
                phone,
                reason: AI_OUTAGE_REASON,
                // This is a technical handoff, not a customer request for a
                // person. Keep the 48-hour human-pause safety window, then let
                // the normal WhatsApp follow-up ladder recover the sale.
                recoveryFollowUpAt: addDaysISO(today, 2),
                outcome: {
                    sendText: AI_OUTAGE_REPLY,
                    stage: 'handoff',
                    handoff: true,
                    notifyOwner: ownerPing(phone, AI_OUTAGE_REASON, { name: body.profileName || lead?.name }),
                },
                deadlineAtMs: routeDeadlineAtMs,
            })
            if (result.action === 'completed') {
                return NextResponse.json({
                    ok: true,
                    send: [AI_OUTAGE_REPLY],
                    sendText: AI_OUTAGE_REPLY,
                    stage: 'handoff',
                    handoff: true,
                    handoffReason: AI_OUTAGE_REASON,
                    notifyOwner: ownerPing(phone, AI_OUTAGE_REASON, { name: body.profileName || lead?.name }),
                })
            }
            if (result.action === 'cached') {
                return NextResponse.json(noDeliveryEnvelope({ ok: true, duplicate: true }))
            }
            if (result.action === 'busy') return NextResponse.json(noDeliveryEnvelope({ ok: true, duplicate: true, processing: true }), { status: 202 })
            return NextResponse.json({ error: 'provider-fallback-stale' }, { status: 503 })
        } catch {
            console.error('[sales-agent] provider fallback commit failed')
            return NextResponse.json({ error: 'provider-fallback-commit-failed' }, { status: 503 })
        }
    }

    if (!text && messageType === 'text') {
        // Reactions and empty text events stay quiet. Their event is still
        // finalized above so a provider retry cannot later wake the bot.
        return complete({ ok: true, send: [], sendText: '', handoff: false, noReply: true, skipped: 'empty-text' })
    }

    // A thumbs-up or a WhatsApp notice is not a message to answer, and not a
    // reason to take the chat away from the bot.
    if (!outgoing && !text && QUIET_INBOUND_TYPES.has(body.providerType)) {
        return complete({ ok: true, send: [], sendText: '', handoff: false, noReply: true, skipped: 'not-a-message' })
    }

    // Load the owner-controlled mode before any branch that could create a
    // customer-visible fallback. In opening-only mode the configured opening
    // is the sole permitted automated message; database or settings trouble
    // must therefore fail silent, never invent a support/handoff reply.
    let custom = []
    try {
        const mediaRows = await listMedia()
        custom = Array.isArray(mediaRows) ? mediaRows : []
    } catch {
        console.warn('[sales-agent] media library read failed; using built-ins')
    }
    const library = mergeMedia(MEDIA, custom) || MEDIA || {}
    const stats = Object.fromEntries(custom.map(m => [m.key, m]))
    const perf = performanceNote(stats, library)
    let settings
    try {
        settings = await readSalesSettings({ registeredMediaKeys: Object.keys(library) })
    } catch {
        console.warn('[sales-agent] settings read failed; using safe defaults')
        settings = resolveSalesSettings(DEFAULT_SALES_SETTINGS, { registeredMediaKeys: Object.keys(library) })
    }
    const today = todayISO()
    // A second message a few seconds after the first must read the lead the first one writes.
    if (!outgoing && !fromOwner) await waitForEarlierInbound({ eventId, phone })
    let lead
    try {
        lead = await getLead(phone)
    } catch {
        console.error('[sales-agent] lead read failed')
        if (!settings.enabled || settings.mode === 'opening_only') {
            return complete({
                ok: true, shouldSend: false, send: [], sendText: '', hasImage: false, hasVideo: false,
                handoff: false, noReply: true,
                skipped: settings.enabled ? 'opening-only-state-unavailable' : 'agent-disabled',
            })
        }
        return complete({ ok: true, send: [FALLBACK_REPLY], sendText: FALLBACK_REPLY, handoff: true, notifyOwner: ownerPing(phone, 'שגיאת מסד נתונים — הבוט לא הצליח לקרוא את הליד') })
    }

    if (!outgoing && !fromOwner) await noteLeadWrote(phone, lead, text)

    // ── Lord answered in the chat himself ────────────────────────────
    //
    // The single most embarrassing thing this bot can do is talk over its
    // owner. If a message went out from the business and it is not one
    // this bot just wrote, a human is in the conversation — so the bot
    // steps back for 48 hours, exactly as it does after a handoff.
    //
    // Silence here is the whole feature: no reply, no owner ping. Lord
    // knows he is typing.
    if (testing) {
        // The bot's own answer echoing back must not read as Lord taking the chat over.
        if (outgoing) return complete({ ok: true, send: [], sendText: '', handoff: false, noReply: true, skipped: 'owner-test-echo' })
        await noteOwnerWrote().catch(() => console.error('[sales-agent] owner window not recorded'))
        await touchOwnerTest().catch(() => console.error('[sales-agent] owner test not extended'))
    }
    if (outgoing) {
        if (isOwnEcho(lead, text)) {
            return complete({ ok: true, send: [], sendText: '', handoff: false, noReply: true, skipped: 'own-echo' })
        }
        // He answered himself: a waiting draft must not follow him.
        await cancelDraftsFor(phone).catch(() => console.error('[sales-agent] draft cancel failed'))
        try {
            await setHuman(phone, true, 'ענית בעצמך בשיחה')
        } catch {
            console.error('[sales-agent] auto-pause failed')
            return NextResponse.json({ error: 'owner-takeover-persist-failed' }, { status: 503 })
        }
        return complete(
            { ok: true, send: [], sendText: '', handoff: true, noReply: false, paused: true, reason: 'owner-replied' },
            {
                ok: true, send: [], sendText: '', hasImage: false, hasVideo: false,
                shouldSend: false, handoff: false, noReply: true, paused: true, reason: 'owner-replied',
            },
        )
    }

    // ── A command from Lord's own phone ──────────────────────────────
    // He is never a lead, so this branch also stops the bot from trying
    // to sell a wedding book to its owner.
    if (OWNER_PHONE && phone === OWNER_PHONE) {
        // His message opens the window in which drafts can reach his phone.
        await noteOwnerWrote().catch(() => console.error('[sales-agent] owner window not recorded'))
        if (testCommand) {
            let answer = testCommand === 'start' ? TEST_STARTED : TEST_STOPPED
            try {
                await (testCommand === 'start' ? startOwnerTest() : stopOwnerTest())
            } catch {
                console.error('[sales-agent] owner test command failed')
                answer = TEST_FAILED
            }
            return complete({ ok: true, send: [answer], sendText: answer, skipped: 'owner-command' })
        }
        if (isNudgePreviewCommand(text)) {
            const answer = await nudgePreviewAnswer(phone)
            return complete({ ok: true, send: [answer], sendText: answer, skipped: 'owner-command' })
        }
        const draftCommand = parseOwnerDraftCommand(text)
        if (draftCommand) {
            const answer = await runDraftCommand(draftCommand)
            return complete({ ok: true, send: [answer], sendText: answer, skipped: 'owner-command' })
        }
        const cmd = parseOwnerCommand(text)
        if (!cmd) {
            return complete({ ok: true, send: [], sendText: '', handoff: false, noReply: true, skipped: 'owner-message' })
        }
        // The digest is about the whole pipeline, so it takes no number
        // and must be handled before the "give me a number" guard.
        if (cmd.action === 'digest') {
            try {
                const d = await buildOwnerDigest()
                return complete({ ok: true, send: [d], sendText: d, skipped: 'owner-command' })
            } catch {
                console.error('[sales-agent] digest command failed')
                const oops = 'לא הצלחתי להרכיב את הדוח כרגע.'
                return complete({ ok: true, send: [oops], sendText: oops, skipped: 'owner-command' })
            }
        }

        const target = normalizePhone(cmd.phone)
        if (!target) {
            const help = 'צריך מספר. למשל:\nשקט 0501234567\nבוט 0501234567\nסטטוס 0501234567\n\nאו פשוט: דוח'
            return complete({ ok: true, send: [help], sendText: help, skipped: 'owner-command' })
        }
        let reply
        try {
            if (cmd.action === 'pause') {
                await setHuman(target, true, 'השתקת את הבוט מהטלפון')
                reply = `הבוט שותק מול ${target} ל-48 שעות.`
            } else if (cmd.action === 'resume') {
                await setHuman(target, false)
                reply = `הבוט חזר לטפל ב-${target}.`
            } else {
                const t = await getLead(target)
                reply = t?.isNew
                    ? `אין ליד עם המספר ${target}.`
                    : `${target}\nשלב: ${t.stage || 'new'}\nמושתק: ${isPausedForHuman(t) ? 'כן' : 'לא'}\nמעקב: ${t.followUpAt || 'אין'}\n${t.notes || ''}`.trim()
            }
        } catch {
            console.error('[sales-agent] owner command failed')
            reply = 'הפעולה נכשלה. נסה שוב.'
        }
        return complete({ ok: true, send: [reply], sendText: reply, skipped: 'owner-command' })
    }

    // A customer who answers "הסר" to a follow-up is never sent another one.
    // Before the pause and customer branches, which would swallow it.
    if (messageType === 'text' && OPT_OUT.test(text)) {
        let stopped = 0
        try {
            stopped = await optOutCustomer(phone)
        } catch {
            console.error('[sales-agent] follow-up opt-out failed')
        }
        if (stopped) {
            return complete({
                ok: true, send: [OPT_OUT_REPLY], sendText: OPT_OUT_REPLY, handoff: false, noReply: false,
                skipped: 'customer-opt-out',
            })
        }
    }

    if (!settings.enabled) {
        return complete({
            ok: true, shouldSend: false, send: [], sendText: '', hasImage: false, hasVideo: false,
            handoff: false, noReply: true, skipped: 'agent-disabled',
        })
    }

    // Firestore only knows conversations that already passed through this
    // agent. BusinessOS also holds the historical WhatsApp import. Before a
    // locally-new phone is allowed to receive the opening bundle, prove that
    // it has no older conversation there. An unavailable check is treated as
    // prior history: the normal answer may continue, but never a cold reset.
    if (lead.isNew === true && !testing) {
        const prior = await readPriorConversationContext(phone, { occurredAt: body.occurredAt })
        if (prior.state === 'found') {
            lead = {
                ...lead,
                isNew: false,
                hasPriorConversation: true,
                eventType: lead.eventType || prior.eventType,
                eventDate: lead.eventDate || prior.eventDate,
                name: lead.name || prior.celebrantName,
                stage: prior.stage || lead.stage,
                notes: lead.notes || prior.summary,
                historicalMessageCount: prior.messageCount,
                historicalLastMessageAt: prior.lastMessageAt,
            }
        } else {
            lead = { ...lead, hasPriorConversation: prior.hasPriorConversation === true }
        }
    }

    // Keeping the record is never a reason to fail the answer.
    const keepInbound = async record => {
        try {
            await recordInboundOnly(phone, { ...record, atMs: parseOccurredAt(body.occurredAt) ?? Date.now() })
        } catch {
            console.warn('[sales-agent] inbound not recorded')
        }
    }

    // A human already took this conversation. The bot must not talk over
    // Lord mid-negotiation — that is the fastest way to lose a warm lead.
    // What the lead writes meanwhile is still kept for whoever opens the chat.
    if (isPausedForHuman(lead)) {
        await keepInbound({ text, messageType: unreadable ? 'unreadable' : messageType, providerType: body.providerType })
        return complete({ ok: true, send: [], sendText: '', handoff: false, noReply: true, paused: true, stage: lead.stage || 'handoff' })
    }

    // ── Already a customer ───────────────────────────────────────────
    //
    // Someone who has paid is not a lead. Pitching them the packages
    // tells them nobody here knows who they are, and the questions they
    // actually ask — where is my book, can I still add a blessing — are
    // support, not sales. So the bot acknowledges, pings Lord, and mutes
    // itself.
    //
    // Two ways to be a customer: the bot closed them (stage), or they
    // bought before the bot existed (a wedding with their phone on it).
    // The second is checked on every message. Checking only the first one
    // missed everybody after their first mute: muting creates the lead
    // document, so 48 hours later they looked like an ordinary lead and
    // were sold to.
    let customer = null
    // A third way: "print my book" from the start page. They are told where to pay inside the book,
    // and the chat is a person's from here: someone with a book is a customer, not a lead.
    const wantsPrint = isPrintRequest(text)
    if (lead.stage === 'closed_won') {
        customer = { weddingId: lead.weddingId || null, ownerName: lead.name || null }
    } else if (wantsPrint) {
        customer = { weddingId: null, ownerName: lead.name || null }
    } else if (!testing) {
        customer = await findCustomerByPhone(phone)
    }
    if (customer) {
        try {
            await setHuman(phone, true, wantsPrint ? 'בקשה להדפסה מספר שנפתח באתר' : 'לקוח קיים כתב')
        } catch {
            console.error('[sales-agent] customer mute failed')
        }
        if (settings.mode === 'opening_only') {
            return complete({
                ok: true,
                shouldSend: false,
                send: [],
                sendText: '',
                handoff: false,
                noReply: true,
                customer: true,
                skipped: 'opening-only-customer',
                notifyOwner: ownerPing(phone, 'לקוח קיים כתב — האוטומציה נשארה שקטה', {
                    name: customer.ownerName || lead.name,
                    stage: lead.stage,
                    lastText: text,
                }),
            })
        }
        const { link, why, foreign } = wantsPrint ? {} : testing ? { why: 'test' } : await customerLink(phone, lead, providerDeadlineAtMs)
        const answer = wantsPrint ? PRINT_IN_BOOK_REPLY : foreign ? FOREIGN_CUSTOMER_REPLY : customerReply(link)
        const reply = {
            ok: true,
            send: [answer],
            sendText: answer,
            handoff: true,
            customer: true,
            notifyOwner: ownerPing(phone, wantsPrint ? 'בקשה להדפסת ספר מהאתר — קיבלו את הדרך לתשלום, השיחה שלך' : `לקוח קיים כתב — הבוט לא מכר לו, השיחה שלך${link || foreign ? '' : `. קישור לניהול הספר לא נשלח: ${NO_LINK_WHY[why] || NO_LINK_WHY.failed}`}`, {
                name: customer.ownerName || lead.name,
                stage: lead.stage,
                lastText: text,
            }),
        }
        // The event record keeps the words without the link; only the message itself carries it.
        return complete({ ...reply, sendText: hideManageLinks(answer) }, reply)
    }

    // A stranger who opens a chat with something we cannot read or hear gets the
    // normal first message. On 30.11 one was told a person would get back to her.
    if ((unreadable || messageType === 'audio') && lead.isNew === true && lead.hasPriorConversation !== true) {
        console.warn(`[sales-agent] unreadable first message type=${body.providerType}`)
        heard = messageType === 'audio' ? '[הודעה קולית]' : `[הודעה שלא נקראה: ${body.providerType}]`
        text = 'היי'
        messageType = 'text'
    }

    // Which track a new lead is sold on, decided from their first message or the ad's headline and
    // kept (12.12.2026, the owner: bar and bat mitzvah are 990 with the stands, with no free book).
    const adHeadline = body.referral?.headline
    const newOffer = offerForNewLead({ lead, text, adHeadline })
    // What only the ad says (their words do not) is carried along: which child, and the event.
    const adKind = newOffer && !eventTypeOf(text) ? firstMessageKind(text, adHeadline) : null
    const adEvent = adKind && adKind !== 'both' ? `${adKind}_mitzvah` : null
    if (newOffer) lead = { ...lead, offer: newOffer, adKind, ...(adEvent ? { eventType: adEvent } : {}) }
    // The answer to the name question gives an age that is not a mitzvah age: a birthday from here on.
    const otherAge = !!lead.offer && lead.designSample?.status === 'offered' && statesOtherAge(text)
    if (otherAge) lead = { ...lead, eventType: 'birthday' }
    // Ad copy only, nothing about the person: the one way to see what a real tap sends.
    if (lead.isNew === true && adHeadline) {
        console.log('[sales-agent] first message from an ad', { headline: String(adHeadline).slice(0, 80), track: newOffer || 'standard' })
    }

    // A picture that answers the free-sample offer: queued for drawing, and
    // the chat stays with the bot. If it cannot be queued, it falls through to
    // the usual attachment handling and goes to Lord.
    if (body.mediaId && acceptsSamplePhoto({ lead, messageType }) && !isOwnMediaEcho(lead, messageType, Date.now())) {
        if (testing) return complete({ ok: true, send: [TEST_PHOTO], sendText: TEST_PHOTO, handoff: false, noReply: false })
        const ack = samplePhotoAck(lead.designSample.kind, { disclose: !!lead.offer })
        let received = null
        try {
            received = await receiveSamplePhoto({ phone, mediaId: body.mediaId, profileName: body.profileName, ack })
        } catch {
            console.error('[sales-agent] sample photo not queued')
        }
        if (received) {
            scheduleSamplePhoto(received.id, body.mediaId)
            if (received.repeat) {
                return complete({ ok: true, send: [], sendText: '', handoff: false, noReply: true, skipped: 'sample-extra-photo' })
            }
            // Not a handoff: Make would report one onward as a human takeover.
            notifyOwnerOfPhoto(samplePing(phone, body.profileName))
            return complete({
                ok: true,
                send: [ack],
                sendText: ack,
                hasImage: false,
                hasVideo: false,
                stage: lead.stage || 'engaged',
                handoff: false,
                noReply: false,
            })
        }
    }

    // ── Tali (24.12.2026, the owner) ────────────────────────────────
    // Fixed words for every incoming text, in place of the openings, the sign sample and the model
    // below. Everything above still holds: the pause, the customers, the opt-out, the bot switch.
    // Only new chats and the ones she already holds: a lead in the middle of the earlier script
    // (a sign sample asked for, a price already told) stays with it.
    const hers = !!lead.tali || (lead.isNew === true && lead.hasPriorConversation !== true)
    if (taliOn() && hers && settings.mode === 'full_sales' && messageType === 'text' && text) {
        // 27.12.2026: with TALI_PAY_AT_END a new bar or bat mitzvah lead gets a free book instead.
        const free = lead.tali?.flow === 'free'
            ? payAtEndOn() || !!lead.tali.bookId
            : payAtEndOn() && startsFree({ lead, text, adHeadline: body.referral?.headline })
        let turn = (free ? taliFreeTurn : taliTurn)({ lead, text, adHeadline: body.referral?.headline, unheard: !!heard })
        if (turn.open) turn = await openForLead(turn, phone)
        if (turn.miss) turn = await answerMiss({ turn, lead, text, settings, deadlineAtMs: providerDeadlineAtMs, todayISO: todayISO() })
        const photos = turn.photo ? nameCoverParts(turn.photo, eventId) : turn.picture ? taliPriceParts(custom, eventId) : []
        // A picture that did not go out was not seen: she still offers the price later.
        const tali = turn.picture && !photos.length ? { ...turn.tali, shown: lead.tali?.shown === true } : turn.tali
        const parsed = {
            malformed: false,
            messages: turn.message ? [turn.message] : [],
            ...(turn.message ? {} : { noReply: true }),
            stage: turn.stage,
            handoff: turn.handoff,
            handoffReason: turn.handoffReason,
            image: photos[0]?.key || null,
            openingMediaKeys: photos.map(part => part.key),
            eventType: turn.eventType,
            eventDate: null,
            celebrantName: turn.celebrantName,
            tali,
            callbackPromised: null,
            followUpAt: null,
        }
        const sequence = photos.length
            ? [{
                partId: createHash('sha256').update(`opening:${eventId}:answer`).digest('hex').slice(0, 32),
                order: 1, kind: 'text', text: turn.message, mediaKey: null, demoEvidence: false,
            }, ...photos]
            : []
        const responsePayload = withSendGate({
            ok: true,
            ...(parsed.noReply ? { noReply: true } : {}),
            send: parsed.messages,
            sendText: turn.message,
            sendImage: photos[0]?.url || null,
            sendImageCaption: photos[0]?.caption || null,
            hasImage: photos.length > 0,
            sendVideo: null,
            sendVideoCaption: null,
            hasVideo: false,
            openingMediaCount: photos.length,
            openingMediaParts: photos,
            ...slotFields(photos),
            openingSequenceParts: sequence,
            postOpeningText: '',
            openingAnswerId: sequence[0]?.partId || null,
            openingAnswerText: sequence[0]?.text || null,
            openingImage1Id: photos[0]?.partId || null,
            openingImage1Url: photos[0]?.url || null,
            openingImage1Caption: photos[0]?.caption || null,
            openingImage2Id: photos[1]?.partId || null,
            openingImage2Url: photos[1]?.url || null,
            openingImage2Caption: photos[1]?.caption || null,
            openingClosingId: null,
            openingClosingText: null,
            stage: turn.stage,
            handoff: turn.handoff,
            followUpAt: null,
            notifyOwner: turn.teamNote
                ? ownerPing(phone, turn.teamNote, { name: turn.celebrantName || lead.name, stage: turn.stage, lastText: heard || text })
                : hotLeadPing(phone, parsed, lead, { name: lead.name || body.profileName, lastText: heard || text }),
        })
        try {
            const durable = await completeSuccessfulExchange({
                eventId,
                claimToken: claim.claimToken,
                claimGeneration: claim.claimGeneration,
                exchange: {
                    phone, incomingText: heard || text, parsed, followUpAt: null, profileName: body.profileName,
                    source: resolveSource({ isNew: !!lead.isNew, text, existing: lead.source, fallback: body.source }),
                    variant: null, isNew: !!lead.isNew,
                },
                outcome: responsePayload,
                deadlineAtMs: routeDeadlineAtMs,
            })
            if (durable.action === 'completed') {
                compactLeadBestEffort(phone)
                // After the reply is out, so the mail never holds the lead's answer back.
                if (responsePayload.notifyOwner) {
                    const run = () => mailTaliAlert(responsePayload.notifyOwner)
                    try {
                        after(run)
                    } catch {
                        run()
                    }
                }
                return NextResponse.json(responsePayload)
            }
            if (durable.action === 'cached') return NextResponse.json(noDeliveryEnvelope({ ok: true, duplicate: true }))
            return NextResponse.json({ error: durable.action === 'deadline' ? 'success-commit-deadline-exhausted' : 'success-commit-stale' }, { status: 503 })
        } catch {
            console.error('[sales-agent] success commit failed')
            return NextResponse.json({ error: 'success-commit-failed' }, { status: 503 })
        }
    }

    // The birthday journey is independent from the A/B/C opening
    // experiment. It is deliberately evaluated only after the provider
    // claim, age fence, history lookup, human pause, and paid-customer
    // checks above. Disabled or weight-zero control leaves this route on
    // its existing path without loading any birthday copy.
    const birthdayExperiment = settings.birthdayExperiment
    if (birthdayExperiment?.enabled === true && Number(birthdayExperiment.weight) > 0) {
        let birthdayRuntime
        try {
            const variableVersions = await loadBirthdayVariableVersions(birthdayExperiment)
            birthdayRuntime = prepareBirthdayRuntime({
                lead,
                experiment: birthdayExperiment,
                inbound: { kind: messageType, text, mediaId: body.mediaId },
                provider: providerIdentity,
                variableVersions,
                eventId,
            })
        } catch {
            console.warn('[sales-agent] birthday copy resolution failed')
            return NextResponse.json({ error: 'birthday-copy-resolution-failed' }, { status: 503 })
        }
        if (birthdayRuntime.eligible) {
            const result = birthdayRuntime.result
            const parts = Array.isArray(result?.parts) ? result.parts : []
            const textParts = parts.filter(part => part?.kind === 'text' && String(part.text || '').trim())
            const sendText = textParts.map(part => String(part.text).trim()).join('\n\n')
            if (!sendText || textParts.length !== 1) {
                return NextResponse.json({ error: 'birthday-copy-invalid' }, { status: 503 })
            }
            const answerPart = textParts[0]
            const parsed = {
                malformed: false,
                messages: [sendText],
                stage: 'engaged',
                handoff: false,
                handoffReason: null,
                image: null,
                openingMediaKeys: [],
                eventType: lead.eventType || null,
                eventDate: lead.eventDate || null,
                callbackPromised: null,
                followUpAt: null,
            }
            const responsePayload = {
                ok: true,
                shouldSend: true,
                send: [sendText],
                sendText,
                sendImage: null,
                sendImageCaption: null,
                hasImage: false,
                sendVideo: null,
                sendVideoCaption: null,
                hasVideo: false,
                sendAudio: null,
                sendAudioCaption: null,
                sendAudioVoiceNote: false,
                hasAudio: false,
                openingMediaCount: 0,
                openingMediaParts: [],
                openingSequenceParts: [{ ...answerPart, order: 1 }],
                postOpeningText: '',
                openingAnswerId: answerPart.partId,
                openingAnswerText: sendText,
                openingClosingId: null,
                openingClosingText: null,
                stage: 'engaged',
                handoff: false,
                followUpAt: null,
                notifyOwner: null,
                birthdayGift: { responseSlot: result.responseSlot, action: result.action },
            }
            const exchange = {
                phone,
                incomingText: heard || text || `[${messageType}]`,
                parsed,
                followUpAt: null,
                profileName: body?.profileName,
                source: resolveSource({ isNew: !!lead.isNew, text, existing: lead.source, fallback: body?.source }),
                variant: null,
                isNew: !!lead.isNew,
                birthdayRuntime: {
                    expectedStateVersion: birthdayRuntime.expectedStateVersion,
                    enrollment: birthdayRuntime.enrollment,
                    state: birthdayRuntime.state,
                    action: result.action,
                    responseSlot: result.responseSlot,
                },
            }
            try {
                const durable = await completeSuccessfulExchange({
                    eventId,
                    claimToken: claim.claimToken,
                    claimGeneration: claim.claimGeneration,
                    exchange,
                    outcome: responsePayload,
                    deadlineAtMs: routeDeadlineAtMs,
                })
                if (durable.action === 'completed') {
                    compactLeadBestEffort(phone)
                    return NextResponse.json(responsePayload)
                }
                if (durable.action === 'cached') return NextResponse.json(noDeliveryEnvelope({ ok: true, duplicate: true }))
                return NextResponse.json({ error: durable.action === 'deadline' ? 'birthday-commit-deadline-exhausted' : 'birthday-commit-stale' }, { status: 503 })
            } catch {
                console.error('[sales-agent] birthday exchange commit failed')
                return NextResponse.json({ error: 'birthday-exchange-commit-failed' }, { status: 503 })
            }
        }
    }

    // The published A/B/C opening experiment is deterministic and has no
    // model dependency. A lead is enrolled only once; subsequent inbound
    // events resume the pinned revision and state instead of restarting.
    let openingRuntime
    try {
        // Text in full-sales mode cannot execute the script. A retired
        // variable or unavailable script asset must not block its answer.
        const variableVersions = settings.mode === 'full_sales' && messageType === 'text'
            ? {}
            : await loadOpeningVariableVersions(settings.openingExperiment)
        // The mitzvah track has one opening of its own; the experiment scripts speak of the other.
        openingRuntime = isMitzvahLead(lead, text) ? { eligible: false } : await prepareOpeningRuntime({
            lead,
            experiment: settings.openingExperiment,
            leadKey: phone,
            inbound: { kind: messageType, text, mediaId: body.mediaId },
            library,
            variableVersions,
            leadContext: {
                first_name: body?.profileName || lead.name || null,
                event_type: lead.eventType || null,
                event_date: lead.eventDate || null,
                child_name: lead.childName || null,
                days_to_event: lead.daysToEvent ?? null,
                payment_link: lead.paymentLink || null,
            },
            signDownload: signOpeningVariableDownload,
            eventId,
            // Full-sales text always reaches the contextual policy before
            // an old/published script can issue another request or promise.
            // Existing promised photo/approval events keep their state flow.
            yieldWhenSilent: settings.mode === 'full_sales',
        })
    } catch {
        console.warn('[sales-agent] opening terminal opening-variable-resolution-failed')
        return NextResponse.json({ error: 'opening-variable-resolution-failed' }, { status: 503 })
    }
    if (openingRuntime.eligible) {
        const { result, enrollment, expectedStateVersion, replyToExposure } = openingRuntime
        const sequenceParts = result.parts || []
        const textParts = sequenceParts.filter(part => part.kind === 'text' && String(part.text || '').trim())
        const images = sequenceParts.filter(part => part.kind === 'image')
        const videos = sequenceParts.filter(part => part.kind === 'video')
        const audios = sequenceParts.filter(part => part.kind === 'audio')
        const mediaParts = sequenceParts.filter(part => ['image', 'video', 'audio'].includes(part.kind))
        const answerPart = textParts[0] || null
        const closingParts = textParts.slice(1)
        const closingText = closingParts.map(part => String(part.text || '').trim()).filter(Boolean).join('\n\n')
        const transportSequenceParts = [
            ...(answerPart ? [{ ...answerPart, order: 1 }] : []),
            ...mediaParts.map((part, index) => ({ ...part, order: index + (answerPart ? 2 : 1) })),
            ...(closingText ? [{
                ...closingParts[0],
                order: mediaParts.length + (answerPart ? 2 : 1),
                text: closingText,
            }] : []),
        ]
        const transportMessages = [answerPart?.text, closingText].filter(Boolean)
        const variantId = enrollment?.variantId || lead.openingVariantId
        const variantRevision = enrollment?.variantRevision || lead.openingVariantRevision
        const shouldSend = sequenceParts.length > 0
        const manualPhotoHandoff = result.completed === true
            && result.captures?.childPhotoReceived === true
            && !result.approvalRequest
            && result.captures?.designApproved !== true
        const manualPhotoHandoffReason = manualPhotoHandoff
            ? 'התקבלה תמונת ילד — בר מכין את הדוגמה וממשיך ידנית'
            : null
        // The account currently has no approved business-initiated templates.
        // Arm the first nudge for today in full-sales mode; the due queue adds a
        // four-hour idle floor, and the twice-daily cron catches it while the
        // customer's 24-hour WhatsApp service window is still open.
        const openingFollowUpAt = settings.mode === 'full_sales' && shouldSend && !manualPhotoHandoff
            ? today
            : null
        const parsed = {
            malformed: false,
            messages: transportMessages,
            stage: manualPhotoHandoff ? 'handoff' : result.completed ? 'opening_completed' : 'engaged',
            handoff: manualPhotoHandoff,
            handoffReason: manualPhotoHandoffReason,
            image: images[0]?.mediaKey || null,
            openingMediaKeys: sequenceParts.flatMap(part => part.mediaKey ? [part.mediaKey] : []),
            eventType: result.captures?.eventType || lead.eventType || null,
            eventDate: result.captures?.eventDate || lead.eventDate || null,
            callbackPromised: null,
            followUpAt: openingFollowUpAt,
        }
        const responsePayload = {
            ok: true,
            shouldSend,
            send: transportMessages,
            sendText: answerPart?.text || '',
            sendImage: images[0]?.url || null,
            sendImageCaption: images[0]?.caption || null,
            hasImage: images.length > 0,
            sendVideo: videos[0]?.url || null,
            sendVideoCaption: videos[0]?.caption || null,
            hasVideo: videos.length > 0,
            sendAudio: audios[0]?.url || null,
            sendAudioCaption: audios[0]?.caption || null,
            sendAudioVoiceNote: audios[0]?.voiceNote === true,
            hasAudio: audios.length > 0,
            openingMediaCount: mediaParts.length,
            openingMediaParts: mediaParts,
            ...Object.fromEntries(mediaParts.flatMap((part, index) => {
                const slot = index + 1
                return [
                    [`openingMedia${slot}Id`, part.partId],
                    [`openingMedia${slot}Kind`, part.kind],
                    [`openingMedia${slot}Url`, part.url],
                    [`openingMedia${slot}Caption`, part.caption || ''],
                    [`openingMedia${slot}VoiceNote`, part.kind === 'audio' && part.voiceNote === true],
                ]
            })),
            openingSequenceParts: transportSequenceParts,
            openingAnswerId: answerPart?.partId || null,
            openingAnswerText: answerPart?.text || null,
            openingClosingId: closingText ? closingParts[0]?.partId || null : null,
            openingClosingText: closingText || null,
            openingExperiment: { variantId, variantRevision, action: result.action },
            stage: parsed.stage,
            handoff: manualPhotoHandoff,
            noReply: !shouldSend,
            followUpAt: openingFollowUpAt,
            notifyOwner: manualPhotoHandoff
                ? ownerPing(phone, manualPhotoHandoffReason, { name: body?.profileName || lead.name })
                : null,
        }
        const exchange = {
            phone,
            incomingText: heard || text || `[${messageType}]`,
            parsed,
            followUpAt: openingFollowUpAt,
            profileName: body?.profileName,
            source: resolveSource({ isNew: !!lead.isNew, text, existing: lead.source, fallback: body?.source }),
            variant: null,
            isNew: !!lead.isNew,
            openingRuntime: {
                expectedStateVersion,
                enrollment,
                state: result.state,
                captures: result.captures,
                approvalRequest: result.approvalRequest,
                completed: result.completed,
                action: result.action,
                variantId,
                variantRevision,
                replyToExposure,
                exposedAt: lead.openingExposedAt || null,
            },
        }
        try {
            const durable = await completeSuccessfulExchange({
                eventId,
                claimToken: claim.claimToken,
                claimGeneration: claim.claimGeneration,
                exchange,
                outcome: responsePayload,
                deadlineAtMs: routeDeadlineAtMs,
                // This route is the Make relay boundary. It must never call
                // Graph directly, or one inbound can be delivered twice.
                deliveryChannel: 'make',
            })
            if (durable.action === 'completed') {
                compactLeadBestEffort(phone)
                return NextResponse.json(responsePayload)
            }
            if (durable.action === 'cached') {
                return NextResponse.json(noDeliveryEnvelope({ ok: true, duplicate: true }))
            }
            console.warn(`[sales-agent] opening terminal opening-experiment-${String(durable.action || 'unknown')}`)
            return NextResponse.json({ error: 'opening-experiment-commit-stale' }, { status: 503 })
        } catch {
            console.warn('[sales-agent] opening terminal opening-experiment-commit-failed')
            return NextResponse.json({ error: 'opening-experiment-commit-failed' }, { status: 503 })
        }
    }

    // A photo, video, voice note, or document cannot be interpreted
    // reliably without its bytes. Keep the handoff in this WhatsApp chat;
    // do not spend a model call inventing what the attachment might show.
    if (messageType !== 'text' && isOwnMediaEcho(lead, messageType, Date.now())) {
        return complete({ ok: true, send: [], sendText: '', handoff: false, noReply: true, skipped: 'own-media-echo' })
    }
    // A voice note or an unknown kind: ask for words. A picture, video or file
    // still goes to a person, who may have to make a sample or read a receipt.
    if (messageType === 'audio' || (unreadable && messageType !== 'text')) {
        const line = messageType === 'audio' ? VOICE_LINE : UNOPENED_LINE
        const said = saidWithinTheHour(lead, line)
        await keepInbound({ messageType: unreadable ? 'unreadable' : messageType, providerType: body.providerType, ack: said ? '' : line })
        return complete({
            ok: true,
            send: said ? [] : [line],
            sendText: said ? '' : line,
            hasImage: false,
            hasVideo: false,
            stage: lead.stage || 'engaged',
            handoff: false,
            noReply: said,
        })
    }
    if (messageType !== 'text') {
        const handoffReason = messageType === 'image'
            ? 'הלקוח שלח תמונה — נדרשת בדיקה אנושית והכנת דוגמה אם הוצעה'
            : `הלקוח שלח ${messageType} — נדרשת בדיקה אנושית`
        // Silence after a document is the worst answer there is: on 22.9
        // a customer sent what was almost certainly the invitation and got
        // nothing back for hours. One warm line, then the human takes it.
        const ack = MEDIA_ACK[messageType] || MEDIA_ACK.document
        try {
            // This write is deliberately before event completion. Otherwise
            // a retry could be suppressed while the lead was never marked
            // for the human who needs to open the existing WhatsApp chat.
            // It also keeps what arrived and the line we answered with, so
            // the chat record is whole (2.12.2026).
            await recordMediaHandoff(phone, { messageType, providerType: body.providerType, ack, reason: handoffReason })
        } catch {
            console.error('[sales-agent] media handoff persistence failed')
            return NextResponse.json({ error: 'media-handoff-persist-failed' }, { status: 503 })
        }
        return complete({
            ok: true,
            send: [ack],
            sendText: ack,
            hasImage: false,
            hasVideo: false,
            stage: 'handoff',
            handoff: true,
            noReply: false,
            handoffReason,
            notifyOwner: ownerPing(phone, handoffReason, { name: body.profileName }),
        })
    }

    // How long he has been gone. The prompt uses this to decide between
    // continuing a thread and reopening one; without it the agent either
    // greets someone who wrote a minute ago or resumes mid-sentence with
    // someone who disappeared for two weeks.
    const lastMs = lead.lastInboundAt?.toMillis?.() || Number(lead.lastInboundAt) || 0
    const daysSinceLastMessage = lastMs ? Math.floor((Date.now() - lastMs) / 86400000) : null

    // What the scripted opening already said to this lead, so the agent
    // continues the thread instead of introducing the product a second
    // time or asking for a photo the opening already asked for.
    const openingNote = openingNoteFor(openingRuntime, lead)

    if (settings.mode === 'opening_only') {
        const opening = buildOpeningOnlyPlan({ lead, settings, library, eventId })
        if (!opening.eligible) {
            return complete({
                ok: true, shouldSend: false, sendText: '', hasImage: false, hasVideo: false,
                handoff: false, noReply: true, skipped: 'opening-only-existing', stage: lead.stage || 'engaged',
            })
        }

        const images = opening.mediaParts.filter(part => part.kind === 'image')
        const videos = opening.mediaParts.filter(part => part.kind === 'video')
        const parsed = {
            malformed: false,
            messages: [opening.text],
            stage: 'engaged',
            handoff: false,
            handoffReason: null,
            image: images[0]?.mediaKey || null,
            openingMediaKeys: opening.mediaParts.map(part => part.mediaKey),
            eventType: lead.eventType || null,
            eventDate: lead.eventDate || null,
            callbackPromised: null,
            followUpAt: null,
        }
        const responsePayload = {
            ok: true,
            shouldSend: true,
            send: [opening.text],
            sendText: opening.text,
            sendImage: images[0]?.url || null,
            sendImageCaption: images[0]?.caption || null,
            hasImage: images.length > 0,
            sendVideo: videos[0]?.url || null,
            sendVideoCaption: videos[0]?.caption || null,
            hasVideo: videos.length > 0,
            openingMediaCount: opening.mediaParts.length,
            openingMediaParts: opening.mediaParts,
            openingSequenceParts: opening.sequenceParts,
            postOpeningText: '',
            openingAnswerId: opening.sequenceParts[0]?.partId || null,
            openingAnswerText: opening.text,
            openingImage1Id: images[0]?.partId || null,
            openingImage1Url: images[0]?.url || null,
            openingImage1Caption: images[0]?.caption || null,
            openingImage2Id: images[1]?.partId || null,
            openingImage2Url: images[1]?.url || null,
            openingImage2Caption: images[1]?.caption || null,
            openingClosingId: null,
            openingClosingText: null,
            ...Object.fromEntries(opening.mediaParts.flatMap((part, index) => {
                const slot = index + 1
                return [
                    [`openingMedia${slot}Id`, part.partId],
                    [`openingMedia${slot}Kind`, part.kind],
                    [`openingMedia${slot}Url`, part.url],
                    [`openingMedia${slot}Caption`, part.caption],
                ]
            })),
            stage: 'engaged',
            handoff: false,
            followUpAt: null,
            notifyOwner: null,
        }
        const exchange = {
            phone,
            incomingText: heard || text,
            parsed,
            followUpAt: null,
            profileName: body?.profileName,
            source: resolveSource({ isNew: true, text, existing: lead.source, fallback: body?.source }),
            variant: null,
            isNew: true,
        }
        try {
            const durable = await completeSuccessfulExchange({
                eventId,
                claimToken: claim.claimToken,
                claimGeneration: claim.claimGeneration,
                exchange,
                outcome: responsePayload,
                deadlineAtMs: routeDeadlineAtMs,
            })
            if (durable.action === 'completed') {
                compactLeadBestEffort(phone)
                return NextResponse.json(responsePayload)
            }
            if (durable.action === 'cached') {
                return NextResponse.json(noDeliveryEnvelope({ ok: true, duplicate: true }))
            }
            return NextResponse.json({
                error: durable.action === 'deadline'
                    ? 'success-commit-deadline-exhausted'
                    : 'success-commit-stale',
            }, { status: 503 })
        } catch {
            console.error('[sales-agent] opening-only commit failed')
            return NextResponse.json({ error: 'success-commit-failed' }, { status: 503 })
        }
    }

    // Which opening this lead is testing. Assignment uses the configured
    // executable pool, while an existing lead keeps its historical arm.
    const variant = lead.variant || assignVariant(phone, settings.activeOpeningIds)
    // The route already returned above while the 48h handoff pause was
    // live; passing the expiry-aware value keeps the decision layer from
    // re-muting an expired handoff forever.
    const turnDecision = decideSalesTurn({
        lead,
        incomingText: text,
        isExistingCustomer: false,
        pausedForHuman: isPausedForHuman(lead),
        todayISO: today,
    })

    // They wrote back. If something was sent to them inside the last day,
    // that write-back is the only evidence we will ever get that it was
    // worth sending, so it is credited before anything else can fail.
    creditPendingMedia(lead).catch(() => {})

    let selectedProvider = settings.provider
    let selectedModel = settings.model
    let modelAssignment = null
    if (settings.modelExperiment?.enabled === true) {
        let enrollment
        try {
            enrollment = await resolveOrEnrollModelAssignment({
                eventId,
                leadId: phone,
                experiment: settings.modelExperiment,
                claimToken: claim.claimToken,
                generation: claim.claimGeneration,
                deadlineAtMs: providerDeadlineAtMs,
            })
        } catch {
            console.error('[sales-agent] model assignment failed')
            return NextResponse.json({ error: 'model-assignment-failed' }, { status: 503 })
        }
        if (!enrollment?.assignment || !['assigned', 'existing'].includes(enrollment.action)) {
            return NextResponse.json({ error: 'model-assignment-stale' }, { status: 503 })
        }
        modelAssignment = enrollment.assignment
        selectedProvider = modelAssignment.provider
        selectedModel = modelAssignment.model
    }

    const providerKeyAvailable = selectedProvider === 'anthropic'
        ? !!String(process.env.ANTHROPIC_API_KEY || '').trim()
        : selectedProvider === 'openai'
            ? !!String(process.env.OPENAI_API_KEY || '').trim()
            : selectedProvider === 'gemini'
                ? !!String(process.env.GEMINI_API_KEY || '').trim()
                : !!String(process.env.ANTHROPIC_API_KEY || '').trim()
                    || !!String(process.env.OPENAI_API_KEY || '').trim()
                    || !!String(process.env.GEMINI_API_KEY || '').trim()
    let parsed = providerKeyAvailable
        ? null
        : buildDeterministicSalesReply({ decision: turnDecision, lead, incomingText: text })

    const system = parsed ? '' : buildSystemPrompt({ ...lead, daysSinceLastMessage, variant, openingNote }, today, {
        media: library,
        performanceNote: perf,
        businessInstructions: settings.businessInstructions,
        activeOpeningIds: settings.activeOpeningIds,
        turnDecision,
        incomingText: text,
    })
    const messages = parsed ? [] : toApiMessages(lead.turns, text)
    const spends = []
    const modelExecution = modelAssignment ? {
        provider: selectedProvider,
        model: selectedModel,
        primaryAttempted: false,
        fallback: !providerKeyAvailable,
        failureCode: providerKeyAvailable ? null : 'provider_unavailable',
        attempts: 0,
        costUsd: 0,
        latencyMs: null,
        actualProvider: null,
        actualModel: null,
    } : null
    const modelStartedAtMs = Date.now()

    if (!parsed) {
        // Provider enrichment is optional; the deterministic sales policy is
        // the durable engine. A missing key, open breaker, or provider error
        // must not turn a catalog question into a human handoff.
        let circuit = null
        if (Date.now() >= providerDeadlineAtMs) {
            parsed = buildDeterministicSalesReply({ decision: turnDecision, lead, incomingText: text })
        } else {
            try {
                circuit = await acquireProviderCircuit({
                    provider: selectedProvider,
                    model: selectedModel,
                    deadlineAtMs: providerDeadlineAtMs,
                })
            } catch {
                console.error('[sales-agent] provider breaker check failed')
                return NextResponse.json({ error: 'provider-breaker-unavailable' }, { status: 503 })
            }
            if (!circuit.allow) {
                if (modelExecution) {
                    modelExecution.fallback = true
                    modelExecution.failureCode = 'circuit_open'
                }
                parsed = buildDeterministicSalesReply({ decision: turnDecision, lead, incomingText: text })
            }
        }

        if (!parsed) {
            const meter = (usage, model, provider = 'anthropic') => {
                if (!usage) return
                const { usd, known } = costOfClaudeUsage(usage, model)
                if (!known) console.warn('[sales-agent] no price known for model', model)
                const meteredProvider = ['anthropic', 'openai', 'gemini'].includes(provider) ? provider : 'anthropic'
                if (modelExecution && known) modelExecution.costUsd += usd
                spends.push(recordSpend({ provider: meteredProvider, model, usd, usage, todayISO: today }))
            }

            let providerFailureCode = null
            let providerStarted = false
            try {
                if (modelExecution) modelExecution.attempts += 1
                const answer = await callClaude({
                    system, messages, deadlineAtMs: providerDeadlineAtMs,
                    provider: selectedProvider, model: selectedModel,
                })
                noteClaudeOutcome(answer)
                const { text: raw, usage, model, stopReason, provider } = answer
                providerStarted = true
                if (modelExecution) {
                    modelExecution.actualProvider = provider || selectedProvider
                    modelExecution.actualModel = model || selectedModel
                    modelExecution.fallback = modelExecution.actualProvider !== selectedProvider
                        || modelExecution.actualModel !== selectedModel
                }
                parsed = parseAgentJson(raw, { mediaKeys: Object.keys(library) })
                if (usage) console.log('[sales-agent] usage', usage.input_tokens, usage.output_tokens, stopReason)
                meter(usage, model, provider)

                if (parsed.malformed) {
                    console.warn('[sales-agent] unparseable output, retrying once', 'stop:', stopReason)
                    let retry
                    try {
                        if (modelExecution) modelExecution.attempts += 1
                        retry = await callClaude({
                            system: `${system}\n\nחשוב: התשובה הקודמת שלך לא הייתה JSON תקין. החזר עכשיו אך ורק אובייקט JSON יחיד, בלי טקסט לפניו או אחריו, ושמור על התשובה ללקוח קצרה.`,
                            messages,
                            temperature: 0.3,
                            deadlineAtMs: providerDeadlineAtMs,
                            provider: selectedProvider,
                            model: selectedModel,
                        })
                        noteClaudeOutcome(retry)
                        providerStarted = true
                    } catch (err) {
                        noteClaudeOutcome(err)
                        providerStarted = providerStarted || err?.providerStarted !== false
                        providerFailureCode = err?.providerStarted === false ? 'invalid_json' : normalizeProviderError(err)
                    }
                    if (retry) {
                        if (modelExecution) {
                            modelExecution.actualProvider = retry.provider || selectedProvider
                            modelExecution.actualModel = retry.model || selectedModel
                            modelExecution.fallback = modelExecution.actualProvider !== selectedProvider
                                || modelExecution.actualModel !== selectedModel
                        }
                        meter(retry.usage, retry.model, retry.provider)
                        const second = parseAgentJson(retry.text, { mediaKeys: Object.keys(library) })
                        if (!second.malformed) parsed = second
                    }
                }
                if (parsed.malformed && !providerFailureCode) providerFailureCode = 'invalid_json'
            } catch (err) {
                noteClaudeOutcome(err)
                providerStarted = providerStarted || err?.providerStarted !== false
                providerFailureCode = providerFailureCode || normalizeProviderError(err)
            }
            if (modelExecution) modelExecution.primaryAttempted = modelExecution.primaryAttempted || providerStarted

            if (!providerStarted) {
                try {
                    const released = await releaseProviderProbe({
                        provider: selectedProvider, model: selectedModel,
                        probeId: circuit.probeId || null, deadlineAtMs: routeDeadlineAtMs,
                    })
                    if (released.action === 'deadline') return NextResponse.json({ error: 'provider-probe-release-deadline-exhausted' }, { status: 503 })
                } catch {
                    return NextResponse.json({ error: 'provider-probe-release-failed' }, { status: 503 })
                }
                if (modelExecution) {
                    modelExecution.fallback = true
                    modelExecution.failureCode = providerFailureCode || 'provider_unavailable'
                }
                parsed = buildDeterministicSalesReply({ decision: turnDecision, lead, incomingText: text })
            } else if (providerFailureCode) {
                console.error('[sales-agent] model provider failure', providerFailureCode)
                try {
                    if (Date.now() >= routeDeadlineAtMs) return NextResponse.json({ error: 'provider-failure-deadline-exhausted' }, { status: 503 })
                    await recordProviderFailure({
                        provider: selectedProvider, model: selectedModel,
                        errorCode: providerFailureCode, probeId: circuit.probeId || null,
                        deadlineAtMs: routeDeadlineAtMs,
                    })
                } catch {
                    console.error('[sales-agent] provider breaker failure record failed')
                    return NextResponse.json({ error: 'provider-failure-record-failed' }, { status: 503 })
                }
                if (modelExecution) {
                    modelExecution.fallback = true
                    modelExecution.failureCode = providerFailureCode
                }
                parsed = buildDeterministicSalesReply({ decision: turnDecision, lead, incomingText: text })
            } else {
                try {
                    if (Date.now() >= routeDeadlineAtMs) return NextResponse.json({ error: 'provider-success-deadline-exhausted' }, { status: 503 })
                    await recordProviderSuccess({
                        provider: selectedProvider, model: selectedModel,
                        probeId: circuit.probeId || null, deadlineAtMs: routeDeadlineAtMs,
                    })
                } catch {
                    console.error('[sales-agent] provider breaker success record failed')
                    return NextResponse.json({ error: 'provider-success-record-failed' }, { status: 503 })
                }
            }
        }
    }
    if (modelExecution) {
        modelExecution.latencyMs = modelExecution.primaryAttempted
            ? Math.max(0, Date.now() - modelStartedAtMs)
            : null
    }

    // A handoff with no words leaves the customer staring at silence.
    if (parsed.handoff && parsed.messages.length === 0) parsed.messages = [FALLBACK_REPLY]

    // The model sometimes writes the picture INTO the text - on 21.9 two
    // customers received the literal line "[image: book_open_spread]" and
    // no picture. The marker is lifted out of the words and, when the
    // model left `image` empty, becomes the image it evidently meant.
    const lifted = liftInlineImageMarkers(parsed.messages)
    parsed.messages = lifted.messages
    if (!parsed.image && lifted.image) parsed.image = lifted.image

    // Never send the same photo twice. The model is told which ones went
    // out already, but the CRM is the thing that actually knows, and a
    // repeated image is the kind of small wrongness that makes a whole
    // conversation feel automated. `mediaRequested` covers the minute
    // between our send and the provider's delivery callback.
    const alreadyShown = new Set([...(lead.imagesSent || []), ...(lead.mediaSent || []), ...(lead.mediaRequested || [])])
    if (parsed.image && alreadyShown.has(parsed.image)) {
        parsed.image = null
    }
    // ── The price guard ──────────────────────────────────────────────
    //
    // Somebody asked what it costs and the answer came back without a
    // number. The prompt says not to do this in about four places; under
    // pressure the model still does, and it is the specific failure that
    // loses the lead, so it gets a deterministic repair rather than
    // another paragraph of instruction.
    //
    // Appended as a second message rather than replacing the first: the
    // model's sentence is usually fine, it was just missing the one
    // thing that was asked for.
    // The mitzvah track has its own price, which the policy writes.
    if (!isMitzvahLead(lead, text) && priceDodged(text, parsed.messages)) {
        console.warn('[sales-agent] price dodged, repairing')
        const forEvent = recordedEvent(lead.eventType, eventTypeOf(text), parsed.eventType)
        parsed.messages = [...parsed.messages, priceFallbackMessage(forEvent)].slice(0, 3)
    }

    // ── The media guard ──────────────────────────────────────────────
    //
    // 72 model calls, zero images — including a reply that literally
    // said "אשמח להראות לך" with image: null. The customer asked to
    // see, or the bot promised to show, and nothing was attached. Same
    // pathology as the price dodge: the model narrates the capability
    // instead of using it. Same remedy: a deterministic net.
    if (!parsed.image && !parsed.handoff && parsed.messages.length) {
        const pick = mediaGuard({
            incomingText: text,
            messages: parsed.messages,
            eventType: parsed.eventType || lead.eventType,
            seen: [...alreadyShown],
            library,
        })
        if (pick) {
            console.log('[sales-agent] media guard attached', pick)
            parsed.image = pick
        }
    }

    // The provider wrote a draft; this is the only object allowed to
    // leave the route. It enforces the one-message WhatsApp contract,
    // known-fact repetition, truthful links, clean losses, and the exact
    // next action selected before the model call.
    parsed = enforceSalesReply({ parsed, decision: turnDecision, lead, incomingText: text })
    if (newOffer) parsed.offer = newOffer
    if (adEvent && !parsed.eventType) parsed.eventType = adEvent
    if (otherAge) parsed.eventType = 'birthday'

    // The child's name alone opens a sign sample (13.12.2026). The words that promise it go out only
    // once the request is saved. A message that also asks something keeps the answer it got.
    let nameCover = null
    const childName = parsed.noReply === true ? null
        : nameForSample({ lead, incomingText: text, celebrantName: parsed.celebrantName })
    if (childName) {
        let queued = testing
        if (!testing) {
            try {
                const request = await requestNameSample({ phone, childName, profileName: body.profileName })
                queued = true
                if (!request.repeat) notifyOwnerOfPhoto(samplePing(phone, body.profileName, childName))
            } catch {
                console.error('[sales-agent] sample name not queued')
            }
        }
        if (queued && !parsed.handoff && !text.includes('?') && ['general', 'event_answer'].includes(turnDecision.intent)) {
            const askDate = !(parsed.eventDate || lead.eventDate)
                && !(lead.turns || []).some(turn => String(turn.text || '').includes('מתי האירוע'))
            const chosen = (lead.turns || []).some(turn => turn.role === 'user' && chosenWay(turn.text))
            parsed.messages = [nameReceived(childName, askDate, otherAge, chosen)]
            // What those words show goes out with them (28.12.2026): 22 samples were promised and 8 sent.
            nameCover = nameCoverParts({ name: childName, eventType: parsed.eventType || lead.eventType }, eventId)[0]
            parsed.image = nameCover.key
        }
    }

    // The evidence bundle is also customer-facing copy. A safe answer
    // above must not be followed by a fresh pitch after a no, a request to
    // wait, an unresolved question/handoff, or a checkout clarification.
    const allowOpeningEvidence = !parsed.handoff && !parsed.noReply && !parsed.customerDeferred
        && !['handoff', 'closed_won', 'closed_lost', 'ready_to_pay', 'commit_later'].includes(parsed.stage)
        && ['general', 'process', 'event_answer', 'price', 'demo'].includes(turnDecision.intent)
        && ['first_touch', 'answer_then_qualify', 'answer', 'present_offer', 'quote_price'].includes(turnDecision.nextBestAction)
    // The first reply that hands over the free book is one bubble: the picture of the book with the
    // words as its caption. It takes the place of any picture the opening or the guard would add.
    const card = parsed.handoff || parsed.noReply === true
        ? null
        : firstReplyCard({ parsed, lead, incomingText: heard || text })
    // On the mitzvah track the sign sample is offered with the first reply, under the same picture:
    // a second bubble would be lost beside a caption, and most leads never write again.
    let sampleKind = null
    if (card && isMitzvahLead(lead, text)) {
        const turn = { phone, mode: settings.mode, lead, incomingText: text, reply: parsed, decision: turnDecision, openingBundle: true }
        sampleKind = shouldOfferSample({ ...turn, settings: { enabled: true } })
        if (sampleKind) sampleKind = shouldOfferSample({ ...turn, settings: await readDesignSettings() })
        if (sampleKind) card.text = withSampleQuestion(card.text, sampleKind)
    }
    if (card) {
        parsed.messages = [card.text]
        parsed.image = card.key
    }
    // 23.12.2026, the owner: the bar/bat mitzvah opening goes out as words, and after them the
    // photos of real books. With none uploaded it stays one picture with the words under it.
    const openingPhotos = card && isMitzvahLead(lead, text) && card.text.startsWith(mz.HELLO)
        ? openingPhotoParts(custom, eventId)
        : []
    const openingPlan = allowOpeningEvidence && !card && !isMitzvahLead(lead, text)
        ? buildOpeningPlan({
            lead: { ...lead, eventType: parsed.eventType || lead.eventType, eventDate: parsed.eventDate || lead.eventDate },
            decision: turnDecision, settings, library, stats, eventId,
        })
        : { eligible: false, qualificationTarget: null, closingText: '', mediaParts: [] }
    const openingMediaParts = openingPhotos.length ? openingPhotos : openingPlan.eligible ? openingPlan.mediaParts : []
    if (openingMediaParts.length) {
        parsed.image = openingMediaParts[0].key
        parsed.openingMediaKeys = openingMediaParts.map(part => part.key)
    }

    // Resolved AFTER both guards and the deterministic opening sequence,
    // or the selected asset could never reach the existing Make branch.
    if (nameCover) parsed.image = nameCover.key
    const media = nameCover ? { ...nameCover } : openingPhotos.length
        ? openingPhotos[0]
        : card
            ? { url: card.url, caption: card.text, kind: 'image' }
            : parsed.image ? library[parsed.image] || null : null
    if (!media) parsed.image = null

    const followUpAt = resolveFollowUp({
        parsed,
        todayISO: today,
        followUpCount: lead.followUpCount || 0,
        addDays: addDaysISO,
    })

    // ── The picture actually leaves the building ────────────────────
    //
    // Make's scenario has no `hasImage` branch any more. Since the 24.8
    // opening-media refactor it routes media only through the slot
    // fields `openingMedia{1..3}Kind/Id/Url/Caption/VoiceNote`, and this
    // payload never filled them for a model reply. Result: every picture
    // the agent attached mid-conversation (31 requests on 18 leads in the
    // 14 days to 1.10, five of them to one customer who asked six times
    // "איפה זה??") was dropped at the router, while the text promised it.
    //
    // A reply-time image or video goes out through slot 1, with the same
    // outbound id completeSuccessfulExchange assigns to that part, so the
    // delivery callback lands on the right ledger row and `mediaSent`
    // finally records what the customer saw.
    const replyMediaSlots = openingMediaParts.length
        ? openingMediaParts
        : media
            ? [{
                partId: createOutboundId({ scope: 'inbound', subject: eventId, attempt: 0, part: media.kind === 'video' ? 'video' : 'image' }),
                kind: media.kind === 'video' ? 'video' : 'image',
                url: media.url,
                caption: media.caption || '',
                voiceNote: false,
            }]
            : []

    // The free sign sample: fixed words, once per lead, only on a turn where
    // they do not get in the way. The switch is read only when it could matter.
    const sampleTurn = { phone, mode: settings.mode, lead, incomingText: text, reply: parsed, decision: turnDecision, openingBundle: openingPlan.eligible || !!card }
    if (!sampleKind) {
        sampleKind = shouldOfferSample({ ...sampleTurn, settings: { enabled: true } })
        if (sampleKind) sampleKind = shouldOfferSample({ ...sampleTurn, settings: await readDesignSettings() })
        // On the mitzvah track the offer is always the name question, never the photo wording.
        if (sampleKind) {
            parsed.messages = lead.offer
                ? [withSampleQuestion(parsed.messages.join('\n'), sampleKind)]
                : [...parsed.messages, offerText(sampleKind)]
        }
    }

    // Empty with a card, or Make's text module would send the words a second time.
    const directAnswer = card && !openingPhotos.length ? '' : parsed.messages.join('\n\n')
    const openingSequenceParts = openingMediaParts.length && directAnswer
        ? [
            {
                partId: createHash('sha256').update(`opening:${eventId}:answer`).digest('hex').slice(0, 32),
                order: 1,
                kind: 'text',
                text: directAnswer,
                mediaKey: null,
                demoEvidence: false,
            },
            ...openingMediaParts,
            ...(openingPlan.closingText ? [{
                partId: createHash('sha256').update(`opening:${eventId}:closing`).digest('hex').slice(0, 32),
                order: openingMediaParts.length + 2,
                kind: 'text',
                text: openingPlan.closingText,
                mediaKey: null,
                demoEvidence: true,
            }] : []),
        ]
        : []
    const responsePayload = withSendGate({
        ok: true,
        // A deliberate silence has to say so: the commit rejects an empty
        // outcome that is neither noReply nor a handoff.
        ...(parsed.noReply === true ? { noReply: true } : {}),
        send: parsed.messages,
        // `sendText` is the same reply as ONE string, and it is what the
        // Make scenario should map to.
        //
        // Two bubbles read slightly more human, but sending them costs an
        // Iterator plus a Sleep plus a second sendMessage — roughly double
        // the Make operations per inbound message. On the Free plan (1,000
        // ops/month) that is the difference between ~28 and ~55 real
        // conversations. Nicer typography is not worth halving the number
        // of customers the bot can talk to.
        sendText: directAnswer,
        // The photo, if the agent asked for one. Make sends it as a second
        // message right after the text, gated on `hasImage`.
        //
        // Two bubbles rather than one photo-with-a-long-caption is
        // deliberate: it is how a person actually sends a picture in
        // WhatsApp — a line, then the photo — and it keeps the text
        // module unconditional, so a bad image URL can never swallow the
        // reply the customer was waiting for.
        //
        // The caption comes from the catalog, not the model. It is one
        // factual line about what is in the frame, and it cannot drift.
        sendImage: media && media.kind !== 'video' ? media.url : null,
        sendImageCaption: media && media.kind !== 'video' ? media.caption : null,
        hasImage: !!media && media.kind !== 'video',
        // Video is a different WhatsApp module with a different payload,
        // so it gets its own pair of fields rather than being smuggled
        // through sendImage. `hasVideo` is the gate for that branch in
        // Make; when no video module exists yet these stay false and
        // nothing changes.
        sendVideo: media && media.kind === 'video' ? media.url : null,
        sendVideoCaption: media && media.kind === 'video' ? media.caption : null,
        hasVideo: !!media && media.kind === 'video',
        openingMediaCount: replyMediaSlots.length,
        openingMediaParts,
        ...slotFields(replyMediaSlots),
        openingSequenceParts,
        postOpeningText: openingPlan.eligible ? openingPlan.closingText : '',
        openingAnswerId: openingSequenceParts[0]?.partId || null,
        openingAnswerText: openingSequenceParts[0]?.text || null,
        openingImage1Id: openingMediaParts[0]?.partId || null,
        openingImage1Url: openingMediaParts[0]?.url || null,
        openingImage1Caption: openingMediaParts[0]?.caption || null,
        openingImage2Id: openingMediaParts[1]?.partId || null,
        openingImage2Url: openingMediaParts[1]?.url || null,
        openingImage2Caption: openingMediaParts[1]?.caption || null,
        openingClosingId: openingSequenceParts.at(-1)?.kind === 'text' && openingSequenceParts.length > 1
            ? openingSequenceParts.at(-1).partId
            : null,
        openingClosingText: openingSequenceParts.at(-1)?.kind === 'text' && openingSequenceParts.length > 1
            ? openingSequenceParts.at(-1).text
            : null,
        stage: parsed.stage,
        handoff: parsed.handoff,
        followUpAt,
        notifyOwner: parsed.handoff
            ? ownerPing(phone, parsed.handoffReason, { name: parsed.customerName || lead.name, stage: parsed.stage, lastText: heard || text })
            : hotLeadPing(phone, parsed, lead, { name: parsed.customerName || lead.name || body?.profileName, lastText: heard || text }),
    })
    const exchange = {
        phone, incomingText: heard || text, parsed, followUpAt, profileName: body?.profileName,
        source: resolveSource({ isNew: !!lead.isNew, text, existing: lead.source, fallback: body?.source }),
        variant, isNew: !!lead.isNew,
    }
    try {
        const durable = await completeSuccessfulExchange({
            eventId,
            claimToken: claim.claimToken,
            claimGeneration: claim.claimGeneration,
            exchange,
            outcome: responsePayload,
            deadlineAtMs: routeDeadlineAtMs,
            ...(modelAssignment ? { modelAssignment, modelExecution } : {}),
        })
        if (durable.action === 'completed') {
            // Marked only once the reply that carries the offer is saved.
            if (sampleKind) {
                await markSampleOffered(phone, sampleKind).catch(() => console.error('[sales-agent] sample offer not marked'))
            }
            compactLeadBestEffort(phone)
            Promise.allSettled(spends).catch(() => {})
            return NextResponse.json(responsePayload)
        }
        if (durable.action === 'cached') return NextResponse.json(noDeliveryEnvelope({ ok: true, duplicate: true }))
        return NextResponse.json({ error: durable.action === 'deadline' ? 'success-commit-deadline-exhausted' : 'success-commit-stale' }, { status: 503 })
    } catch {
        console.error('[sales-agent] success commit failed')
        return NextResponse.json({ error: 'success-commit-failed' }, { status: 503 })
    }
}

const DRAFT_REFUSALS = {
    DRAFT_NOT_FOUND: 'לא נמצאה בקשה כזאת.',
    DRAFT_NOT_PENDING: 'הבקשה הזאת כבר טופלה או הוחלפה בחדשה.',
    WINDOW_CLOSED: 'עברו 24 שעות מההודעה של הלקוח. ענה לו ידנית.',
    NEWER_MESSAGE: 'הלקוח כתב שוב אחרי הטיוטה. חכה לטיוטה החדשה או ענה ידנית.',
    NOTHING_TO_SEND: 'אין טיוטה לשליחה בבקשה הזאת. ענה ידנית.',
    SEND_FAILED: 'ההודעה לא נשלחה. אפשר לנסות שוב.',
}

// "תזכורת": the follow-up wording lands on the owner's phone, sent the way a
// lead would get it.
async function nudgePreviewAnswer(phone) {
    try {
        const sent = await sendNudgePreview(phone)
        if (!sent.ok) return `התזכורת לדוגמה לא נשלחה. קוד: ${sent.code}`
        const { enabled } = await readNudgeSwitch()
        return `אלה כל נוסחי התזכורת: למי שקיבל את קישור הספר החינמי, למי שלא קיבל, ושניים לברית. השליחה האוטומטית ${enabled ? 'פעילה' : 'כבויה'}.`
    } catch {
        console.error('[sales-agent] nudge preview failed')
        return 'לא הצלחתי לבדוק את התזכורת כרגע.'
    }
}

// Lord's "שלח 3" / "בטל 3", answered in words.
async function runDraftCommand({ decision, number }) {
    try {
        const result = await decideDraft(number, decision)
        if (result.status !== 'sent') return `בקשה ${number} בוטלה. כלום לא נשלח ללקוח.`
        const left = result.tasks?.length ? `\nנשאר לך לטפל: ${result.tasks.join(' · ')}` : ''
        return `בקשה ${number} נשלחה ללקוח.${left}`
    } catch (error) {
        if (!DRAFT_REFUSALS[error?.code]) console.error('[sales-agent] draft command failed')
        return DRAFT_REFUSALS[error?.code] || 'הפעולה נכשלה. נסה שוב.'
    }
}

// A lead sent the picture for a sample. It is drawn on Lord's computer.
function samplePing(phone, name, childName = '') {
    return [
        childName ? '🎨 שם לדוגמה של כריכה ושלט' : '🎨 תמונה לדוגמת שלט',
        `טלפון: ${phone}`,
        name ? `שם: ${name}` : null,
        childName ? `לשלט: ${childName}` : null,
        'כדי לצייר: במחשב, כתוב ל-Claude "יש דוגמאות?"',
        `פתח שיחה: https://wa.me/${phone}`,
        'הבוט ממשיך.',
    ].filter(Boolean).join('\n')
}

// The message Lord gets on his own WhatsApp. It has to be readable on a
// lock screen: who, why, and what they just said.
function ownerPing(phone, reason, extra = {}) {
    const lines = [
        '🔔 ליד צריך אותך',
        `טלפון: ${phone}`,
        extra.name ? `שם: ${extra.name}` : null,
        reason ? `סיבה: ${reason}` : null,
        extra.lastText ? `הודעה אחרונה: "${hideManageLinks(extra.lastText).slice(0, 160)}"` : null,
        `פתח שיחה: https://wa.me/${phone}`,
        `הבוט מושתק לשיחה הזאת ל-48 שעות. ${BUSINESS.brand}`,
    ]
    return lines.filter(Boolean).join('\n')
}

// The slot fields Make's media routes read (`openingMedia1Kind = image`
// → image module, `video` → video module, `audio` → audio module), one
// set per part, up to three. Shared by the opening branch and the model
// reply so the two can never drift again.
function slotFields(parts) {
    return Object.fromEntries((parts || []).slice(0, 3).flatMap((part, index) => {
        const slot = index + 1
        return [
            [`openingMedia${slot}Id`, part.partId],
            [`openingMedia${slot}Kind`, part.kind],
            [`openingMedia${slot}Url`, part.url],
            [`openingMedia${slot}Caption`, part.caption || ''],
            [`openingMedia${slot}VoiceNote`, part.kind === 'audio' && part.voiceNote === true],
        ]
    }))
}

// Not a handoff: the bot keeps selling. This is the moment a person
// should also pick up the phone. On 21-28.9 two ready_to_pay leads and
// three that got the concession sat for a week with nobody told.
function hotLeadPing(phone, parsed, lead, extra = {}) {
    const becameReady = parsed?.stage === 'ready_to_pay' && lead?.stage !== 'ready_to_pay'
    const gotConcession = (parsed?.messages || []).some(m => /במתנה/.test(String(m || '')))
    if (!becameReady && !gotConcession) return null
    const lines = [
        !becameReady ? '🔥 ליד חם: קיבל את ההצעה עם התאריך'
            : (parsed?.messages || []).some(m => String(m || '').includes('app.weddingtales.co.il/login'))
                ? '🔥 ליד חם: שאלו על תשלום, קיבלו את הדרך לשלם מתוך הספר'
                : '🔥 ליד חם: קיבל קישור תשלום',
        `טלפון: ${phone}`,
        extra.name ? `שם: ${extra.name}` : null,
        lead?.eventType ? `אירוע: ${lead.eventType}${lead?.eventDate ? ` · ${lead.eventDate}` : ''}` : null,
        extra.lastText ? `כתב: "${String(extra.lastText).slice(0, 120)}"` : null,
        `פתח שיחה: https://wa.me/${phone}`,
        'הבוט ממשיך. טלפון ממך עכשיו סוגר את זה.',
    ]
    return lines.filter(Boolean).join('\n')
}

// The same digest the scheduled job sends, on demand. Worth having as a
// command as well as a schedule: a template takes days to get approved,
// and "דוח" works this afternoon.
const DIGEST_TIME_FIELDS = ['lastInboundAt', 'lastMessageAt', 'updatedAt', 'closedAt', 'humanSince', 'createdAt']

async function buildOwnerDigest() {
    const today = isoInIsrael()
    const now = Date.now()
    const raw = await listLeads({ limit: 500 })
    const items = sortLeads(
        raw.map(l => {
            const flat = { ...l }
            for (const f of DIGEST_TIME_FIELDS) {
                const v = l?.[f]
                flat[f] = v == null ? null : typeof v === 'number' ? v : typeof v?.toMillis === 'function' ? v.toMillis() : typeof v?.seconds === 'number' ? v.seconds * 1000 : null
            }
            const d = deriveLead(flat, { todayISO: today, nowMs: now })
            d.createdAtMs = flat.createdAt
            return d
        }),
    )
    const [{ alert }, requests, samples, bookPhones] = await Promise.all([
        readClaudeHealth(), draftAlerts(), sampleAlerts(), readBookPhones(adminDb).catch(() => null),
    ])
    const d = buildDigest(items, {
        bookPhones,
        todayISO: today,
        nowMs: now,
        experiments: summarizeExperiments(items),
        gaps: summarizeGaps(items),
        alerts: [...(alert ? [alert] : []), ...(requests || []), ...(samples || [])],
    })
    return d.hasNews ? d.text : 'הכל שקט. אין ממתינים, אין פולו-אפים להיום, ולא היו שיחות אתמול.'
}
