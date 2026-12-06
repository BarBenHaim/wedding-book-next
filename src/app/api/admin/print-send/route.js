// POST /api/admin/print-send   (super admin only)
//
//   { action: 'prepare', weddingId, filename }   -> { uploadUrl, objectPath, contentType }
//   { action: 'send', objectPath, summary }      -> { ok, to, cc, bytes, linkDays }
//
// The print window's "send to the printer" button. The browser builds the ZIP,
// PUTs it to the signed address `prepare` gives (the same way the sales media
// is uploaded, so the bucket's CORS already allows it), then calls `send`,
// which mails the printer a download link. The logic is in lib/printSend.js.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 30

import { NextResponse } from 'next/server'
import nodemailer from 'nodemailer'
import { randomBytes } from 'node:crypto'
import { adminAuth, adminDb, adminStorage } from '@/lib/firebaseAdmin'
import { isSuperAdmin, PRIMARY_ADMIN_EMAIL } from '@/lib/superAdmin'
import { createPrintSendHandlers, PrintSendError } from '@/lib/printSend'

const handlers = createPrintSendHandlers({
    fileForPath: path => adminStorage.bucket().file(path),
    signWrite: async (file, { contentType, expires }) => (await file.getSignedUrl({ version: 'v4', action: 'write', expires, contentType }))[0],
    signRead: async (file, { expires }) => (await file.getSignedUrl({ version: 'v4', action: 'read', expires }))[0],
    sendMail: message => nodemailer.createTransport({
        service: 'gmail',
        auth: { user: process.env.MAIL_USER, pass: process.env.MAIL_PASS },
    }).sendMail(message),
    logSend: record => adminDb.collection('printSends').add(record),
    randomId: () => randomBytes(12).toString('hex'),
    now: () => Date.now(),
    mailFrom: `"Wedding Tales" <${process.env.MAIL_USER}>`,
    owner: PRIMARY_ADMIN_EMAIL,
})

const MESSAGES = {
    BAD_EVENT: 'מזהה האירוע לא תקין',
    BAD_FILENAME: 'שם הקובץ לא תקין',
    BAD_OBJECT: 'הקובץ שהועלה לא תקין',
    NOT_UPLOADED: 'הקובץ לא הגיע לאחסון. נסה שוב',
    EMPTY_FILE: 'הקובץ שהועלה ריק',
    TOO_BIG: 'החבילה גדולה מדי לשליחה',
    SIGNING_FAILED: 'לא הצלחתי ליצור קישור. נסה שוב',
}

export async function POST(req) {
    const header = req.headers.get('authorization') || ''
    if (!header.startsWith('Bearer ')) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    let decoded
    try {
        decoded = await adminAuth.verifyIdToken(header.slice(7).trim())
    } catch {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    if (!isSuperAdmin(decoded.email)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    let body
    try {
        body = await req.json()
    } catch {
        return NextResponse.json({ error: 'Bad request' }, { status: 400 })
    }

    try {
        if (body?.action === 'prepare') return NextResponse.json(await handlers.prepare(body))
        if (body?.action === 'send') return NextResponse.json(await handlers.send(body, { by: decoded.email }))
        return NextResponse.json({ error: 'Bad request' }, { status: 400 })
    } catch (err) {
        if (err instanceof PrintSendError) {
            return NextResponse.json({ error: MESSAGES[err.code] || err.code, code: err.code }, { status: err.status })
        }
        console.error('[print-send] failed', err)
        return NextResponse.json({ error: 'השליחה נכשלה' }, { status: 500 })
    }
}
