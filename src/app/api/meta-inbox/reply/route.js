// POST /api/meta-inbox/reply
//
// טלי for Meta: Instagram DMs, Messenger, and comments on posts and ads. Make is the pipe, as
// for WhatsApp (api/sales-agent/reply): Make's Instagram for Business and Facebook Messenger
// triggers post here, and Make's reply modules send what comes back.
//
//   POST { channel: 'instagram'|'messenger', kind: 'dm'|'comment', text, history?, username? }
//   ←    { send: boolean, action, reply?, publicReply?, privateReply?, why?, ownerNote }
//
// `send` is false unless META_INBOX_SEND is 'true': until the owner says yes, Make only passes
// ownerNote (the drafted answer) on to him and sends nothing to anyone.
//
// AUTH: header x-meta-inbox-secret must equal META_INBOX_SECRET. Off (404) unless
// META_INBOX_ENABLED is 'true'.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 30

import { NextResponse } from 'next/server'
import { timingSafeEqual } from 'crypto'
import { callClaude } from '@/lib/salesAgent/agent'
import { draftMetaReply } from '@/lib/metaInbox/draft'

const MAX_TEXT = 2000

function secretOk(given) {
    const want = process.env.META_INBOX_SECRET || ''
    if (!want || typeof given !== 'string' || given.length !== want.length) return false
    return timingSafeEqual(Buffer.from(given), Buffer.from(want))
}

export async function POST(request) {
    if (process.env.META_INBOX_ENABLED !== 'true') return new NextResponse(null, { status: 404 })
    if (!secretOk(request.headers.get('x-meta-inbox-secret'))) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })

    let body
    try {
        body = await request.json()
    } catch {
        return NextResponse.json({ error: 'bad_json' }, { status: 400 })
    }
    const text = typeof body?.text === 'string' ? body.text.slice(0, MAX_TEXT) : ''
    const draft = await draftMetaReply(
        { channel: body?.channel, kind: body?.kind, text, history: body?.history, username: body?.username },
        { callModel: ({ system, messages }) => callClaude({ system, messages, deadlineAtMs: Date.now() + 20_000 }) },
    )
    const send = process.env.META_INBOX_SEND === 'true' && (draft.action === 'reply' || draft.action === 'comment')
    return NextResponse.json({ send, ...draft })
}
