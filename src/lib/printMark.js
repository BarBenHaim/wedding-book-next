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

// ── the barcode ───────────────────────────────────────────────────────
// The supplier's word, 28.12.2026: on the cover, where the order number is, also a Code 128 of the full
// number. It encodes exactly the mark's text, so what a scanner reads is what a person reads under it.

// The widths of bar, space, bar, space, bar, space of each symbol, by value (ISO/IEC 15417).
// 104 is "start B", 106 the stop (one bar more).
const CODE128 = (
    '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 ' +
    '123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 ' +
    '232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 ' +
    '313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 ' +
    '111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 ' +
    '111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 ' +
    '114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112'
).split(' ')
const START_B = 104
const STOP = 106

// Start, one symbol a character, the check symbol, stop. Printable ASCII only (set B); null otherwise.
export function code128Values(text) {
    if (typeof text !== 'string' || !/^[\x20-\x7e]+$/.test(text)) return null
    const data = [...text].map(c => c.charCodeAt(0) - 32)
    const check = data.reduce((sum, value, i) => sum + value * (i + 1), START_B) % 103
    return [START_B, ...data, check, STOP]
}

// The widths in modules, bar first, then space and bar in turn.
export function code128Widths(text) {
    const values = code128Values(text)
    return values ? values.flatMap(v => [...CODE128[v]].map(Number)) : null
}

// A bar is 3 whole pixels at 300 dpi (0.254 mm, the usual smallest; 4 reached over the address and
// the copyright line in the middle of a 20x20 back cover), 8 mm high, with the
// 10 clear modules a scanner needs at each side.
const BAR_MODULE_PX = 3
const BAR_QUIET = 10
const BAR_HEIGHT_CM = 0.8

/**
 * The barcode above the mark's text, its white strip ending where the text ends (box, from markBox).
 * @returns {null | {x, y, width, height, modulePx, bars: {x: number, width: number}[]}}
 *   x, y, width, height are the white strip; each bar is as high as the strip.
 */
export function barcodeBox(box, text) {
    const widths = box && code128Widths(text)
    if (!widths) return null
    const modulePx = BAR_MODULE_PX
    const modules = widths.reduce((sum, w) => sum + w, 0) + BAR_QUIET * 2
    const width = modules * modulePx
    const height = cmToPx(BAR_HEIGHT_CM)
    const x = Math.round(box.right) - width
    // clear of the text's own white strip (its top is a font and a padding above the baseline)
    const y = Math.round(box.bottom - box.fontPx * 1.7) - height
    let at = x + BAR_QUIET * modulePx
    const bars = []
    widths.forEach((w, i) => {
        if (i % 2 === 0) bars.push({ x: at, width: w * modulePx })
        at += w * modulePx
    })
    return { x, y, width, height, modulePx, bars }
}
