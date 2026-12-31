// What goes on a link's preview picture (lib/shareCard.js draws it). Pure, so it is testable and
// the page layouts can use it without loading the renderer.

import { frontOf } from './coverLooks'
import { buildShareCopy } from '@/lib/shareCopy'
import { fallbackCoverTexture } from '@/lib/defaultCovers'
import { resolveTextureUrl } from '@/lib/resolveAsset'

// Bump when the drawing changes, so chat apps fetch the picture again.
export const CARD_LOOK = 1

const HEBREW = /[֐-׿]/
const NIQQUD = /[֑-ׇֽֿׁׂׅׄ]/g
const LTR_RUN = /[A-Za-z0-9]+(?:[ .,:'&+\-/]+[A-Za-z0-9]+)*/g
const MIRROR = { '(': ')', ')': '(', '[': ']', ']': '[' }

/** Glyphs are laid left to right, so Hebrew is turned around here; numbers and Latin keep their order. */
export function visualOrder(text) {
    const t = String(text || '').replace(NIQQUD, '')
    if (!HEBREW.test(t)) return t
    const back = Array.from(t).reverse().map(c => MIRROR[c] || c).join('')
    return back.replace(LTR_RUN, run => Array.from(run).reverse().join(''))
}

/** The settings the cover is painted with (the same choice the thank-you screen makes). */
const coverSettings = data => data?.coverDesign || data?.book?.designSettings || {}

/**
 * The event's cover as the picture can draw it faithfully, or null. Better no book at all than one
 * that is not theirs: a cover with typed lines in the designer's fonts is left out.
 */
export function coverPlan(data) {
    const s = coverSettings(data)
    const named = ['classic', 'island', 'bold', 'gold'].includes(s.coverNameStyle)
    const front = frontOf(s)
    if (s.coverTitle || s.coverSubtitle) {
        if (!(named && s.coverTitle && s.coverTextPosition === 'name')) return null
    }

    const fallback = fallbackCoverTexture(s, data?.eventType)
    const own = s.coverTexture === 'none'
        ? null
        : resolveTextureUrl(s.coverTexture) || resolveTextureUrl(s.texture) || null
    const background = fallback || own
    const photo = s.coverImage || null
    if (!background && !photo) return null

    const frame = fallback || s.coverFrame === 'none' ? null : (s.coverFrame === null ? s.frame : s.coverFrame) || null

    return {
        color: s.backgroundColor || '#ffffff',
        background,
        photo: photo && {
            url: photo,
            x: s.coverImageX || 50,
            y: s.coverImageY || 50,
            scale: (s.coverImageScale || 100) / 100,
        },
        frame,
        front: front && { src: front.src, x: front.x, y: front.y, w: front.w, h: front.h },
        name: s.coverTitle
            ? {
                  text: s.coverTitle,
                  style: s.coverNameStyle,
                  look: s.coverLook || null,
                  color: s.coverTextColor || '#000000',
                  max: s.coverNameMax,
                  room: s.coverNameRoom,
                  y: s.coverTextY || 55,
                  zoom: (s.coverFontSizePercent || 3) / 3,
              }
            : null,
    }
}

const WORDS = {
    he: { book: 'ספר הברכות', write: 'כתבו ברכה לספר', read: 'לצפייה בספר' },
    en: { book: 'Greeting book', greet: 'Greetings for', write: 'Write your greeting', read: 'Open the book' },
    es: { book: 'Libro de saludos', greet: 'Saludos para', write: 'Escribe tu saludo', read: 'Abre el libro' },
    it: { book: 'Libro degli auguri', greet: 'Auguri per', write: 'Scrivi il tuo augurio', read: 'Apri il libro' },
}

/** `purpose` is 'write' for the guests' link, 'read' for a link to the finished book, 'manage' for the owner's. */
export function cardPlan(data = {}, purpose = 'write') {
    const copy = buildShareCopy(data)
    const words = WORDS[data?.locale] || WORDS.he
    // the owner's link is titled "ספר הברכות של <name>" for every kind of event
    const manage = purpose === 'manage'
    return {
        over: copy.names ? (manage ? 'ספר הברכות של' : words.greet || copy.prefix) : '',
        word: copy.names || words.book,
        pill: manage ? 'הספר שלכם' : purpose === 'read' ? words.read : words.write,
        // the owner never picked a cover: the name alone, not a default cover that is not theirs
        cover: manage && fallbackCoverTexture(coverSettings(data), data?.eventType) ? null : coverPlan(data),
    }
}

/** The picture's address. It changes when what is on the picture changes. */
export function cardPath(weddingId, data, purpose = 'write') {
    const { over, word, pill, cover } = cardPlan(data, purpose)
    const text = JSON.stringify([CARD_LOOK, over, word, pill, cover])
    let hash = 2166136261
    for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619)
    const query = purpose === 'read' || purpose === 'manage' ? `for=${purpose}&` : ''
    return `/api/og/${encodeURIComponent(weddingId)}?${query}v=${(hash >>> 0).toString(36)}`
}

/** Only pictures of ours or of our storage are fetched for a card: the address comes from the event's record. */
export function allowedImage(url) {
    if (typeof url !== 'string') return false
    if (/^https:\/\/(firebasestorage|storage)\.googleapis\.com\//.test(url)) return true
    return /^\/(?!\/|api\/)(?!.*\.\.)[^?#\\]+\.(png|jpe?g|webp)$/i.test(url)
}
