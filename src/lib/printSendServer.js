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
    signRead: async (file, { expires }) => (await file.getSignedUrl({ version: 'v4', action: 'read', expires }))[0],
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
    touchSend: (id, patch) => adminDb.collection(COLLECTION).doc(id).set(patch, { merge: true }),
    randomId: () => randomBytes(12).toString('hex'),
    now: () => Date.now(),
    mailFrom: `"Wedding Tales" <${process.env.MAIL_USER}>`,
    owner: PRIMARY_ADMIN_EMAIL,
    baseUrl: process.env.NEXT_PUBLIC_BASE_URL || 'https://app.weddingtales.co.il',
})
