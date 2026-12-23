// GET   /api/sales-agent/lead-review  → writes the model's review on each lead that is due (the scheduler)
// PATCH /api/sales-agent/lead-review  → the owner's actions on one lead's review (the management screen)
//
// GET writes the model's review on each lead that is due. Called hourly by Vercel's scheduler (vercel.json).
// It only reads and writes reviews: nothing here is ever sent to a lead. With
// admin_settings/leadReview.mode `off` (the default) it does nothing at all, and every run, that one
// included, leaves a stamp in sales_runtime/lead_review.
//
// The answer is counts and codes only, never a phone number.
//
// PATCH body { phone, action: 'hold' | 'release' | 'cancel' | 'approve' | 'answer' | 'forget', text?, confirm?,
// plannedAtMs? (approve: the plan the screen showed), atMs? (forget: when that answer was stored) }.
// The actions and what they write are in leadReviewOwner.js. Nothing there sends a message.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const fetchCache = 'force-no-store'
export const maxDuration = 60

import { NextResponse } from 'next/server'
import { adminAuth, adminDb } from '@/lib/firebaseAdmin'
import { isSuperAdmin } from '@/lib/superAdmin'
import { normalizePhone } from '@/lib/salesAgent/agent'
import { applyOwnerAction } from '@/lib/salesAgent/leadReviewOwner'
import { runLeadReviews } from '@/lib/salesAgent/leadReviewRun'

// Three doors, same as the rest of the agent: the cron secret for Vercel's scheduler, the shared
// secret for Make, a super-admin token for a browser.
async function authorized(req) {
    const header = req.headers.get('authorization') || ''
    const cron = process.env.CRON_SECRET
    if (cron && header === `Bearer ${cron}`) return true
    const shared = process.env.SALES_AGENT_SECRET
    if (shared && (req.headers.get('x-wt-secret') || '') === shared) return true
    if (header.startsWith('Bearer ')) {
        try {
            const decoded = await adminAuth.verifyIdToken(header.slice(7).trim())
            if (isSuperAdmin(decoded.email)) return true
        } catch {
            /* fall through to 401 */
        }
    }
    return false
}

export async function GET(req) {
    if (!(await authorized(req))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    try {
        const result = await runLeadReviews({})
        return NextResponse.json({ ok: true, ...result })
    } catch {
        console.error('[sales-agent/lead-review] run failed')
        return NextResponse.json({ ok: false, error: 'run-failed' }, { status: 500 })
    }
}

// The owner's door, the same as /api/sales-agent/leads: the shared secret for machines, a verified
// super-admin ID token for a human at a browser. The scheduler's CRON_SECRET is deliberately not here:
// it may run the reviews, not approve or cancel a message.
async function ownerAuthorized(req) {
    const shared = process.env.SALES_AGENT_SECRET
    if (shared && (req.headers.get('x-wt-secret') || '') === shared) return true
    const header = req.headers.get('authorization') || ''
    if (header.startsWith('Bearer ')) {
        const bearer = header.slice(7).trim()
        if (shared && bearer === shared) return true
        try {
            const decoded = await adminAuth.verifyIdToken(bearer)
            if (isSuperAdmin(decoded.email)) return true
        } catch {
            /* fall through to 401 */
        }
    }
    return false
}

export async function PATCH(req) {
    if (!(await ownerAuthorized(req))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    let body
    try {
        body = await req.json()
    } catch {
        return NextResponse.json({ ok: false, error: 'bad-json' }, { status: 400 })
    }

    const phone = normalizePhone(body?.phone)
    if (!phone) return NextResponse.json({ ok: false, error: 'bad-phone' }, { status: 400 })

    try {
        const { status, body: answer } = await applyOwnerAction(
            { phone, action: body?.action, text: body?.text, confirm: body?.confirm, plannedAtMs: body?.plannedAtMs, atMs: body?.atMs },
            { db: adminDb, nowMs: Date.now() },
        )
        return NextResponse.json(answer, { status })
    } catch {
        // No detail: a database error can carry a document path, and the path is the phone number.
        console.error('[sales-agent/lead-review] owner action failed')
        return NextResponse.json({ ok: false, error: 'write-failed' }, { status: 500 })
    }
}
