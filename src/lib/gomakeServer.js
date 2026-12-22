// SERVER ONLY. The GoMake handlers wired to the real network and Firestore.
// The logic (and its tests) is in lib/gomake.js.
//
// The supplier's credentials are read here and nowhere else:
//   GOMAKE_CLIENT_ID, GOMAKE_CLIENT_SECRET   the API token pair (Settings -> API Tokens at GoMake)
//   GOMAKE_CLIENT_CODE                       our customer code at GoMake
// Orders are kept in `gomakeOrders`. No client rule opens that collection, so it is
// reachable through the Admin SDK only (this file and nothing in the browser).

import { randomBytes } from 'node:crypto'
import { adminDb } from '@/lib/firebaseAdmin'
import { eventNameOf } from '@/lib/customerFollowups'
import { createGoMakeClient, createGoMakeHandlers, summarizeOrderFiles } from '@/lib/gomake'
import { ownerWeddingView } from '@/lib/server/ownerViews'
import { printSendHandlers } from '@/lib/printSendServer'

const COLLECTION = 'gomakeOrders'
const SETTINGS = 'gomakeSettings'
const LIST_LIMIT = 200
const FILES_LIMIT = 500

// The day of the event as YYYY-MM-DD, from a Firestore timestamp or a string; null when there is none.
function dayOf(value) {
    try {
        const iso = typeof value?.toDate === 'function' ? value.toDate().toISOString() : (typeof value === 'string' ? value : '')
        return /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10) : null
    } catch {
        return null
    }
}

export function gomakeHandlers(env = process.env) {
    const clientId = env.GOMAKE_CLIENT_ID
    const clientSecret = env.GOMAKE_CLIENT_SECRET
    const client = clientId && clientSecret ? createGoMakeClient({ fetchImpl: fetch, clientId, clientSecret }) : null
    const orders = adminDb.collection(COLLECTION)
    return createGoMakeHandlers({
        client,
        clientCode: String(env.GOMAKE_CLIENT_CODE || ''),
        listRecords: async () => {
            const snap = await orders.orderBy('createdAt', 'desc').limit(LIST_LIMIT).get()
            return snap.docs.map(d => ({ ...d.data(), id: d.id }))
        },
        readRecord: async id => {
            if (!/^[a-f0-9]{24}$/.test(id)) return null
            const snap = await orders.doc(id).get()
            return snap.exists ? { ...snap.data(), id: snap.id } : null
        },
        saveRecord: (id, record) => orders.doc(id).set(record),
        patchRecord: (id, patch) => orders.doc(id).set(patch, { merge: true }),
        // The events of the grid: newest first, with what each card shows (its name, the day, how many
        // blessings it holds, and the cover drawn by the same pieces the owner's own screens use).
        listEvents: async () => {
            const snap = await adminDb.collection('weddings').orderBy('createdAt', 'desc').limit(120).get()
            return Promise.all(snap.docs.map(async doc => {
                const w = doc.data()
                let blessings = null
                try {
                    blessings = (await doc.ref.collection('entries').count().get()).data().count
                } catch {
                    blessings = null
                }
                return {
                    id: doc.id,
                    title: eventNameOf(w) || w.ownerName || doc.id,
                    eventType: w.eventType || null,
                    paid: Number(w.amountPaid) > 0,
                    date: dayOf(w.weddingDate),
                    blessings,
                    cover: { ...ownerWeddingView(w), weddingDate: undefined },
                }
            }))
        },
        // The prepared PDFs of every event in one read (one equality filter, built-in index).
        fileSummaries: async () => {
            const snap = await adminDb.collection('printSends').where('kind', '==', 'order-file').limit(FILES_LIMIT).get()
            return summarizeOrderFiles(snap.docs.map(d => ({ id: d.id, ...d.data() })), Date.now())
        },
        // Print cost per copy by hand (no client rule opens this collection either).
        readCosts: async () => {
            const snap = await adminDb.collection(SETTINGS).doc('printCosts').get()
            return snap.exists ? snap.data() : null
        },
        saveCosts: value => adminDb.collection(SETTINGS).doc('printCosts').set(value),
        // The cover and pages PDFs the print window kept for an event (two links of ours,
        // see lib/printSend.js). The links go into the order; the files panel never gets
        // them (the preview shows the payload, links included, before anything is sent).
        orderFiles: weddingId => printSendHandlers.latestOrderFiles({ weddingId }),
        randomId: () => randomBytes(12).toString('hex'),
        now: () => Date.now(),
    })
}
