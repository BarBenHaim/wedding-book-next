// POST /api/admin/print-send   (super admin only)
//
//   { action: 'prepare', weddingId, filename }   -> { uploadUrl, objectPath, contentType }
//   { action: 'send', objectPath, summary, mode } -> { ok, to, cc, bytes, linkDays, link, subject, text }
//   { action: 'list', weddingId }                -> { items: [packages still linked, each with its message], owner, to }
//   { action: 'reserveOrderNumber' }             -> { orderNumber }   (our own number, printed inside the PDFs and in their names)
//   { action: 'continueOrderNumber', weddingId, item, total } -> { orderNumber, item, total }   (book 2, 3... of a multi-book order: book 1's number)
//   { action: 'prepareOrderFiles', weddingId }   -> { setId, files: { cover, interior }: { uploadUrl, objectPath } }   (two PDFs for an order)
//   { action: 'finishOrderFiles', weddingId, setId, bookType, pages, unit, size, orderNumber, copies, item, total } -> { setId, cover, interior }   (both uploaded: keep them)
//
// The print window's "send to the printer" button. The browser builds the ZIP,
// PUTs it to the signed address `prepare` gives (the same way the sales media
// is uploaded, so the bucket's CORS already allows it), then calls `send`,
// which mails the printer a short download link (our own address, see
// /api/print-download). The logic is in lib/printSend.js.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 30

import { NextResponse } from 'next/server'
import { adminAuth } from '@/lib/firebaseAdmin'
import { isSuperAdmin } from '@/lib/superAdmin'
import { PrintSendError } from '@/lib/printSend'
import { printSendHandlers as handlers } from '@/lib/printSendServer'

const MESSAGES = {
    BAD_EVENT: 'מזהה האירוע לא תקין',
    BAD_FILENAME: 'שם הקובץ לא תקין',
    BAD_OBJECT: 'הקובץ שהועלה לא תקין',
    NOT_UPLOADED: 'הקובץ לא הגיע לאחסון. נסה שוב',
    EMPTY_FILE: 'הקובץ שהועלה ריק',
    TOO_BIG: 'החבילה גדולה מדי לשליחה',
    SIGNING_FAILED: 'לא הצלחתי ליצור קישור. נסה שוב',
    BAD_SET: 'מזהה חבילת הקבצים לא תקין',
    BAD_BOOK: 'סוג הספר, מספר העמודים, מספר ההזמנה או כמות העותקים לא תקינים',
    NOT_CONFIGURED: 'מונה מספרי ההזמנות לא מחובר',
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
        if (body?.action === 'list') return NextResponse.json(await handlers.list(body))
        if (body?.action === 'reserveOrderNumber') return NextResponse.json(await handlers.reserveOrderNumber())
        if (body?.action === 'continueOrderNumber') return NextResponse.json(await handlers.continueOrderNumber(body))
        if (body?.action === 'prepareOrderFiles') return NextResponse.json(await handlers.prepareOrderFiles(body))
        if (body?.action === 'finishOrderFiles') return NextResponse.json(await handlers.finishOrderFiles(body, { by: decoded.email }))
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
