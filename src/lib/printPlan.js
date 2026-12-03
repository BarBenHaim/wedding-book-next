// What the print window ("הכן ספר להדפסה") works out by itself when it opens on
// an event, so Bar does not have to: which album and size to start from, whether
// the book fits that album, and what to check before the download.
//
// Nothing here knows which album the customer ordered (the event has no such
// field), so the starting choice is the one used last on this computer, moved
// only when the book is too long for it. Pure: no React, no Firebase, so it runs
// in the tests too. The window keeps the layout and the render.

import { BOOK_TYPES, PAGE_MIN, maxPagesFor, sizesFor, typeById } from './printSpecs'

// The book we sell is 22x22 cm. None of the supplier's sheets has that size, so
// the closest one is printed and the window says so.
export const SOLD_BOOK_CM = 22

export const PRINT_PREFS_KEY = 'wt-print-prefs-v1'

const UNIT_IDS = ['pages', 'spreads']

const firstSizeKey = typeId => sizesFor(typeId)[0]?.key || '20x20'
const makesSize = (typeId, key) => sizesFor(typeId).some(s => s.key === key)

/**
 * A saved (or missing, or hand-edited) choice made safe: every field is checked
 * against the supplier's sheets and falls back to the usual album. The cover
 * switch is not part of it: every event starts with its cover, so a "no cover"
 * chosen once never follows Bar to the next customer.
 */
export function normalizePrefs(raw) {
    const src = raw && typeof raw === 'object' ? raw : {}
    const typeId = typeById(src.typeId) ? src.typeId : 'hard'
    const sizeKey = typeof src.sizeKey === 'string' && makesSize(typeId, src.sizeKey) ? src.sizeKey : (makesSize(typeId, '20x20') ? '20x20' : firstSizeKey(typeId))
    const unit = UNIT_IDS.includes(src.unit) ? src.unit : typeById(typeId).defaultUnit
    return {
        typeId,
        sizeKey,
        unit,
        keepLastPage: typeof src.keepLastPage === 'boolean' ? src.keepLastPage : true,
    }
}

/**
 * The choice the window opens with: the saved one, moved to an album that is
 * long enough when the book would not fit it (a flat album stops at 80 pages).
 * A book longer than every album stays where it is; the checks then say so.
 * `remembered` says the start came from a saved choice, not the usual album, so
 * the window can tell Bar it did not pick that by itself.
 * @returns {{typeId, sizeKey, unit, keepLastPage, moved: boolean, remembered: boolean}}
 */
export function choosePrintDefaults({ saved, bookLength = 0 } = {}) {
    const prefs = normalizePrefs(saved)
    const remembered = !!saved && typeof saved === 'object'
    if (bookLength <= maxPagesFor(prefs.typeId)) return { ...prefs, moved: false, remembered }
    const fits = BOOK_TYPES.find(t => maxPagesFor(t.id) >= bookLength)
    if (!fits) return { ...prefs, moved: false, remembered }
    return {
        ...prefs,
        remembered,
        typeId: fits.id,
        sizeKey: makesSize(fits.id, prefs.sizeKey) ? prefs.sizeKey : firstSizeKey(fits.id),
        unit: fits.defaultUnit,
        moved: true,
    }
}

/**
 * Pages the book really has: the decorative leaf the pagination may leave at
 * the very end is not one (the layout drops it too), so a book of exactly 80
 * pages still fits a flat album.
 */
export function bookLengthOf(pages) {
    const list = Array.isArray(pages) ? pages : []
    let n = list.length
    while (n > 0 && list[n - 1]?._divider) n--
    return n
}

const hasPhoto = e => !!(e.imageUrl || e.imageUrlOverride)
// What the page template draws is the name, the text and the photo: with none of
// the three the page is empty. (A page left blank on purpose has kind 'blank'.)
const isEmptyBlessing = e => e.kind !== 'blank'
    && !String(e.name ?? '').trim()
    && !String(e.text ?? '').trim()
    && !hasPhoto(e)

const LEVEL_RANK = { block: 0, warn: 1, info: 2 }

/**
 * What to tell Bar before he downloads. Blockers stop the download, warnings
 * are worth a look, notes are for the record. Sorted in that order.
 * @returns {Array<{level: 'block'|'warn'|'info', code: string, text: string}>}
 */
export function printChecks({ entries = [], layout, spec, typeId, sizeKey }) {
    const checks = []
    const add = (level, code, text) => checks.push({ level, code, text })
    const list = Array.isArray(entries) ? entries : []
    const blessings = list.filter(e => e && e.kind !== 'blank')
    const kind = typeById(typeId)
    const max = maxPagesFor(typeId)

    if (blessings.length === 0) {
        add('block', 'no-blessings', 'אין עדיין ברכות באירוע הזה, אין מה להדפיס.')
    }
    if (layout?.tooLong) {
        add('block', 'too-long', `הספר ארוך מדי: ${kind?.label || 'הסוג שנבחר'} מגיע עד ${max} עמודים. אפשר לבחור סוג אחר או לקצר את הספר.`)
    } else if (spec && spec.spineMm == null) {
        add('block', 'no-spine', `אין עובי שדרה בטבלה של הספק לספר של ${layout?.count} עמודים, אי אפשר למדוד את הכריכה.`)
    }

    const empty = blessings.filter(isEmptyBlessing).length
    if (empty > 0) {
        add('warn', 'empty-blessings', `${empty} ברכות בלי שם, טקסט ותמונה ידפסו כעמוד ריק. כדאי להסיר אותן או למלא אותן.`)
    }
    if (layout && !layout.tooLong && blessings.length > 0 && layout.added >= 8 && layout.added / layout.count >= 0.25) {
        add('warn', 'many-decorative', `${layout.added} מתוך ${layout.count} עמודים הם עמודי קישוט, כי הספק לא מדפיס פחות מ-${PAGE_MIN} עמודים. הספר קצר, שווה לבדוק שזה מתאים.`)
    }

    const w = Number(String(sizeKey || '').split('x')[0])
    if (w !== SOLD_BOOK_CM) {
        const nearest = sizesFor(typeId).reduce((best, s) => (!best || Math.abs(s.w - SOLD_BOOK_CM) < Math.abs(best.w - SOLD_BOOK_CM) ? s : best), null)
        const label = key => String(key || '').replace('x', '×')
        const isNearest = !nearest || nearest.key === sizeKey
        add('info', 'size-not-sold', `הספר שנמכר ללקוח הוא ${SOLD_BOOK_CM}×${SOLD_BOOK_CM} ס"מ והספק לא מציע את הגודל הזה. מודפס ${label(sizeKey)}${isNearest ? ', הקרוב ביותר' : `. הגודל הקרוב יותר אצל הספק הוא ${label(nearest.key)}`}.`)
    }

    return checks.sort((a, b) => LEVEL_RANK[a.level] - LEVEL_RANK[b.level])
}

/**
 * 'blocked' when something stops the download, 'review' when a warning is worth
 * a look first, else 'ready'. A note on its own (the size we sell) never holds
 * the book back: it is shown, not argued with.
 */
export function printVerdict(checks) {
    if (checks.some(c => c.level === 'block')) return 'blocked'
    return checks.some(c => c.level === 'warn') ? 'review' : 'ready'
}

/** What was saved on this computer, as it was, or null. Never throws: a private window just forgets. */
export function readPrintPrefs(storage) {
    try {
        const raw = storage?.getItem?.(PRINT_PREFS_KEY)
        const parsed = raw ? JSON.parse(raw) : null
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null
    } catch {
        return null
    }
}

export function loadPrintPrefs(storage) {
    return normalizePrefs(readPrintPrefs(storage))
}

export function savePrintPrefs(storage, prefs) {
    try {
        const { typeId, sizeKey, unit, keepLastPage } = normalizePrefs(prefs)
        storage?.setItem?.(PRINT_PREFS_KEY, JSON.stringify({ typeId, sizeKey, unit, keepLastPage }))
    } catch {
        // storage full or blocked: nothing to do, the window works without it
    }
}
