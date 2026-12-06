// The new book supplier's print rules (two sheets from the owner, 3.12.2026):
// the spine thickness by page count, and the sizes to design in for each album.
//
// Every figure below is copied from those sheets, in cm unless it says mm. The
// only things worked out here are the pixel sizes (300 dpi) and where the faces
// sit on the cover. Pure: no React, no Firebase, so it runs in the tests too.
//
// How the cover sheet is read (one assumption, written down so it is easy to
// change): the "cover size" is the canvas to design on. The two faces keep the
// book's own size, the outer margin is what is left on each side (on a hard
// cover that is the 2 cm that folds over the board: background only), and the
// middle band is the space for the spine. The band is 2 cm on a hard or flat
// cover and 1 cm on a soft one, which is the thickest spine in the spine sheet
// for that type, so the real spine (by page count) always sits inside it.

export const PRINT_DPI = 300
export const cmToPx = cm => Math.round((cm / 2.54) * PRINT_DPI)

// The printer. The sheets above are theirs. `email` is who the quick-send button
// mails the files to: the server reads it from here, never from the request.
export const SUPPLIER = { id: 'top-print', name: 'טופ פרינט', email: 'shay@top-album.co.il' }

// Pages come in steps of 4, from 24.
export const PAGE_STEP = 4
export const PAGE_MIN = 24

// Spine thickness in mm. Each row is "up to this many pages" -> thickness,
// read straight from the spine sheet (24, 28 ... 160 pages).
const SPINE_BANDS = {
    hard: [[40, 8], [72, 10], [108, 12], [136, 14], [160, 16]],
    soft: [[40, 3], [60, 4], [72, 5], [92, 6], [108, 7], [136, 8], [148, 9], [160, 10]],
    flat: [[28, 10], [36, 12], [48, 14], [56, 16], [68, 18], [80, 20]],
}

// The three kinds of album. `band` is the middle strip of the cover for the
// spine; `fold` is the strip that folds over the board (a soft cover only has
// a little bleed).
export const BOOK_TYPES = [
    {
        id: 'hard',
        label: 'כרומו קשה',
        tagline: 'כריכה קשה',
        blurb: 'כריכה קשיחה, עמודי כרומו. הספר שמגיע אל המתנה',
        bandCm: 2,
        foldCm: 2,
        defaultUnit: 'pages',
        foldNote: 'בכריכה קשה 2 ס"מ מכל צד מתקפלים על הקרטון, לכן רק רקע שם',
    },
    {
        id: 'soft',
        label: 'כרומו רכה',
        tagline: 'כריכה רכה',
        blurb: 'כריכה גמישה וקלה, עמודי כרומו',
        bandCm: 1,
        foldCm: 0.6,
        defaultUnit: 'pages',
        foldNote: 'בכריכה רכה יש רק 0.6 ס"מ חיתוך מכל צד',
    },
    {
        id: 'flat',
        label: 'שטוח',
        tagline: 'נפתח שטוח',
        blurb: 'נפתח עד הסוף, והתמונה רציפה על פני הכפולה',
        bandCm: 2,
        foldCm: 2,
        defaultUnit: 'spreads',
        foldNote: 'בכריכה של אלבום שטוח 2 ס"מ מכל צד מתקפלים על הקרטון, לכן רק רקע שם',
    },
]

const row = (type, w, h, cover, page, spread, note = '') => ({ type, w, h, cover, page, spread, note })

// type, book size (w, h), cover canvas (w, h), one page with bleed, one spread.
// The soft 20x20 cover is written 21.2/42.2 in the sheet (height first); it is
// the same shape as every other row here, 42.2 wide. The flat 29x40 album turns
// its pages from the top: its cover is 85 wide, its spread is two pages stacked.
export const PRINT_SIZES = [
    row('hard', 15, 21, [36, 25], [15.5, 21.5], [31, 21.5]),
    row('hard', 21, 15, [48, 19], [21.5, 15.5], [43, 15.5]),
    row('hard', 20, 20, [46, 25], [20.5, 20.5], [41, 20.5]),
    row('hard', 21, 29, [48, 33], [21.5, 30.2], [43, 30.2]),
    row('hard', 29, 21, [65.5, 25], [30.4, 21.7], [60.8, 21.7]),
    row('hard', 29, 29, [64, 33], [29.5, 29.5], [59, 29.5]),
    row('soft', 15, 21, [32.2, 22.2], [15.5, 21.5], [31, 21.5]),
    row('soft', 21, 15, [44.2, 16.2], [21.5, 15.5], [43, 15.5]),
    row('soft', 20, 20, [42.2, 21.2], [20.5, 20.5], [41, 20.5]),
    row('soft', 21, 29, [44.2, 30.9], [21.5, 30.2], [43, 30.2]),
    row('soft', 29, 21, [61.6, 22.2], [30.4, 21.7], [60.8, 21.7]),
    row('soft', 29, 29, [62, 33], [29.5, 29.5], [59, 29.5]),
    row('flat', 20, 20, [46, 25], [20.5, 20.5], [41, 20.5]),
    row('flat', 21, 29, [48, 33], [21.5, 30.2], [43, 30.2]),
    row('flat', 29, 21, [65.5, 25], [30.4, 21.7], [60.8, 21.7]),
    row('flat', 29, 29, [64, 33], [29.5, 29.5], [59, 29.5]),
    row('flat', 29, 40, [85, 33], [29, 40.65], [29, 81.3], 'הדפים נהפכים מלמעלה'),
]

export const typeById = id => BOOK_TYPES.find(t => t.id === id) || null
export const sizeKey = (w, h) => `${w}x${h}`

// Today's book design is square, so only the square albums can be prepared;
// the others are in the table for when there is a design for them.
export const isSupportedSize = size => size.w === size.h && size.note === ''

export function sizesFor(typeId, { onlySupported = true } = {}) {
    return PRINT_SIZES
        .filter(s => s.type === typeId && (!onlySupported || isSupportedSize(s)))
        .map(s => ({ ...s, key: sizeKey(s.w, s.h) }))
}

export function findSize(typeId, key) {
    return sizesFor(typeId, { onlySupported: false }).find(s => s.key === key) || null
}

export function maxPagesFor(typeId) {
    const bands = SPINE_BANDS[typeId]
    return bands ? bands[bands.length - 1][0] : 0
}

// Spine thickness in mm for a page count, or null when this type does not
// make a book that long.
export function spineMm(typeId, pages) {
    const bands = SPINE_BANDS[typeId]
    if (!bands || !Number.isFinite(pages) || pages < 1) return null
    const band = bands.find(([upTo]) => pages <= upTo)
    return band ? band[1] : null
}

/**
 * Everything the exporter needs for one choice, in cm and in pixels.
 * @param {{type: string, size: string, pages?: number}} choice
 * @returns {null | object} null when the type or size is not in the sheets
 */
export function printSpec({ type, size, pages }) {
    const kind = typeById(type)
    const row = kind && findSize(type, size)
    if (!row) return null
    const [pageW, pageH] = row.page
    const [coverW, coverH] = row.cover
    const [spreadW, spreadH] = row.spread
    const spine = spineMm(type, pages)

    // The faces are the book's own size; what is left is margin outside them.
    const faceW = cmToPx(row.w)
    const faceH = cmToPx(row.h)
    const width = cmToPx(coverW)
    const height = cmToPx(coverH)
    const band = cmToPx(kind.bandCm)
    const marginX = Math.round((width - 2 * faceW - band) / 2)
    const top = Math.round((height - faceH) / 2)
    const geometry = {
        width,
        height,
        leftX: marginX,
        rightX: marginX + faceW + band,
        spine: { x: marginX + faceW, width: band },
        face: { width: faceW, height: faceH, top },
        // the softening was tuned for a face about 2200 px high
        scale: faceH / 2203,
        // what lies outside the faces folds over the board or is trimmed: soften it
        // until only the colour of the picture is left
        soften: Math.max(9, Math.round(cmToPx(kind.foldCm) * 0.12)),
    }

    return {
        type: kind,
        size: row,
        maxPages: maxPagesFor(type),
        minPages: PAGE_MIN,
        spineMm: spine,
        cm: { page: [pageW, pageH], spread: [spreadW, spreadH], cover: [coverW, coverH], book: [row.w, row.h] },
        px: {
            page: { width: cmToPx(pageW), height: cmToPx(pageH) },
            spread: { width: cmToPx(spreadW), height: cmToPx(spreadH) },
            cover: { width, height },
            face: { width: faceW, height: faceH },
        },
        geometry,
        // where the real spine sits inside the band, for the guide picture
        spineBox: spine == null ? null : (() => {
            const w = Math.min(band, Math.round((spine / 10 / 2.54) * PRINT_DPI))
            return { x: geometry.spine.x + Math.round((band - w) / 2), width: w }
        })(),
        foldPx: cmToPx(kind.foldCm),
    }
}

// "20×20" for the screen
export const sizeLabel = size => `${size.w}×${size.h}`
