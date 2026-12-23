// POST /api/admin/gomake   (super admin only)
//
//   { action: 'list' }                       -> { configured, orders, events }
//   { action: 'files', weddingId }           -> { files }   (the cover and pages PDFs the print window kept, no links)
//   { action: 'preview', ...order }          -> { purchaseNumber, payload, problems, previous, files }   (sends nothing)
//   { action: 'create', confirm, test?, ...order } -> { order }                                       (a real order at the supplier; test: true sends isForTesting, no files)
//   { action: 'refresh', id }                -> { order }                                         (asks the supplier for the status)
//   { action: 'resolve', id, orderId? }      -> { order }                                         (closes an order that never came back)
//   { action: 'saveCosts', costs }           -> { costs }                                         (our print cost per copy, typed by hand)
//   { action: 'setStage', weddingId, stage } -> { stage }                                         (where the book stands for the customer; sends nothing)
//
// The print supplier's order screen: /admin/print-orders. The logic is in
// lib/gomake.js; the credentials only ever live in the server environment.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 45

import { NextResponse } from 'next/server'
import { adminAuth } from '@/lib/firebaseAdmin'
import { isSuperAdmin } from '@/lib/superAdmin'
import { GOMAKE_MESSAGES, GoMakeError } from '@/lib/gomake'
import { gomakeHandlers } from '@/lib/gomakeServer'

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

    const handlers = gomakeHandlers()
    try {
        if (body?.action === 'list') return NextResponse.json(await handlers.list())
        if (body?.action === 'files') return NextResponse.json(await handlers.files(body))
        if (body?.action === 'preview') return NextResponse.json(await handlers.preview(body))
        if (body?.action === 'create') return NextResponse.json(await handlers.create(body, { by: decoded.email }))
        if (body?.action === 'refresh') return NextResponse.json(await handlers.refresh(body))
        if (body?.action === 'resolve') return NextResponse.json(await handlers.resolve(body))
        if (body?.action === 'setStage') return NextResponse.json(await handlers.setStage(body))
        if (body?.action === 'saveCosts') return NextResponse.json(await handlers.saveCosts(body, { by: decoded.email }))
        return NextResponse.json({ error: 'Bad request' }, { status: 400 })
    } catch (err) {
        if (err instanceof GoMakeError) {
            return NextResponse.json(
                { error: GOMAKE_MESSAGES[err.code] || err.code, code: err.code, ...(err.problems ? { problems: err.problems } : {}) },
                { status: err.status },
            )
        }
        // Only the kind of failure is logged: never the request, never a header.
        console.error('[gomake] failed', err?.name || 'Error')
        return NextResponse.json({ error: 'הפעולה נכשלה' }, { status: 500 })
    }
}
