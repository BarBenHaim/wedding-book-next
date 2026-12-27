// /api/cron/lifecycle — the daily job that moves a customer from "paid" to "printed".
//
//   GET (Vercel cron, Authorization: Bearer CRON_SECRET)
//   GET ?dry=1   → what would be sent, nothing sent, nothing marked
//
// For every event opened by a paid order since the engine started, it asks
// src/lib/lifecycle.js what is due today (a nudge to send the link, the sign before
// the event, the review after it, the balance reminders), sends that one e-mail and
// marks it on the event (`lifecycleSent`) so it never goes twice. A short line to the
// owner of the business goes out for the exceptions only (a quiet event that is days
// away, a balance long overdue), once each.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 120

import { readContacts, withContact } from '@/lib/server/ownerContacts'
import { NextResponse } from 'next/server'
import nodemailer from 'nodemailer'
import { adminDb as db } from '@/lib/firebaseAdmin'
import { Timestamp } from 'firebase-admin/firestore'
import { journeyOf } from '@/lib/journeyStage'
import { manageLinkOrNone } from '@/lib/server/manageLinkOrNone'
import { messageCopy, nextMessage, renderLifecycleEmail, bookTitleOf, digestLines, dailySummary, israelDate, daysBetween, LIFECYCLE_START_MS } from '@/lib/lifecycle'
import { enterSecret, signEnterToken, enterUrl } from '@/lib/enterLink'
import { eventSignUrl } from '@/lib/eventLinks'
import { balanceCheckoutUrl } from '@/lib/printPayment'
import { runCustomerFollowups } from '@/lib/customerFollowupsRunner'
import { purgeOldSamples } from '@/lib/salesAgent/designSamples'

const MAX_SENDS_PER_RUN = 40

// Fail closed: with no CRON_SECRET nothing runs.
function authorized(req) {
    const secret = process.env.CRON_SECRET
    if (!secret) return false
    return (req.headers.get('authorization') || '') === `Bearer ${secret}`
}

// Asked only for a mail that goes out now, because it may make the one link of the book. A mail that
// opens nothing of the owner's needs none.
async function linksFor(id, w, baseUrl, kind) {
    const copy = messageCopy(kind, {})
    const manage = !copy?.personalArea && [copy?.primary, copy?.secondary].some(key => key === 'sign' || key === 'portal') ? await manageLinkOrNone(id, 'reminder') : ''
    const guest = `${baseUrl}/w/${w.slug || ''}`
    const title = bookTitleOf(w)
    const text = `${title ? `ספר הברכות של ${title}` : 'ספר הברכות שלנו'}: נשמח שתכתבו ברכה ותוסיפו תמונה, לוקח שתי דקות מהטלפון 💛\n${guest}`
    const token = signEnterToken(w.ownerId, { secret: enterSecret() })
    return {
        share: `https://wa.me/?text=${encodeURIComponent(text)}`,
        manage,
        sign: manage ? `${manage}/sign` : eventSignUrl(baseUrl, id),
        portal: manage || (token ? enterUrl(baseUrl, token) : `${baseUrl}/wedding/${id}/portal`),
        balance: balanceCheckoutUrl(id),
    }
}

export async function GET(req) {
    if (!authorized(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const dry = new URL(req.url).searchParams.get('dry') === '1'
    const now = Date.now()
    const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://app.weddingtales.co.il'
    // PAUSED by default (22.11.2026, the owner asked to hold the reminders and the balance mails).
    // Nothing goes to a customer until LIFECYCLE_CUSTOMER_MAILS is set to 'on'. The owner's own daily
    // summary and exception lines still go. Nothing is marked as sent while paused, so what is still
    // due when it is switched on goes then.
    const customerMailsOn = process.env.LIFECYCLE_CUSTOMER_MAILS === 'on'
    const out = { ok: true, dry, customerMailsOn, checked: 0, due: [], sent: 0, failed: 0, digest: 0, summary: false }
    const dayAgo = now - 24 * 60 * 60 * 1000
    const newOrders = []
    const balancesPaid = []
    const printNow = []
    const queueLines = []

    try {
        // The WhatsApp follow-ups (switched on in the admin, off by default). First, so a
        // moment they take is already marked when the e-mail part below reads the events.
        // A failure there never stops the rest of the run.
        try {
            out.followups = await runCustomerFollowups({ today: israelDate(now), baseUrl, dry })
            if (out.followups.failed) queueLines.push(`${out.followups.failed} הודעות וואטסאפ ללקוחות נכשלו: לבדוק בטבלת הטיפול`)
            if (out.followups.stopped) queueLines.push(`שליחת הוואטסאפ ללקוחות נעצרה (קוד ${out.followups.stopped}): לבדוק תבניות ואמצעי תשלום ב-Meta`)
        } catch (err) {
            out.followups = { error: true }
            console.error('[cron/lifecycle] whatsapp follow-ups failed:', err?.message || err)
        }

        // Leads' sample photos are deleted after 30 days, as the offer promises.
        if (!dry) {
            try {
                out.samplesDeleted = await purgeOldSamples({})
            } catch (err) {
                queueLines.push('מחיקת תמונות ישנות של דוגמאות שלט נכשלה: לבדוק')
                console.error('[cron/lifecycle] sample cleanup failed:', err?.message || err)
            }
        }

        const snap = await db.collection('weddings').where('createdAt', '>=', Timestamp.fromMillis(LIFECYCLE_START_MS)).get()
        const transporter = dry ? null : nodemailer.createTransport({ service: 'gmail', auth: { user: process.env.MAIL_USER, pass: process.env.MAIL_PASS } })
        const contacts = await readContacts({ db })
        const quiet = []
        const overdue = []
        const today = israelDate(now)

        for (const doc of snap.docs) {
            const w = withContact(doc.data(), contacts.get(doc.id))
            if (w.createdVia !== 'order') continue
            out.checked++
            const createdMs = w.createdAt?.toMillis ? w.createdAt.toMillis() : 0
            if (createdMs >= dayAgo) newOrders.push({ title: bookTitleOf(w), eventType: w.eventType, amount: w.amountPaid })
            const paidMs = w.balancePaidAt?.toMillis ? w.balancePaidAt.toMillis() : 0
            if (paidMs >= dayAgo) balancesPaid.push({ title: bookTitleOf(w) })
            const entries = (await doc.ref.collection('entries').count().get()).data().count
            const sent = w.lifecycleSent || {}

            // The journey (src/lib/journeyStage.js): paid books wait for Bar every day until he marks
            // them ordered; the other reasons repeat until the customer moves.
            const j = journeyOf({ ...w, greetingsCount: entries }, now)
            if (j.stage === 'print_now') printNow.push({ title: bookTitleOf(w), days: j.days })
            for (const a of j.attention) {
                if (['link_unsent', 'no_date', 'balance_stuck'].includes(a.key)) queueLines.push(`${bookTitleOf(w) || doc.id}: ${a.label}`)
            }

            // Exceptions for the owner of the business (each once per event).
            if (/^\d{4}-\d{2}-\d{2}$/.test(String(w.weddingDate || ''))) {
                const toEvent = daysBetween(today, w.weddingDate)
                if (toEvent >= 0 && toEvent <= 7 && entries === 0 && !sent.digest_quiet) quiet.push({ id: doc.id, title: bookTitleOf(w), days: toEvent, email: w.ownerEmail, ref: doc.ref })
                if (w.paymentStage === 'deposit' && -toEvent > 30 && !sent.digest_balance) overdue.push({ id: doc.id, title: bookTitleOf(w), days: -toEvent, balanceDue: w.balanceDue, email: w.ownerEmail, ref: doc.ref })
            }

            const due = nextMessage({ w, entries, now, sent })
            if (!due) continue
            out.due.push({ id: doc.id, key: due.key, kind: due.kind })
            if (dry || !customerMailsOn || out.sent >= MAX_SENDS_PER_RUN) continue

            try {
                const mail = renderLifecycleEmail(
                    due.kind,
                    { title: bookTitleOf(w), entries, balanceDue: Number(w.balanceDue) || null },
                    await linksFor(doc.id, w, baseUrl, due.kind),
                )
                await transporter.sendMail({
                    from: `"Wedding Tales" <${process.env.MAIL_USER}>`,
                    to: w.ownerEmail,
                    subject: mail.subject,
                    html: mail.html,
                    text: mail.text,
                })
                await doc.ref.set({ lifecycleSent: { [due.key]: now } }, { merge: true })
                out.sent++
            } catch (err) {
                out.failed++
                console.error(`[cron/lifecycle] ${doc.id} ${due.key} failed:`, err?.message || err)
            }
        }

        const lines = digestLines({ quietEvents: quiet, overdueBalances: overdue })
        out.digest = lines.length

        // How many blessings were written in the last day, across every event (best effort).
        let greetings = 0
        try {
            const all = await db.collection('weddings').select().get()
            for (let i = 0; i < all.docs.length; i += 15) {
                const counts = await Promise.all(
                    all.docs.slice(i, i + 15).map(d => d.ref.collection('entries').where('timestamp', '>=', Timestamp.fromMillis(dayAgo)).count().get().then(r => r.data().count).catch(() => 0)),
                )
                greetings += counts.reduce((a, c) => a + c, 0)
            }
        } catch { /* the number is a nicety, never a reason to fail the run */ }

        // Paid orders that did not open an event in the last three days.
        let failedLocks = []
        try {
            const f = await db.collection('ordersLocks').where('status', '==', 'failed').get()
            failedLocks = f.docs
                .map(d => ({ orderId: d.id, error: d.data().error, at: Number(d.data().failedAtMs) || 0 }))
                .filter(x => x.at >= now - 3 * 24 * 60 * 60 * 1000)
        } catch { /* ignore */ }

        const summary = dailySummary({ newOrders, balancesPaid, greetings, failedLocks, exceptionLines: lines, printNow, queueLines })
        if (summary) {
            out.summary = true
            if (!dry) {
                await transporter.sendMail({ from: `"Wedding Tales" <${process.env.MAIL_USER}>`, to: process.env.MAIL_USER, subject: summary.subject, text: summary.text })
                for (const q of quiet) await q.ref.set({ lifecycleSent: { digest_quiet: now } }, { merge: true })
                for (const o of overdue) await o.ref.set({ lifecycleSent: { digest_balance: now } }, { merge: true })
            }
        }
        return NextResponse.json(out)
    } catch (err) {
        console.error('[cron/lifecycle] failed:', err)
        return NextResponse.json({ ok: false, error: err?.message || 'Internal error' }, { status: 500 })
    }
}

export async function POST(req) {
    return GET(req)
}
