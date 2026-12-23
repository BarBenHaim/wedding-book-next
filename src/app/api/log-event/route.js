// src/app/api/log-event/route.js
//
// Lightweight tracking endpoint. Guest pages POST one of these events:
//
//   • 'scan'                    — landed on the wedding's guest page
//   • 'start_blessing'          — opened the photo/blessing form
//   • 'form_submit'             — pressed "send" on the blessing form
//   • 'photo_upload'            — picked / uploaded a photo
//   • 'blessing_sent_success'   — final write to Firestore succeeded
//   • 'blessing_sent_error'     — final write failed (network / validation)
//
// Each call writes one doc to weddings/{id}/scans/{auto}, capturing
// timestamp, user agent, IP, referrer, and a best-effort GeoIP lookup
// (country + city + region). Failures are swallowed — returning a 5xx
// to a fire-and-forget tracker would do nothing useful.
//
// We deliberately do NOT auth this endpoint: guests are anonymous, and
// requiring auth would either prevent logging or force us to expose a
// public token. Instead we whitelist event names + cap field sizes to
// prevent abuse from inflating Firestore costs.

import { NextResponse } from 'next/server'
import { adminDb } from '@/lib/firebaseAdmin'
import { FieldValue } from 'firebase-admin/firestore'
import { withoutKey } from '@/lib/privateAddress'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const ALLOWED_EVENTS = new Set([
    'scan',
    'start_blessing',
    'form_submit',
    'photo_upload',
    'blessing_sent_success',
    'blessing_sent_error',
    // Sent by the mobile app. A push token on the doc says the app was
    // installed once; these say somebody actually used it - and the
    // second says they looked at the book itself, which is the question
    // the admin table is really asking.
    'app_open',
    'app_book_open',
    // Sent by the owner's portal: the customer shared the guest link, or
    // pressed the pay-the-balance button. The admin's journey stage reads them.
    'link_shared',
    'balance_click',
])

// Events that also stamp a "last seen" field on the wedding doc, so the
// table can answer without reading the whole scans subcollection.
const STAMPS = { app_open: 'lastAppOpenAt', app_book_open: 'lastAppBookOpenAt' }

// Events sent by the owner's own app rather than by a guest. They are
// not funnel analytics — they answer "has this customer used the app",
// so neither the IP nor a city derived from it tells us anything we
// asked. Skipping both keeps "approximate location" off the app's Play
// Data Safety declaration, which is a category users read closely.
const OWNER_EVENTS = new Set(['app_open', 'app_book_open', 'link_shared', 'balance_click'])

// Milestones: only the FIRST one counts, so a later (or forged) call can never move
// a customer backwards or reset a clock. The endpoint is open, so these feed display
// and nudges to the business owner only, never money.
const FIRST_STAMPS = { link_shared: 'linkSharedAt', balance_click: 'balanceClickAt' }

// Best-effort GeoIP lookup. ipapi.co's free tier allows 1000 lookups/
// day per source IP without an API key — comfortable for a wedding's
// few hundred guests. The endpoint returns JSON like:
//   { country_name: "Israel", city: "Tel Aviv", region: "Tel Aviv", ... }
// On any failure (timeout / quota / private IP) we return an empty
// object so the rest of the event still saves cleanly.
//
// The lookup runs server-side so the guest's browser never makes the
// call (no extra network cost on the guest's connection). 1.2-second
// timeout via AbortController so a slow geo-API doesn't slow event
// persistence.
async function geoLookup(ip) {
    if (!ip) return {}
    // Skip private / local addresses — they always 404 / give nothing
    // useful and just burn the rate limit.
    if (
        ip.startsWith('10.') ||
        ip.startsWith('192.168.') ||
        ip.startsWith('172.') ||
        ip === '127.0.0.1' ||
        ip === '::1'
    ) {
        return {}
    }
    try {
        const ctrl = new AbortController()
        const t = setTimeout(() => ctrl.abort(), 1200)
        const res = await fetch(`https://ipapi.co/${encodeURIComponent(ip)}/json/`, {
            signal: ctrl.signal,
            headers: { 'User-Agent': 'wedding-tales/1.0 (analytics)' },
        })
        clearTimeout(t)
        if (!res.ok) return {}
        const j = await res.json()
        if (j.error) return {}
        return {
            country: (j.country_name || '').slice(0, 64),
            countryCode: (j.country_code || '').slice(0, 4),
            city: (j.city || '').slice(0, 64),
            region: (j.region || '').slice(0, 64),
            // Coordinates rounded to ~city precision — exact location
            // would be invasive and isn't useful for funnel analysis.
            lat: typeof j.latitude === 'number' ? Math.round(j.latitude * 100) / 100 : null,
            lng: typeof j.longitude === 'number' ? Math.round(j.longitude * 100) / 100 : null,
            timezone: (j.timezone || '').slice(0, 48),
        }
    } catch {
        return {}
    }
}

export async function POST(req) {
    try {
        const body = await req.json().catch(() => ({}))
        const weddingId = typeof body.weddingId === 'string' ? body.weddingId.trim() : ''
        const event = typeof body.event === 'string' ? body.event : ''
        // Optional payload — lets the client attach a small bit of
        // context per event (e.g. error message on blessing_sent_error,
        // file size on photo_upload). Capped to 200 chars.
        const meta = typeof body.meta === 'string' ? body.meta.slice(0, 200) : ''

        if (!weddingId || !ALLOWED_EVENTS.has(event)) {
            return NextResponse.json({ ok: false }, { status: 400 })
        }

        const userAgent = (req.headers.get('user-agent') || '').slice(0, 200)
        const ipHeader = req.headers.get('x-forwarded-for') || ''
        const ip = ipHeader.split(',')[0].trim().slice(0, 64)
        const referer = withoutKey(req.headers.get('referer')).slice(0, 200)

        const owner = OWNER_EVENTS.has(event)
        const geo = owner ? {} : await geoLookup(ip)

        if (STAMPS[event]) {
            // merge, and never let a failure here lose the scan row: an
            // analytics endpoint must not be able to damage a wedding
            // document, nor drop an event because a write raced.
            await adminDb
                .collection('weddings')
                .doc(weddingId)
                .set({ [STAMPS[event]]: FieldValue.serverTimestamp() }, { merge: true })
                .catch(() => {})
        }

        if (FIRST_STAMPS[event]) {
            const ref = adminDb.collection('weddings').doc(weddingId)
            await ref
                .get()
                .then(snap => {
                    // an id that is not an event must not be created by a stray call
                    if (snap.exists && !snap.data()?.[FIRST_STAMPS[event]]) {
                        return ref.set({ [FIRST_STAMPS[event]]: FieldValue.serverTimestamp() }, { merge: true })
                    }
                })
                .catch(() => {})
        }

        await adminDb
            .collection('weddings')
            .doc(weddingId)
            .collection('scans')
            .add({
                event,
                meta: meta || null,
                createdAt: FieldValue.serverTimestamp(),
                userAgent,
                ip: owner ? null : ip,
                referer,
                ...geo,
            })

        return NextResponse.json({ ok: true })
    } catch (err) {
        console.error('[log-event] failed:', err)
        return NextResponse.json({ ok: false }, { status: 500 })
    }
}
