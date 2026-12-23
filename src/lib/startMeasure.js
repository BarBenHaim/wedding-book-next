// Measuring the free start page (/start), so an ad that sends people there can be counted.
//   utm: utm_source / utm_campaign / utm_content of the landing URL are kept for the tab and
//        saved on the new event document as `utm: { source, campaign, content }`.
//   Meta pixel: PageView on /start and CompleteRegistration when a book is really created.
//        Live host only, never inside the mobile app, and nothing about the visitor is sent.
// Pure apart from the window handed in, and nothing here may throw into the sign-up.

import { cleanName } from './onboarding'

export const PIXEL_ID = '2060071331475956'

const UTM_KEYS = ['source', 'campaign', 'content']
const UTM_MAX = 120
const STORE = 'wt_utm'

function cleanUtm(raw) {
    const utm = {}
    for (const key of UTM_KEYS) {
        const value = cleanName(raw?.[key], UTM_MAX)
        if (value) utm[key] = value
    }
    return Object.keys(utm).length ? utm : null
}

function utmFromUrl(win) {
    const params = new URLSearchParams(win.location.search)
    return cleanUtm(Object.fromEntries(UTM_KEYS.map(key => [key, params.get(`utm_${key}`)])))
}

// What the API route adds to the event document. Empty when there is nothing: Firestore
// refuses an undefined field, and the book must open either way.
export function utmFields(raw) {
    const utm = cleanUtm(raw)
    return utm ? { utm } : {}
}

export function rememberUtm(win) {
    try {
        const utm = utmFromUrl(win)
        if (utm) win.sessionStorage.setItem(STORE, JSON.stringify(utm))
    } catch {}
}

export function recallUtm(win) {
    try {
        const kept = cleanUtm(JSON.parse(win.sessionStorage.getItem(STORE)))
        if (kept) return kept
    } catch {}
    try {
        return utmFromUrl(win) || undefined
    } catch {
        return undefined
    }
}

// The pixel reports the referrer. Ours can carry a key to someone's book.
const PRIVATE_PATH = /^\/(b|w|wedding|enter|arrange|manage)([/?]|$)/

function pixelAllowed(win) {
    if (!/(^|\.)weddingtales\.co\.il$/.test(win.location.hostname)) return false
    if (win.ReactNativeWebView) return false
    const { referrer } = win.document
    return !(referrer.startsWith(`${win.location.origin}/`) && PRIVATE_PATH.test(referrer.slice(win.location.origin.length)))
}

// Meta's standard loader, written out.
function loadPixel(win) {
    const fbq = function () {
        if (fbq.callMethod) fbq.callMethod.apply(fbq, arguments)
        else fbq.queue.push(arguments)
    }
    Object.assign(fbq, { push: fbq, loaded: true, version: '2.0', queue: [] })
    // Without this the pixel reports every later address in the app, private book links included.
    fbq.disablePushState = true
    win.fbq = fbq
    if (!win._fbq) win._fbq = fbq

    const script = win.document.createElement('script')
    script.async = true
    script.src = 'https://connect.facebook.net/en_US/fbevents.js'
    win.document.head.appendChild(script)

    // Automatic matching is switched on for this pixel at Meta: left alone, it sends a hash of
    // the e-mail typed on this page. These two lines, before init, stop it (checked 8.12.2026).
    fbq('set', 'autoConfig', false)
    fbq('set', 'autoConfig', false, PIXEL_ID)
    fbq('init', PIXEL_ID)
}

export function startPixel(win) {
    try {
        if (!pixelAllowed(win)) return
        if (!win.fbq) loadPixel(win)
        win.fbq('track', 'PageView')
    } catch {}
}

const reported = new Set()

export function trackBookOpened(win, weddingId) {
    try {
        if (reported.has(weddingId) || !pixelAllowed(win) || !win.fbq) return
        reported.add(weddingId)
        win.fbq('track', 'CompleteRegistration')
    } catch {}
}
