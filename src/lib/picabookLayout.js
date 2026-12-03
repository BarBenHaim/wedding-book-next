// The print order of a Picabook album, from the pages expandBookPages made
// (spreadOffset 1: page 1 stands alone, then 2-3, 4-5 ...).
//
// Picabook sells page counts in steps of 4. The book is completed with the
// same decorative leaf the spreads already use. No blessing moves and nothing
// is cut: added leaves go only after the last photo-and-text pair, so every
// pair stays on its spread. A leaf that only closed the last spread is taken
// off first: here the length is Picabook's, and it would push the closing page
// off the end.

export const PICABOOK_MIN = 24
export const PICABOOK_MAX = 140
export const PICABOOK_STEP = 4


/**
 * @param {Array} pages from expandBookPages
 * @param {object} [opts]
 * @param {number} [opts.pageCount] a longer book than needed, if wanted
 * @param {boolean} [opts.keepLastPage=true] a closing single page stays last
 * @param {number} [opts.min] fewest pages the printer makes (Picabook: 24)
 * @param {number} [opts.max] most pages the printer makes (Picabook: 140)
 * @param {number} [opts.step] pages come in this step (Picabook: 4)
 * @returns {{pages: Array, count: number, required: number, added: number, endsOnSingle: boolean, tooLong: boolean}}
 */
export function picabookLayout(pages, opts = {}) {
    // The rules are the printer's: Picabook's unless the caller names another printer's.
    const min = opts.min ?? PICABOOK_MIN
    const max = opts.max ?? PICABOOK_MAX
    const step = opts.step ?? PICABOOK_STEP
    const roundUp = n => Math.ceil(n / step) * step
    const list = Array.isArray(pages) ? [...pages] : []
    while (list.length && list[list.length - 1]._divider) list.pop()
    const size = list.length
    const endsOnSingle = size > 0 && !list[size - 1]._split
    const required = Math.max(min, roundUp(size))
    if (size > max) return { pages: list, count: size, required, added: 0, endsOnSingle, tooLong: true }

    const wanted = Number.isFinite(opts.pageCount) ? roundUp(opts.pageCount) : required
    const count = Math.min(max, Math.max(required, wanted))
    const added = count - size

    // A gap is "insert before page i"; i === size is the end of the book.
    let afterPairs = 0
    list.forEach((page, i) => { if (page._split) afterPairs = i + 1 })
    const keepLast = opts.keepLastPage !== false && endsOnSingle
    const last = keepLast ? size - 1 : size
    const first = Math.min(afterPairs, last)
    const gaps = []
    for (let i = last; i >= first; i--) gaps.push(i)

    // One leaf per gap, from the back, away from the decorative leaves already
    // there; what is left over joins the rearmost gap.
    const extra = new Map()
    let left = added
    for (const i of gaps) {
        if (!left) break
        if (list[i - 1]?._divider || list[i]?._divider) continue
        extra.set(i, 1)
        left--
    }
    if (left) extra.set(gaps[0], (extra.get(gaps[0]) || 0) + left)

    const out = []
    let n = 0
    for (let i = 0; i <= size; i++) {
        for (let k = extra.get(i) || 0; k > 0; k--) out.push({ id: `__print_pad_${n++}`, _divider: true })
        if (i < size) out.push(list[i])
    }
    return { pages: out, count, required, added, endsOnSingle, tooLong: false }
}
