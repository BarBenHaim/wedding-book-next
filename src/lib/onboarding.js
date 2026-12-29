// src/lib/onboarding.js — pure validation + doc-shaping for the
// self-serve onboarding flow (/start wizard → /api/onboarding/create-event).
// Pure on purpose: no Firebase, no Next — unit-testable under vitest.
//
// The wizard exposes only the mainstream event types; poker/travel and
// future types remain super-admin territory (/admin creates them).

import { autoBookDesign } from './autoDesign'
import { defaultCoverUrl } from './defaultCovers'
import { signatureDesign } from './guestSignature'
import { newEventVariant } from '@/lib/bookWrite'

export const PUBLIC_EVENT_TYPES = ['wedding', 'bar_mitzvah', 'bat_mitzvah', 'birthday']

export const EVENT_TYPE_META = {
    wedding: { label: 'חתונה', emoji: '💍', names: 'couple', blurb: 'ספר ברכות ותמונות מכל האורחים' },
    bar_mitzvah: { label: 'בר מצווה', emoji: '🕍', names: 'celebrant', blurb: 'זיכרון מרגש מיום אחד גדול' },
    bat_mitzvah: { label: 'בת מצווה', emoji: '✨', names: 'celebrant', blurb: 'כל האהבה — בספר אחד' },
    birthday: { label: 'יום הולדת', emoji: '🎂', names: 'celebrant', blurb: 'הפתעה שנשארת להרבה שנים' },
}

const THEME_IDS = ['gold', 'pink', 'blue']
const DEFAULT_THEME = { wedding: 'gold', birthday: 'pink', bar_mitzvah: 'blue', bat_mitzvah: 'blue' }

// Plan model: the free tier opens ONE event; the paid packages unlock
// up to MAX_EVENTS_PER_USER on the same account. A user counts as free
// while EVERY event they own carries plan:'free' — legacy paying
// customers have no plan field at all, so they resolve as paid.
export const FREE_EVENT_LIMIT = 1
export const MAX_EVENTS_PER_USER = 3
// The printed hard-cover book, delivered. The book itself opens free. Same figure the bot
// quotes (salesAgent/catalog); a test keeps the two together.
export const PRINT_PRICE = 690

// What a book opened free pays to print, as the app shows it and checks it (owner, 24.12.2026): 990 ₪, and the launch
// price of 792 ₪ until the end of 31.1.2027, Israel time. One place for /start, the finish screen, the personal area,
// the thank-you card and the check of a payment. The same dates and figures the sales assistant quotes (a test keeps them
// together). The shop plugin charges the same price for the pay link, so the two change together.
// PRINT_PRICE above stays what the old deposit road and the bot's free-print replies say.
export const PRINT_LIST_PRICE = 990
export const PRINT_LAUNCH_PRICE = 792
export const PRINT_LAUNCH_ENDS_MS = Date.parse('2027-02-01T00:00:00+02:00')
export const printPrice = (nowMs = Date.now()) => (nowMs < PRINT_LAUNCH_ENDS_MS ? PRINT_LAUNCH_PRICE : PRINT_LIST_PRICE)

// «Open free, pay at the end» has one flat price (the owner, 29.12.2026; 490 on 28.12): no launch price and no date.
// The shop plugin must charge it for a book that carries it, before the flag goes on.
export const PAY_AT_END_PRICE = 690

// "Talk to us" on the start page opens WhatsApp with this line. A book opened on the site
// carries no phone number, so the line is how the bot knows not to sell them a book again.
const PRINT_REQUEST = 'היי, פתחתי ספר ברכות באתר ואשמח להדפיס אותו'
export const isPrintRequest = text => String(text || '').trim().startsWith(PRINT_REQUEST)
// A book that exists is paid for from inside it (lib/printPayment): the personal area has a step with
// this title. A shop order would open a second, empty book.
export const PRINT_STEP = 'מאשרים ומדפיסים'
export const PRINT_IN_BOOK_REPLY = `בשמחה 😊 משלמים רק כשהספר מוכן, מתוך הספר עצמו: נכנסים עם המייל שאיתו פתחתם ולוחצים על "${PRINT_STEP}".\nhttps://app.weddingtales.co.il/login\n${PRINT_PRICE} ₪, כריכה קשה ומשלוח עד הבית כלולים.`
// A brit has no free book, so there a person still sends the payment link.
export const PRINT_REQUEST_REPLY = `מעולה! הספר המודפס, בכריכה קשה עד הבית, עולה ${PRINT_PRICE} ₪. נחזור אליך כאן עם קישור לתשלום 🙏`
export const printRequestLink = title =>
    `https://wa.me/972515350253?text=${encodeURIComponent(title ? `${PRINT_REQUEST} (הספר של ${title})` : PRINT_REQUEST)}`

export function isFreePlan(w) {
    return ((w && w.plan) || '') === 'free'
}

const NAME_MAX = 40

// A new account on the web gets a password nobody ever sees: the person stays signed in on
// this device and comes back with the e-mailed link (/api/auth/enter-link).
export function throwawayPassword() {
    return Array.from(globalThis.crypto.getRandomValues(new Uint8Array(24)), b => b.toString(16).padStart(2, '0')).join('')
}

// Strip control chars, collapse inner whitespace, trim, cap length.
export function cleanName(raw, max = NAME_MAX) {
    if (typeof raw !== 'string') return ''
    return raw
        .replace(/[\u0000-\u001F\u007F]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, max)
}

function isValidDateStr(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
    const d = new Date(s + 'T12:00:00')
    if (Number.isNaN(d.getTime())) return false
    const y = d.getFullYear()
    const now = new Date().getFullYear()
    return y >= 2000 && y <= now + 5
}

// validateNewEvent(input) → { ok, errors, value }
//   errors: { field: hebrewMessage } — field names match the wizard inputs.
//   value:  normalized payload, safe to hand to buildWeddingDoc().
export function validateNewEvent(input) {
    const src = input && typeof input === 'object' ? input : {}
    const errors = {}
    const value = {}

    const eventType = typeof src.eventType === 'string' ? src.eventType : ''
    if (!PUBLIC_EVENT_TYPES.includes(eventType)) {
        errors.eventType = 'בחרו סוג אירוע'
    } else {
        value.eventType = eventType
    }

    if (eventType === 'wedding') {
        const bride = cleanName(src.brideName)
        const groom = cleanName(src.groomName)
        if (!bride) errors.brideName = 'איך קוראים לה?'
        if (!groom) errors.groomName = 'איך קוראים לו?'
        value.brideName = bride
        value.groomName = groom
    } else if (eventType) {
        const celebrant = cleanName(src.celebrantName)
        if (!celebrant) errors.celebrantName = 'למי חוגגים? כתבו שם'
        value.celebrantName = celebrant
        if (eventType === 'birthday' && src.age !== undefined && src.age !== null && src.age !== '') {
            const age = Number(src.age)
            if (!Number.isInteger(age) || age < 1 || age > 120) errors.age = 'גיל בין 1 ל-120'
            else value.age = age
        }
    }

    if (src.weddingDate !== undefined && src.weddingDate !== null && src.weddingDate !== '') {
        if (!isValidDateStr(src.weddingDate)) errors.weddingDate = 'תאריך לא תקין'
        else value.weddingDate = src.weddingDate
    }

    const theme = typeof src.themeColor === 'string' && THEME_IDS.includes(src.themeColor)
        ? src.themeColor
        : DEFAULT_THEME[eventType] || 'gold'
    value.themeColor = theme

    return { ok: Object.keys(errors).length === 0, errors, value }
}

// Where a photo given on the start page sits on the cover: in the lower half, under the title
// the cover art carries. The start page draws its preview from the same numbers.
export const COVER_PHOTO = Object.freeze({ coverImageX: 50, coverImageY: 80, coverImageScale: 48 })

// The cover of a new book that came with a photo. A photo by itself counts as a dressed cover
// (lib/defaultCovers) and would drop the art, leaving a face on white, so where nothing else set
// a cover background the built-in art of the event type is named. A design the client sent is
// left as it is.
export function coverWithPhoto(cover, { eventType, photoUrl, ownDesign = false }) {
    const current = cover || {}
    const art = ownDesign || current.coverTexture ? {} : { coverTexture: defaultCoverUrl(eventType) }
    return { ...current, ...art, coverImage: photoUrl, ...COVER_PHOTO, coverTextPosition: 'tc' }
}

// Owner-facing display title — mirrors how the guest page composes it.
export function eventDisplayTitle(value) {
    if (!value) return 'הספר שלכם'
    if (value.eventType === 'wedding') {
        const a = value.brideName || ''
        const b = value.groomName || ''
        if (a && b) return a + ' & ' + b
        return a || b || 'הספר שלכם'
    }
    return value.celebrantName || 'הספר שלכם'
}

// Shape the wedding document for a validated payload. Timestamps and
// server-generated fields (slug, tokens) are the API route's job.
export function buildWeddingDoc(value, owner = {}, via = 'self_serve') {
    const doc = {
        ownerId: owner.uid || null,
        ownerEmail: owner.email || null,
        ownerName: cleanName(owner.name || '', 60) || null,
        // The web wizard and the mobile app create events through the
        // same route, so the route has to say which one it was. Before
        // this an App Store signup and a website signup were the same
        // row, with no way to tell them apart afterwards.
        createdVia: via === 'app' ? 'app' : 'self_serve',
        plan: 'free',
        locale: 'he',
        eventType: value.eventType,
        themeColor: value.themeColor,
        // The same finished look a paid order gets (api/createWedding): the start page does not
        // ask for a design. A client that does send one (the mobile app) replaces bookDesign.
        bookDesign: autoBookDesign(value.eventType),
        guestDesign: signatureDesign(value.eventType),
        ...newEventVariant(value.eventType),
        noPhotoCrop: true,
    }
    if (value.eventType === 'wedding') {
        doc.brideName = value.brideName
        doc.groomName = value.groomName
    } else {
        doc.celebrantName = value.celebrantName
        if (value.age !== undefined) doc.age = value.age
    }
    if (value.weddingDate) doc.weddingDate = value.weddingDate
    return doc
}
