// The supplier's mark, printed inside the two PDFs of an order (their word, 24.12.2026):
//   two letters _ the order number on OUR site (not their SO number) _ item _ items in the order _ copies
//   Wd_12355_01_02_01
// On the cover it goes on the back cover at the lower right, away from the strip that folds over the
// board; in the pages file, on the last page. Pure: no React, no canvas; the print window draws it.

import { cmToPx } from '@/lib/printSpecs'

// "Wd" for Wedding Tales: the two letters the supplier asked for.
export const MARK_PREFIX = 'Wd'
export const MAX_COPIES = 99
export const MAX_ITEMS = 99

// Digits only, no leading zero, up to nine of them. Anything else (their own "SO-110741" included) is not
// our number and gives null.
export function orderNumberDigits(value) {
    const text = String(value ?? '').trim()
    return /^[1-9]\d{0,8}$/.test(text) ? text : null
}

const two = n => String(n).padStart(2, '0')
const wholeBetween = (value, min, max) => Number.isInteger(value) && value >= min && value <= max

// The mark's text, or null when something in it is not usable (a mark that is wrong is worse than none).
export function markText({ orderNumber, item = 1, total = 1, copies } = {}) {
    const number = orderNumberDigits(orderNumber)
    if (!number) return null
    if (!wholeBetween(item, 1, MAX_ITEMS) || !wholeBetween(total, 1, MAX_ITEMS) || item > total) return null
    if (!wholeBetween(copies, 1, MAX_COPIES)) return null
    return `${MARK_PREFIX}_${number}_${two(item)}_${two(total)}_${two(copies)}`
}

// The mark is small: about 3 mm tall, and kept 7 mm inside the edge of the face or the page it sits on.
const FONT_CM = 0.3
const INSET_CM = 0.7

/**
 * Where the mark's lower right corner goes, in pixels of the picture it is drawn on.
 * `right` and `bottom` are the corner of the text (draw it right-aligned, on its baseline).
 * - 'cover': the whole flat cover (both faces and the spine). The back cover is the right face of a Hebrew
 *   book and the left face of one that opens the other way. The mark stays inside that face, so it is also
 *   clear of the strip that folds over the board.
 * - 'interior': one page or one spread of the pages file (the last one).
 * @returns {null | {right: number, bottom: number, fontPx: number}}
 */
export function markBox({ part, width, height, geometry, rtl = true } = {}) {
    const fontPx = cmToPx(FONT_CM)
    const inset = cmToPx(INSET_CM)
    if (part === 'cover') {
        if (!geometry?.face) return null
        const faceLeft = rtl ? geometry.rightX : geometry.leftX
        return { right: faceLeft + geometry.face.width - inset, bottom: geometry.face.top + geometry.face.height - inset, fontPx }
    }
    if (part === 'interior') {
        if (!(width > 0) || !(height > 0)) return null
        return { right: width - cmToPx(1), bottom: height - cmToPx(1), fontPx }
    }
    return null
}
