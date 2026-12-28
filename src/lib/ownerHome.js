// src/lib/ownerHome.js — pure. The one link a book owner gets (/manage/[token]): what its home
// screen is told about the book, and the cover it may put on it.
//
// The link is the whole authorisation, so a cover arrives as five small values and the design is
// built here. The pictures must be in this event's own folder.

import { LOOKS, TONES, lookCover, looksFor, wearCover } from './coverLooks'
import { signGuestLink } from './eventLinks'
import { isOwnEventPhotoUrl } from './manageLinks'
import { isNumaBook } from './numa'
import { PRINT_MIN_BLESSINGS, printPriceOf } from './payAtEnd'
import { lookNames } from './ownerLook'
import { balanceCheckoutUrl, offersPrint, printCheckoutUrl } from './printPayment'

export const COVER_NAME_MAX = 40

// what it takes to write the names on a cover that has none of its own (BookCoverTemplate)
const NAME_FIELDS = [
    'eventType', 'locale', 'customTitle', 'brideNameHe', 'brideName', 'groomNameHe', 'groomName',
    'celebrantNameHe', 'celebrantName', 'celebrantName2He', 'celebrantName2', 'age',
]

/** The cover the book screen shows: its own, else the page design. */
const coverOf = w => w.coverDesign || w.bookDesign || {}

/** { ok, design } for { look, tone, name, art, front }, or { ok: false, error }. */
export function coverFromLink(weddingId, wedding, body) {
    const { look, tone, name, art, front } = body || {}
    if (!looksFor(true).includes(look) || !LOOKS[look]) return { ok: false, error: 'bad-look' }
    if (typeof tone !== 'string' || !Object.hasOwn(TONES, tone)) return { ok: false, error: 'bad-tone' }
    const title = typeof name === 'string' ? name.trim() : ''
    if (!title || title.length > COVER_NAME_MAX) return { ok: false, error: 'bad-name' }
    if (!isOwnEventPhotoUrl(weddingId, art) || (front && !isOwnEventPhotoUrl(weddingId, front))) {
        return { ok: false, error: 'photo-url-not-allowed' }
    }
    const fields = lookCover({ look, tone, name: title, art, front: front || null, withPhoto: true })
    return { ok: true, design: wearCover(coverOf(wedding || {}), fields) }
}

/** Everything the home screen shows. `blessings` = pages guests wrote, blank pages left out. */
export function homeView(weddingId, wedding, blessings) {
    const w = wedding || {}
    const names = lookNames(w)
    return {
        wedding: { id: weddingId, ...Object.fromEntries(NAME_FIELDS.filter(k => w[k] !== undefined).map(k => [k, w[k]])) },
        title: names,
        cover: coverOf(w),
        blessings,
        // what guests get: the page that only writes a blessing, never the owner's link
        guestPath: w.slug ? `/w/${w.slug}` : `/wedding/${weddingId}`,
        guestMessage: `הוזמנתם להשאיר לנו ברכה בספר ${names ? `של ${names}` : 'שלנו'} 💛`,
        // the event sign (/manage/[token]/sign)
        sign: {
            weddingDate: typeof w.weddingDate === 'string' ? w.weddingDate : '',
            guestLink: signGuestLink(weddingId, w),
            artUrl: typeof w.posterArt?.url === 'string' ? w.posterArt.url : '',
        },
        print: offersPrint(w, blessings) ? { price: printPriceOf(w), url: printCheckoutUrl(weddingId, w) } : null,
        balance: w.paymentStage === 'deposit' ? { due: Number(w.balanceDue) > 0 ? Number(w.balanceDue) : null, url: balanceCheckoutUrl(weddingId) } : null,
        // the cover window is written in Hebrew only
        canChangeCover: !w.locale || w.locale === 'he',
        canUndoCover: w.coverDesignPrevious !== undefined,
        // the Numa screens (lib/numa), for the books that wear them
        ...(isNumaBook(w) ? {
            screens: w.screens,
            // the design the pages are printed in, for the page by page view
            bookDesign: w.bookDesign || null,
            minPrint: Number(w.price_locked) > 0 ? PRINT_MIN_BLESSINGS : 1,
            paid: w.paymentStage === 'paid',
        } : {}),
    }
}

/** The sign screen's share of the home answer (components/EventSign). A book named only by its owner keeps that name. */
export function signProps({ wedding, title, sign }) {
    return {
        w: { ...wedding, customTitle: wedding.customTitle || title, weddingDate: sign.weddingDate },
        guestLink: sign.guestLink,
        artUrl: sign.artUrl,
        artFirst: true,
    }
}
