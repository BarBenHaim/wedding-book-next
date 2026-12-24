// SERVER ONLY. The print-send handlers wired to the real Storage, Gmail and
// Firestore: shared by /api/admin/print-send and /api/print-download/<id>.
// The logic itself (and its tests) is in lib/printSend.js.

import nodemailer from 'nodemailer'
import { randomBytes } from 'node:crypto'
import { adminDb, adminStorage } from '@/lib/firebaseAdmin'
import { PRIMARY_ADMIN_EMAIL } from '@/lib/superAdmin'
import { createPrintSendHandlers } from '@/lib/printSend'

const COLLECTION = 'printSends'

export const printSendHandlers = createPrintSendHandlers({
    fileForPath: path => adminStorage.bucket().file(path),
    signWrite: async (file, { contentType, expires }) => (await file.getSignedUrl({ version: 'v4', action: 'write', expires, contentType }))[0],
    // `filename`, when given, is the name the downloader is told to save the file under (the supplier's own naming)
    signRead: async (file, { expires, filename }) => (await file.getSignedUrl({ version: 'v4', action: 'read', expires, ...(filename ? { responseDisposition: `attachment; filename="${filename}"` } : {}) }))[0],
    sendMail: message => nodemailer.createTransport({
        service: 'gmail',
        auth: { user: process.env.MAIL_USER, pass: process.env.MAIL_PASS },
    }).sendMail(message),
    saveSend: (id, record) => adminDb.collection(COLLECTION).doc(id).set(record),
    readSend: async id => {
        const snap = await adminDb.collection(COLLECTION).doc(id).get()
        return snap.exists ? snap.data() : null
    },
    listSends: async weddingId => {
        const snap = await adminDb.collection(COLLECTION).where('weddingId', '==', weddingId).limit(40).get()
        return snap.docs.map(d => ({ id: d.id, ...d.data() }))
    },
    // The order PDFs of an event: two equality filters, so Firestore answers from its
    // built-in indexes (no new index). Newest is picked in code, so the limit is generous.
    listOrderFiles: async weddingId => {
        const snap = await adminDb.collection(COLLECTION).where('weddingId', '==', weddingId).where('kind', '==', 'order-file').limit(200).get()
        return snap.docs.map(d => ({ id: d.id, ...d.data() }))
    },
    touchSend: (id, patch) => adminDb.collection(COLLECTION).doc(id).set(patch, { merge: true }),
    // Our own print-order number, the one the supplier wants in the file names and in the mark inside the PDFs:
    // 10001, 10002, ... from a counter, taken in a transaction so two windows never get the same one.
    nextOrderNumber: () => adminDb.runTransaction(async tx => {
        const ref = adminDb.collection('gomakeSettings').doc('printOrderCounter')
        const snap = await tx.get(ref)
        const next = snap.exists && Number.isInteger(snap.data()?.next) ? snap.data().next : 10001
        tx.set(ref, { next: next + 1 }, { merge: true })
        return next
    }),
    randomId: () => randomBytes(12).toString('hex'),
    now: () => Date.now(),
    mailFrom: `"Wedding Tales" <${process.env.MAIL_USER}>`,
    owner: PRIMARY_ADMIN_EMAIL,
    baseUrl: process.env.NEXT_PUBLIC_BASE_URL || 'https://app.weddingtales.co.il',
})
