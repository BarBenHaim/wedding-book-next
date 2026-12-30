export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// POST /api/onboarding/create-event — self-serve event creation from
// the /start wizard. The WooCommerce webhook (/api/createWedding) stays
// the paid path; THIS is the free path: a signed-in user creates their
// own event, capped at MAX_FREE_EVENTS per account.
//
// Auth: Firebase ID token in Authorization: Bearer <token>. Firestore
// rules block anonymous client writes to /weddings — all writes happen
// here with the Admin SDK after verifying the token.
//
// Body: { eventType, brideName?, groomName?, celebrantName?, age?,
//         weddingDate?, themeColor?, ownerName?, design?, coverPhoto?, utm? }
//   - utm: { source, campaign, content } of the ad that brought the visitor.
//   - design: optional resolved style object the client computed from a
//     studio preset (same trust model as /api/digital-edition/set-design:
//     the client owns the preset registry + next/font classNames, the
//     server does auth + a sanity cap).
//   - coverPhoto: optional data-URL PNG the wizard baked (photo with a
//     transparent fade at the edges — see lib/coverPhotoBake.js). Too
//     big for Firestore, so it's uploaded to Storage here and only its
//     download URL lands on coverDesign.coverImage.

import { saveContact } from '@/lib/server/ownerContacts'
import { NextResponse } from 'next/server'
import crypto from 'crypto'
import nodemailer from 'nodemailer'
import { manageLinkOrNone } from '@/lib/server/manageLinkOrNone'
import { renderWelcomeEmail } from '@/lib/welcomeEmail'
import { utmFields } from '@/lib/startMeasure'
import { adminDb as db, adminAuth, adminStorage } from '@/lib/firebaseAdmin'
import { FieldValue } from 'firebase-admin/firestore'
import { generateSlug } from '@/lib/generateSlug'
import { isSuperAdmin } from '@/lib/superAdmin'
import { PAY_AT_END_PRICE, validateNewEvent, buildWeddingDoc, eventDisplayTitle, FREE_EVENT_LIMIT, MAX_EVENTS_PER_USER, isFreePlan, coverWithPhoto } from '@/lib/onboarding'
import { applyPresetClean } from '@/lib/bookDesignSchema'
import { payAtEndOn, printPriceOf } from '@/lib/payAtEnd'
import { BOOK_TOTAL_PRICE, PENDING_BOOKS, depositCheckoutUrl, depositOn, BOOK_DEPOSIT } from '@/lib/bookDeposit'
import { startCover } from '@/lib/namedCover'

const MAX_DESIGN_BYTES = 8000

// The e-mail for a book whose one link could not be made: the separate links.
const oldWelcome = ({ title, links, base }) => ({
    subject: `ספר הברכות של ${title} מוכן 🎉`,
    html: `
<div style="font-family:Arial,'Heebo',sans-serif;direction:rtl;text-align:right;max-width:600px;margin:0 auto;background:#fdf3dd;border-radius:16px;overflow:hidden;">
  <div style="background:linear-gradient(135deg,#52247f,#2c2473);padding:26px 24px;color:#fff;">
    <h1 style="margin:0;font-size:21px;">מזל טוב! 🎉</h1>
    <p style="margin:8px 0 0;opacity:.92;font-size:14px;">ספר הברכות של ${title} נפתח ב-Wedding Tales</p>
  </div>
  <div style="padding:24px;">
    <p style="font-size:14px;line-height:1.8;color:#1d1648;margin:0 0 16px;">
      שמרו את המייל הזה — אלה הקישורים החשובים שלכם:
    </p>
    <div style="background:#fff;border:1px solid rgba(82,36,127,0.2);border-radius:12px;padding:16px;margin-bottom:10px;">
      <p style="margin:2px 0;font-size:13px;color:#1d1648;"><b>🔗 קישור לאורחים (לשיתוף):</b><br/><a href="${links.guest}" style="color:#52247f;word-break:break-all;">${links.guest}</a></p>
    </div>
    <div style="background:#fff;border:1px solid rgba(82,36,127,0.2);border-radius:12px;padding:16px;margin-bottom:10px;">
      <p style="margin:2px 0;font-size:13px;color:#1d1648;"><b>📖 הספר הדיגיטלי:</b><br/><a href="${links.book}" style="color:#52247f;word-break:break-all;">${links.book}</a></p>
    </div>
    <div style="text-align:center;margin:18px 0 4px;">
      <a href="${links.portal}" style="background:linear-gradient(180deg,#2c2473,#171049);color:#fff;text-decoration:none;padding:13px 26px;border-radius:14px;font-weight:700;font-size:15px;display:inline-block;">
        לניהול האירוע →
      </a>
    </div>
    <p style="font-size:12.5px;color:#4f4668;text-align:center;margin:14px 0 0;">
      📲 טיפ: את הברכות הכי כיף לראות נכנסות בזמן אמת — <a href="${base}/app" style="color:#52247f;font-weight:700;">באפליקציה שלנו</a>.
      ויש שאלה? פשוט השיבו למייל הזה.
    </p>
  </div>
  <div style="background:#fdf3dd;padding:14px 24px;border-top:1px solid rgba(82,36,127,0.2);text-align:center;color:#6d6385;font-size:11px;">
    באהבה, צוות Wedding Tales — Your moments, forever
  </div>
</div>`,
})

function isPlainObject(v) {
    return v != null && typeof v === 'object' && !Array.isArray(v)
}

export async function POST(req) {
    try {
        // ── 1. Who is asking? ────────────────────────────────────────
        const authz = req.headers.get('authorization') || ''
        const idToken = authz.startsWith('Bearer ') ? authz.slice(7).trim() : ''
        if (!idToken) {
            return NextResponse.json({ error: 'auth', message: 'נדרשת התחברות' }, { status: 401 })
        }
        let decoded
        try {
            decoded = await adminAuth.verifyIdToken(idToken)
        } catch {
            return NextResponse.json({ error: 'auth', message: 'ההתחברות פגה — נסו שוב' }, { status: 401 })
        }
        const uid = decoded.uid
        const email = (decoded.email || '').toLowerCase()

        // ── 2. Validate payload ──────────────────────────────────────
        const body = await req.json().catch(() => ({}))
        const check = validateNewEvent(body)
        if (!check.ok) {
            return NextResponse.json({ error: 'validation', errors: check.errors }, { status: 400 })
        }

        let design = null
        if (body.design !== undefined && body.design !== null) {
            if (!isPlainObject(body.design)) {
                return NextResponse.json({ error: 'validation', message: 'עיצוב לא תקין' }, { status: 400 })
            }
            if (JSON.stringify(body.design).length > MAX_DESIGN_BYTES) {
                return NextResponse.json({ error: 'validation', message: 'עיצוב גדול מדי' }, { status: 413 })
            }
            design = body.design
        }

        // Optional baked cover photo (data-URL PNG/JPEG, alpha-faded edges).
        let coverPhotoBuffer = null
        let coverPhotoMime = 'image/png'
        if (body.coverPhoto !== undefined && body.coverPhoto !== null && body.coverPhoto !== '') {
            const m = typeof body.coverPhoto === 'string'
                ? body.coverPhoto.match(/^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/=]+)$/)
                : null
            if (!m) {
                return NextResponse.json({ error: 'validation', message: 'תמונת כריכה לא תקינה' }, { status: 400 })
            }
            coverPhotoBuffer = Buffer.from(m[2], 'base64')
            coverPhotoMime = m[1]
            if (coverPhotoBuffer.length > 2 * 1024 * 1024) {
                return NextResponse.json({ error: 'validation', message: 'תמונת הכריכה גדולה מדי' }, { status: 413 })
            }
        }

        // The pictures of a cover look (lib/coverBake.js): opaque JPEGs made in the browser.
        const looks = {}
        for (const [key, max] of [['coverArt', 2], ['coverFront', 1]]) {
            const value = body[key]
            if (value === undefined || value === null || value === '') continue
            const m = typeof value === 'string' ? value.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/) : null
            const buffer = m && Buffer.from(m[1], 'base64')
            if (!buffer) return NextResponse.json({ error: 'validation', message: 'תמונת כריכה לא תקינה' }, { status: 400 })
            if (buffer.length > max * 1024 * 1024) {
                return NextResponse.json({ error: 'validation', message: 'תמונת הכריכה גדולה מדי' }, { status: 413 })
            }
            looks[key] = buffer
        }

        // ── 3. Event cap (super admins exempt): a FREE account (every
        //       owned event is plan:'free') opens one event; any paid
        //       package on the account unlocks up to MAX_EVENTS_PER_USER.
        // With BOOK_DEPOSIT every new book is paid for before it exists (lib/bookDeposit).
        const awaitsDeposit = depositOn() && !isSuperAdmin(email)
        // The phone app cannot send its owner to the shop, so it is told where to open instead.
        if (awaitsDeposit && (req.headers.get('x-wt-client') || body.client) === 'app') {
            return NextResponse.json({ error: 'deposit', message: `פותחים ספר חדש באתר, ב־${BOOK_DEPOSIT} ₪: app.weddingtales.co.il/start` }, { status: 402 })
        }
        const mine = await db.collection('weddings').where('ownerId', '==', uid).get()
        if (!isSuperAdmin(email)) {
            // the one free book does not count against a paid one
            const freeAccount = !awaitsDeposit && mine.docs.every(d => isFreePlan(d.data()))
            const limit = freeAccount ? FREE_EVENT_LIMIT : MAX_EVENTS_PER_USER
            if (mine.size >= limit) {
                const message = freeAccount
                    ? 'בחשבון החינמי פותחים ספר אחד 🙂 חבילת הבסיס פותחת עד 3 אירועים — דברו איתנו בוואטסאפ'
                    : `אפשר עד ${MAX_EVENTS_PER_USER} אירועים בחשבון — דברו איתנו ונשמח להרחיב 💛`
                return NextResponse.json({ error: 'limit', message }, { status: 403 })
            }
        }

        // ── 4. Slug + no-login viewer token (same mechanism as the
        //        Woo path, so every downstream page just works) ───────
        let slug = generateSlug()
        const clash = await db.collection('weddings').where('slug', '==', slug).limit(1).get()
        if (!clash.empty) slug = generateSlug() // collision is astronomically rare; one retry is plenty

        const viewerToken = crypto.randomUUID()

        const ref = db.collection('weddings').doc()
        const doc = {
            // The app identifies itself with a header, or a body field
            // for a client that cannot set one. Anything else is web.
            ...buildWeddingDoc(
                check.value,
                { uid, email, name: body.ownerName },
                (req.headers.get('x-wt-client') || body.client) === 'app' ? 'app' : 'web',
            ),
            createdAt: FieldValue.serverTimestamp(),
            slug,
            digitalTokens: [viewerToken],
            digitalTokensIssuedAt: [
                { token: viewerToken, issuedAt: new Date().toISOString(), issuedBy: 'onboarding' },
            ],
        }
        // With TALI_PAY_AT_END a bar or bat mitzvah book keeps its price on it.
        if (payAtEndOn() && /_mitzvah$/.test(check.value.eventType)) doc.price_locked = PAY_AT_END_PRICE
        if (awaitsDeposit) doc.price_locked = BOOK_TOTAL_PRICE
        // Which ad this book came from, when the start page knew.
        Object.assign(doc, utmFields(body.utm))
        if (design) {
            // Canonicalize before persisting (see bookDesignSchema.js) —
            // whatever client sent this (web wizard, mobile app, older
            // build), the stored design carries every canonical key.
            const cleanDesign = applyPresetClean(design)
            doc.bookDesign = cleanDesign
            doc.coverDesign = cleanDesign // new event — no owner cover to preserve yet
            doc.bookDesignSource = 'onboarding'
            doc.bookDesignUpdatedAt = FieldValue.serverTimestamp()
            // Live preset link — render surfaces will follow the preset's
            // CURRENT studio values (snapshot above is the fallback).
            if (typeof body.presetId === 'string' && body.presetId.length > 0 && body.presetId.length < 120) {
                doc.bookDesignPresetId = body.presetId
            }
        }

        // ── 4a-pre. Studio default cover for this event type ─────────
        //    (studio_config/default_covers, managed by the super-admin
        //    in the design studio). Applied as coverDesign.coverTexture
        //    — the full-bleed cover background — so every new book is
        //    born dressed. A preset that explicitly set its own cover
        //    surface wins; the default only fills the gap.
        try {
            const dcSnap = await db.collection('studio_config').doc('default_covers').get()
            const dc = dcSnap.exists ? dcSnap.data()?.[check.value.eventType] : null
            if (dc?.url) {
                const cd = doc.coverDesign || {}
                if (!cd.coverTexture && !cd.backgroundUrl) {
                    doc.coverDesign = { ...cd, coverTexture: dc.url }
                }
            }
        } catch (dcErr) {
            console.warn('[onboarding] default cover lookup failed (non-fatal):', dcErr?.message || dcErr)
        }

        // ── 4a-name. The start page asks for a cover with the name on it
        //        (lib/namedCover.startCover says when).
        const startChoice = { coverStyle: body.coverStyle, tone: body.coverTone, value: check.value, ownDesign: !!design }
        const named = startCover(doc.coverDesign, startChoice)
        if (named) doc.coverDesign = named

        // ── 4a. Wizard cover photo → Storage → coverDesign.coverImage.
        //        The PNG carries its own alpha fade (baked client-side),
        //        so it blends into ANY cover background — screen, PDF and
        //        print all render the same pixels. Non-fatal on failure:
        //        the event is still born, just without the photo.
        if (coverPhotoBuffer) {
            try {
                const ext = coverPhotoMime === 'image/jpeg' ? 'jpg' : 'png'
                const path = `weddings/${ref.id}/cover-wizard.${ext}`
                const downloadToken = crypto.randomUUID()
                const bucket = adminStorage.bucket()
                await bucket.file(path).save(coverPhotoBuffer, {
                    contentType: coverPhotoMime,
                    metadata: { metadata: { firebaseStorageDownloadTokens: downloadToken } },
                })
                const coverUrl = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(path)}?alt=media&token=${downloadToken}`
                // Photo under the cover's title (lib/onboarding.COVER_PHOTO); the owner
                // can still fine-tune it later in the cover designer.
                doc.coverDesign = startCover(doc.coverDesign, { ...startChoice, photoUrl: coverUrl })
                    || coverWithPhoto(doc.coverDesign, { eventType: check.value.eventType, photoUrl: coverUrl, ownDesign: !!design })
            } catch (coverErr) {
                console.warn('[onboarding] cover photo upload failed (non-fatal):', coverErr?.message || coverErr)
            }
        }
        // ── 4a-look. The pictures of a cover look → Storage. If that fails the
        //        cover set above stays: the classic, or the look without a photo.
        if (looks.coverArt && !design) {
            try {
                const bucket = adminStorage.bucket()
                const save = async (name, buffer) => {
                    const path = `weddings/${ref.id}/${name}.jpg`
                    const downloadToken = crypto.randomUUID()
                    await bucket.file(path).save(buffer, {
                        contentType: 'image/jpeg',
                        metadata: { metadata: { firebaseStorageDownloadTokens: downloadToken } },
                    })
                    return `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(path)}?alt=media&token=${downloadToken}`
                }
                const art = await save('cover-look', looks.coverArt)
                const front = looks.coverFront ? await save('cover-front', looks.coverFront) : undefined
                doc.coverDesign = startCover(doc.coverDesign, { ...startChoice, art, front }) || doc.coverDesign
            } catch (lookErr) {
                console.warn('[onboarding] cover look upload failed (non-fatal):', lookErr?.message || lookErr)
            }
        }
        // the owner's e-mail is kept apart from the book, which anyone can read
        const { ownerEmail, ...book } = doc
        if (awaitsDeposit) {
            // No link, no e-mail: api/createWedding opens it when the shop reports the payment.
            await db.collection(PENDING_BOOKS).doc(ref.id).set({ book, ownerEmail: ownerEmail || '', requestedAt: FieldValue.serverTimestamp() })
            return NextResponse.json({ weddingId: ref.id, checkoutUrl: depositCheckoutUrl(ref.id) })
        }
        await saveContact(ref.id, { ownerEmail: ownerEmail || '' }, { db })
        await ref.set(book)

        // No blessing is written for the team: a book opens with the guests' blessings only. A greeting to the owner
        // belongs in the personal area and the welcome mail, never in the book (it was a page that counted as one).

        const base = (process.env.NEXT_PUBLIC_BASE_URL || 'https://app.weddingtales.co.il').replace(/\/$/, '')
        const links = {
            guest: `${base}/w/${slug}?go=photo`,
            book: `${base}/b/${viewerToken}`,
            portal: `${base}/wedding/${ref.id}/portal`,
        }
        // The one link of the book. The answer goes to the signed-in owner and the e-mail to their address.
        const manage = await manageLinkOrNone(ref.id, 'start')
        if (manage) links.manage = manage

        // ── 5. Welcome email — best-effort, never blocks creation ────
        try {
            if (process.env.MAIL_USER && process.env.MAIL_PASS && email) {
                const title = eventDisplayTitle(check.value)
                const transporter = nodemailer.createTransport({
                    service: 'gmail',
                    auth: { user: process.env.MAIL_USER, pass: process.env.MAIL_PASS },
                })
                await transporter.sendMail({
                    from: `"Wedding Tales" <${process.env.MAIL_USER}>`,
                    to: email,
                    ...(manage
                        ? renderWelcomeEmail({ free: true, bookTitle: title, manageUrl: manage, appUrl: `${base}/app` })
                        : oldWelcome({ title, links, base })),
                })
            }
        } catch (mailErr) {
            console.warn('[onboarding] welcome email failed (non-fatal):', mailErr?.message || mailErr)
        }

        // ── 6. Owner notice — the business owner hears about every new
        //       free book the moment it opens. Plain text, best-effort,
        //       never blocks creation.
        try {
            if (process.env.MAIL_USER && process.env.MAIL_PASS) {
                const title = eventDisplayTitle(check.value)
                const via = (req.headers.get('x-wt-client') || body.client) === 'app' ? 'אפליקציה' : 'אתר'
                const t = nodemailer.createTransport({
                    service: 'gmail',
                    auth: { user: process.env.MAIL_USER, pass: process.env.MAIL_PASS },
                })
                await t.sendMail({
                    from: `"Wedding Tales" <${process.env.MAIL_USER}>`,
                    to: process.env.MAIL_USER,
                    subject: `נפתח ספר חדש: ${title}`,
                    text: [
                        `נפתח ספר חדש בחינם: ${title}`,
                        `סוג האירוע: ${check.value.eventType}`,
                        `נפתח דרך: ${via}`,
                        `מייל בעל הספר: ${email || 'לא ידוע'}`,
                        `ניהול: ${base}/admin`,
                        `הספר: ${links.book}`,
                    ].join('\n'),
                })
            }
        } catch (ownerMailErr) {
            console.warn('[onboarding] owner notice email failed (non-fatal):', ownerMailErr?.message || ownerMailErr)
        }

        console.log('🎉 Self-serve event created →', ref.id, 'by', email || uid)
        return NextResponse.json({ weddingId: ref.id, slug, viewerToken, links, printPrice: printPriceOf(doc) })
    } catch (err) {
        console.error('❌ onboarding/create-event failed:', err)
        return NextResponse.json({ error: 'internal', message: 'משהו השתבש — נסו שוב עוד רגע' }, { status: 500 })
    }
}
