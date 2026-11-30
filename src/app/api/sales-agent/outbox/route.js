// POST /api/sales-agent/outbox  { id }
//
// "Send the package you were already told to send." The request carries no words
// and no number. What goes, to whom, and the owner's approval all sit in
// `sales_outbox`, which only admin access can read or write (the rules deny every
// client). So a caller who knows an id can at most trigger a send that was
// approved in the last hour, once. That is why there is no key here: the PC that
// prepares packages holds the database credentials and no app secret.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const fetchCache = 'force-no-store'
export const maxDuration = 60

import { NextResponse } from 'next/server'
import { deliverOutbox } from '@/lib/salesAgent/outbox'

const ID = /^[a-z0-9]{12,64}$/
// Told apart from "not sendable" because the owner can act on them.
const NAMED = new Set(['WINDOW_CLOSED', 'LEAD_CLOSED'])
const QUIET = new Set(['NOT_FOUND', 'NOT_APPROVED', 'LEAD_NOT_FOUND', 'EMPTY'])
const answer = (status, body) => NextResponse.json(body, { status })

export async function POST(req) {
    const body = await req.json().catch(() => null)
    const id = typeof body?.id === 'string' ? body.id : ''
    if (!ID.test(id)) return answer(400, { ok: false, error: 'BAD_ID' })
    try {
        const result = await deliverOutbox(id)
        return answer(result.status === 'sent' ? 200 : 502, { ok: result.status === 'sent', ...result })
    } catch (error) {
        if (NAMED.has(error?.code)) return answer(409, { ok: false, error: error.code })
        if (QUIET.has(error?.code)) return answer(409, { ok: false, error: 'NOT_SENDABLE' })
        console.error('[sales-agent/outbox] failed')
        return answer(500, { ok: false, error: 'FAILED' })
    }
}
