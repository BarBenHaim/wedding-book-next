// Pictures and words the owner approved in the chat with Claude, sent to one
// lead through the bot's own sender (30.11.2026). They join the conversation, so
// the bot knows what was said and carries it on. The package is written and
// approved with admin access only (scripts/send.mjs); this sends it once.
// No phone number, name or message text in logs.

import { FieldValue } from 'firebase-admin/firestore'
import { adminDb, adminStorage } from '@/lib/firebaseAdmin'
import { ACCOUNT_REFUSALS } from '@/lib/customerFollowups'
import { SAMPLES_COLLECTION, sampleId } from './designSamples'
import { sendWhatsAppImage, sendWhatsAppText } from './whatsapp'

export const OUTBOX_COLLECTION = 'sales_outbox'
const MAX_IMAGES = 5
const MAX_TEXT = 4096
const MAX_TURN = 2000
// Meta's free-form window, with a few minutes to spare for the sends.
const WINDOW_MS = 24 * 3_600_000 - 5 * 60_000
// An approval is for now, not for whenever somebody next knocks. The small
// negative allowance is for a PC clock that runs ahead.
const APPROVAL_MS = 3_600_000
const CLOCK_SKEW_MS = 5 * 60_000

const refused = code => Object.assign(new Error('outbox package not sent'), { code })
const millis = value => (value?.toMillis ? value.toMillis() : Number(value) || 0)
const signFile = async path => (await adminStorage.bucket().file(path).getSignedUrl({ action: 'read', expires: Date.now() + 15 * 60_000 }))[0]

// The pictures in order, then the words. `turn` is how each reads in the chat.
export function outboxParts(item) {
    const images = (Array.isArray(item?.images) ? item.images : [])
        .filter(image => image?.path)
        .slice(0, MAX_IMAGES)
        .map(image => {
            const label = String(image.label || 'דוגמה').slice(0, 80)
            return { kind: 'image', path: String(image.path), caption: label, turn: `[תמונה ששלחנו: ${label}]` }
        })
    const text = String(item?.text || '').trim().slice(0, MAX_TEXT)
    return text ? [...images, { kind: 'text', text, turn: text.slice(0, MAX_TURN) }] : images
}

export async function deliverOutbox(id, { db = adminDb, sendImage = sendWhatsAppImage, sendText = sendWhatsAppText, sign = signFile, nowMs = Date.now() } = {}) {
    const boxRef = db.collection(OUTBOX_COLLECTION).doc(String(id))

    // Claimed first, so two calls cannot send the same package.
    const claim = await db.runTransaction(async tx => {
        const snap = await tx.get(boxRef)
        if (!snap.exists) throw refused('NOT_FOUND')
        const row = snap.data()
        const age = nowMs - Number(row.approvedAtMs)
        if (row.status !== 'approved' || !(age >= -CLOCK_SKEW_MS && age < APPROVAL_MS)) throw refused('NOT_APPROVED')
        const parts = outboxParts(row)
        if (!parts.length) throw refused('EMPTY')
        const leadRef = db.collection('sales_leads').doc(String(row.phone))
        const leadSnap = await tx.get(leadRef)
        if (!leadSnap.exists) throw refused('LEAD_NOT_FOUND')
        const lead = leadSnap.data()
        if (lead.stage === 'closed_lost') throw refused('LEAD_CLOSED')
        if (nowMs - millis(lead.lastInboundAt) >= WINDOW_MS) throw refused('WINDOW_CLOSED')
        let sampleRef = null
        if (lead.designSample) {
            const ref = db.collection(SAMPLES_COLLECTION).doc(sampleId(row.phone))
            if ((await tx.get(ref)).exists) sampleRef = ref
        }
        const turns = parts.map((part, index) => ({ role: 'assistant', text: part.turn, at: nowMs + index }))
        tx.set(boxRef, { status: 'sending', updatedAt: nowMs }, { merge: true })
        // Written before the send: WhatsApp may echo our own picture back on
        // this chat, and without this it reads as a photo from the lead.
        tx.set(leadRef, {
            turns: FieldValue.arrayUnion(...turns),
            lastMessageAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
            ...(parts.some(part => part.kind === 'image') ? { lastOutboundMediaAt: nowMs, lastOutboundMediaKind: 'image' } : {}),
        }, { merge: true })
        return { phone: String(row.phone), parts, turns, leadRef, sampleRef, hasSample: Boolean(lead.designSample) }
    })

    const total = claim.parts.length
    let sent = 0
    for (const part of claim.parts) {
        try {
            if (part.kind === 'image') await sendImage(claim.phone, await sign(part.path), part.caption)
            else await sendText(claim.phone, part.text)
            sent += 1
        } catch (error) {
            const errorCode = error?.providerCode || error?.errorCode || 'PROVIDER_FAILED'
            console.warn('[outbox] send failed', errorCode)
            // An account refusal before anything left: the approval still stands.
            const status = sent === 0 && ACCOUNT_REFUSALS.has(errorCode) ? 'approved' : 'failed'
            // What never left must not stay in the conversation.
            await claim.leadRef.set({ turns: FieldValue.arrayRemove(...claim.turns.slice(sent)) }, { merge: true })
            await boxRef.set({ status, errorCode, sentParts: sent, updatedAt: nowMs }, { merge: true })
            return { status, sent, total, errorCode }
        }
    }

    try {
        await boxRef.set({ status: 'sent', sentAtMs: nowMs, sentParts: sent, errorCode: null, updatedAt: nowMs }, { merge: true })
        if (claim.sampleRef) await claim.sampleRef.set({ status: 'sent', sentAt: nowMs, updatedAt: nowMs }, { merge: true })
        if (claim.hasSample) await claim.leadRef.set({ designSample: { status: 'sent' } }, { merge: true })
    } catch {
        // Everything left. A failed note must not read as a failed send.
        console.warn('[outbox] sent, record failed')
    }
    return { status: 'sent', sent, total }
}
