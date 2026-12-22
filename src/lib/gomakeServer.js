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
import { createGoMakeClient, createGoMakeHandlers } from '@/lib/gomake'
import { printSendHandlers } from '@/lib/printSendServer'

const COLLECTION = 'gomakeOrders'
const SETTINGS = 'gomakeSettings'
const LIST_LIMIT = 200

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
        // The events to choose from: newest first, a name to recognise them by.
        listEvents: async () => {
            const snap = await adminDb.collection('weddings').orderBy('createdAt', 'desc').limit(120).get()
            return snap.docs.map(doc => {
                const w = doc.data()
                return {
                    id: doc.id,
                    title: eventNameOf(w) || w.ownerName || doc.id,
                    eventType: w.eventType || null,
                    paid: Number(w.amountPaid) > 0,
                }
            })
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
