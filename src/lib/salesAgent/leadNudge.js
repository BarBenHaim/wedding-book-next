// Sends the one approved follow-up to quiet new leads. Server only.
// Nothing happens while admin_settings/leadNudge is off. No phone numbers in logs.

import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from '@/lib/firebaseAdmin'
import { ACCOUNT_REFUSALS } from '@/lib/customerFollowups'
import { normalizePhone } from './agent'
import { MEDIA } from './catalog'
import { sendableNow } from './followupPolicy'
import { NUDGE_MAX_IDLE_MS, NUDGE_MAX_PER_RUN, msOf, nudgeBlock, nudgeMessage, nudgeTexts } from './leadNudgeCore'
import { listMedia } from './leads'
import { mergeMedia } from './mediaLibrary'
import { readSalesSettings } from './settingsStore'
import { sendWhatsAppText } from './whatsapp'

export function createNudgeStore(db) {
    const leadRef = phone => db.collection('sales_leads').doc(phone)
    return {
        async readSwitch() {
            const data = (await db.collection('admin_settings').doc('leadNudge').get()).data() || {}
            return { enabled: data.enabled === true, sinceMs: Number(data.sinceMs) || 0 }
        },
        async listRecent(fromMs) {
            const snap = await db.collection('sales_leads').where('lastInboundAt', '>=', new Date(fromMs)).get()
            return snap.docs.map(doc => ({ ...doc.data(), phone: doc.id }))
        },
        // Marked before the send, judged on what is stored at that moment: a
        // second run, or a run that dies half way, can never send it again.
        async claim(phone, mark, stillDue) {
            const ref = leadRef(phone)
            return db.runTransaction(async tx => {
                const snap = await tx.get(ref)
                if (!snap.exists || !stillDue({ ...snap.data(), phone })) return false
                tx.set(ref, { nudge: mark }, { merge: true })
                return true
            })
        },
        async release(phone) {
            await leadRef(phone).update({ nudge: FieldValue.delete() })
        },
        // The line joins the conversation, so the bot knows what the lead is answering.
        async recordSent(phone, { variant, text, atMs }) {
            await leadRef(phone).set({
                nudge: { status: 'sent', variant, atMs },
                turns: FieldValue.arrayUnion({ role: 'assistant', text, at: atMs }),
                lastMessageAt: FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp(),
            }, { merge: true })
        },
        async recordFailed(phone, { variant, atMs, errorCode }) {
            await leadRef(phone).set({ nudge: { status: 'failed', variant, atMs, errorCode } }, { merge: true })
        },
        async stamp(result) {
            await db.collection('sales_runtime').doc('lead_nudge').set(result)
        },
    }
}

const firebaseDeps = () => ({
    ...createNudgeStore(adminDb),
    ownerPhone: normalizePhone(process.env.SALES_AGENT_OWNER_PHONE || ''),
    // A bot that was switched off follows nobody up either.
    async agentEnabled() {
        const registeredMediaKeys = Object.keys(mergeMedia(MEDIA, await listMedia()))
        return (await readSalesSettings({ registeredMediaKeys })).enabled === true
    },
    send: sendWhatsAppText,
})

export const readNudgeSwitch = () => createNudgeStore(adminDb).readSwitch()

async function note(write) {
    try {
        await write()
    } catch {
        console.warn('[lead-nudge] record failed')
    }
}

// `dry` lists who would get what right now, whatever the switch and the hour,
// and writes nothing. Every other run is stamped, whatever came of it, so "it
// ran and sent nothing" can be told from "it never ran".
export async function runLeadNudges({ dry = false, nowMs = Date.now(), deps = firebaseDeps() } = {}) {
    if (dry) return previewDue({ nowMs, deps })
    const stamp = result => note(() => deps.stamp({ ...result, atMs: nowMs }))
    try {
        const result = await sendDue({ nowMs, deps })
        await stamp(result)
        return result
    } catch (error) {
        await stamp({ status: 'failed' })
        throw error
    }
}

// Who is due, whoever is closest to the end of the window first.
async function dueLeads({ nowMs, sinceMs, deps }) {
    const isDue = lead => !nudgeBlock(lead, { nowMs, sinceMs, ownerPhone: deps.ownerPhone })
    const due = (await deps.listRecent(nowMs - NUDGE_MAX_IDLE_MS))
        .filter(isDue)
        .sort((a, b) => msOf(a.lastInboundAt) - msOf(b.lastInboundAt))
    return { due, isDue }
}

async function previewDue({ nowMs, deps }) {
    const sinceMs = (await deps.readSwitch()).sinceMs || 1
    const { due } = await dueLeads({ nowMs, sinceMs, deps })
    const items = due.slice(0, NUDGE_MAX_PER_RUN).map(lead => ({ tail: lead.phone.slice(-4), ...nudgeMessage(lead) }))
    return { status: 'dry', due: due.length, sent: 0, failed: 0, items }
}

async function sendDue({ nowMs, deps }) {
    const result = { status: 'ran', due: 0, sent: 0, failed: 0 }
    const settings = await deps.readSwitch()
    if (!settings.enabled || !settings.sinceMs) return { ...result, status: 'off' }
    if (!sendableNow(nowMs).ok) return { ...result, status: 'quiet-hours' }
    if (!await deps.agentEnabled()) return { ...result, status: 'agent-off' }

    const { due, isDue } = await dueLeads({ nowMs, sinceMs: settings.sinceMs, deps })
    result.due = due.length
    for (const lead of due) {
        if (result.sent + result.failed >= NUDGE_MAX_PER_RUN) break
        const { variant, text } = nudgeMessage(lead)
        const mark = { status: 'sending', variant, atMs: nowMs }
        if (!await deps.claim(lead.phone, mark, isDue)) continue
        try {
            await deps.send(lead.phone, text)
        } catch (error) {
            const errorCode = error?.providerCode || error?.errorCode || 'PROVIDER_FAILED'
            console.warn('[lead-nudge] send refused', errorCode)
            if (ACCOUNT_REFUSALS.has(errorCode)) {
                // The account, not this lead: nothing left, so the chance is given back.
                await deps.release(lead.phone)
                result.stopped = errorCode
                break
            }
            result.failed++
            await note(() => deps.recordFailed(lead.phone, { ...mark, errorCode }))
            // A hanging provider: this one may have arrived, the next would hang too.
            if (errorCode === 'GRAPH_TIMEOUT') {
                result.stopped = errorCode
                break
            }
            continue
        }
        result.sent++
        await note(() => deps.recordSent(lead.phone, { variant, text, atMs: nowMs }))
    }
    return result
}

// Both wordings to the owner's own phone, through the same sender a lead gets,
// so approving the words also proves that they leave.
export async function sendNudgePreview(phone, { send = sendWhatsAppText } = {}) {
    try {
        for (const text of Object.values(nudgeTexts())) await send(phone, text)
        return { ok: true }
    } catch (error) {
        const code = error?.providerCode || error?.errorCode || 'PROVIDER_FAILED'
        console.warn('[lead-nudge] preview refused', code)
        return { ok: false, code }
    }
}
