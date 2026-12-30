// /api/auth/enter-link — e-mail a one-tap "enter my book" link.
//
//   POST { email } → { ok: true }   (always the same answer)
//
// The login page's main button for anyone who has a book and no password in
// mind. Since 30.12 the e-mail carries the account's own books' manage links
// (/manage/<token>, like the welcome e-mail) with their name and their newest
// blessings (the owner, 30.12: a book starts with its blessings, never with a
// default cover); the sign-in link only when there is no book or no link. Like /api/auth/password-link it never says whether an address is
// registered and sends at most one e-mail per address per minute. The link
// (src/lib/enterLink.js) is good for an hour and opens only that account.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { createHash } from 'crypto'
import { NextResponse } from 'next/server'
import nodemailer from 'nodemailer'
import { adminAuth, adminDb } from '@/lib/firebaseAdmin'
import { normalizeOwnerEmail } from '@/lib/ownerTransfer'
import { inCooldown } from '@/lib/passwordLink'
import { isSuperAdmin } from '@/lib/superAdmin'
import { enterSecret, signEnterToken, enterUrl, enterLinkEmail, LOGIN_LINK_TTL_MS } from '@/lib/enterLink'
import { bookTitleOf } from '@/lib/lifecycle'
import { manageLinkOrNone } from '@/lib/server/manageLinkOrNone'

const MAX_BOOKS = 5

// The account's own books, each with its manage link, how many blessings it has and its newest two.
// The e-mail goes to the account's own address, the only place a manage link may go (lib/server/ownerLink).
// A book whose link cannot be made in time (or that is not in Hebrew) is left out; none means the sign-in link.
const TEAM = /צוות\s*wedding\s*tales/i
const snippet = t => {
    const s = String(t || '').replace(/\s+/g, ' ').trim()
    return s.length > 150 ? `${s.slice(0, 147).trimEnd()}…` : s
}

async function blessingsOf(ref) {
    const [count, newest] = await Promise.all([
        ref.collection('entries').count().get().then(a => a.data().count || 0).catch(() => null),
        ref.collection('entries').orderBy('timestamp', 'desc').limit(8).get().then(q => q.docs.map(d => d.data() || {})).catch(() => []),
    ])
    const real = newest.filter(e => e.kind !== 'blank' && typeof e.text === 'string' && e.text.trim() && !TEAM.test(String(e.name || '')))
    return { count, blessings: real.slice(0, 2).map(e => ({ text: snippet(e.text), name: String(e.name || '').trim().slice(0, 40) })) }
}

async function ownBooks(uid) {
    const snap = await adminDb.collection('weddings').where('ownerId', '==', uid).limit(MAX_BOOKS).get()
    const books = await Promise.all(snap.docs.map(async doc => {
        const manageUrl = await manageLinkOrNone(doc.id, 'login')
        if (!manageUrl) return null
        const { count, blessings } = await blessingsOf(doc.ref)
        return { title: bookTitleOf(doc.data() || {}), manageUrl, count, blessings }
    }))
    return books.filter(Boolean)
}

const OK = () => NextResponse.json({ ok: true })

function originOf(req) {
    return process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, '') || new URL(req.url).origin
}

const keyFor = email => createHash('sha256').update(`enter:${email}`).digest('hex').slice(0, 40)

export async function POST(req) {
    try {
        const body = await req.json().catch(() => ({}))
        const email = normalizeOwnerEmail(body?.email)
        if (!email) return NextResponse.json({ ok: false, error: 'כתובת המייל לא תקינה' }, { status: 400 })

        const throttleRef = adminDb.collection('auth_link_requests').doc(keyFor(email))
        const prev = await throttleRef.get()
        if (inCooldown(prev.exists ? prev.data()?.lastAtMs : null, Date.now())) return OK()
        await throttleRef.set({ lastAtMs: Date.now() })

        let user
        try {
            user = await adminAuth.getUserByEmail(email)
        } catch (err) {
            if (err?.code === 'auth/user-not-found') return OK()
            throw err
        }

        if (isSuperAdmin(email)) return OK() // same answer, no link: see /api/auth/enter
        const token = signEnterToken(user.uid, { secret: enterSecret(), ttlMs: LOGIN_LINK_TTL_MS })
        if (!token) throw new Error('ENTER_LINK_SECRET is not set')
        const origin = originOf(req)
        const books = await ownBooks(user.uid).catch(error => {
            console.warn('[enter-link] books not read', error?.code || 'UNKNOWN')
            return []
        })
        const { subject, html, text } = enterLinkEmail({ email, url: enterUrl(origin, token), books, assetBase: origin })

        const transporter = nodemailer.createTransport({
            service: 'gmail',
            auth: { user: process.env.MAIL_USER, pass: process.env.MAIL_PASS },
        })
        await transporter.sendMail({ from: `"Wedding Tales" <${process.env.MAIL_USER}>`, to: email, subject, html, text })
        return OK()
    } catch (err) {
        console.error('[enter-link] failed:', err?.message || err)
        return NextResponse.json({ ok: false, error: 'לא הצלחנו לשלוח עכשיו. נסו שוב עוד רגע.' }, { status: 500 })
    }
}
