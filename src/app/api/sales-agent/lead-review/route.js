// GET /api/sales-agent/lead-review
//
// Writes the model's review on each lead that is due. Called hourly by Vercel's scheduler (vercel.json).
// It only reads and writes reviews: nothing here is ever sent to a lead. With
// admin_settings/leadReview.mode `off` (the default) it does nothing at all, and every run, that one
// included, leaves a stamp in sales_runtime/lead_review.
//
// The answer is counts and codes only, never a phone number.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const fetchCache = 'force-no-store'
export const maxDuration = 60

import { NextResponse } from 'next/server'
import { adminAuth } from '@/lib/firebaseAdmin'
import { isSuperAdmin } from '@/lib/superAdmin'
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
