// Spread files for a printer that takes the book as open pages, not one page
// per file. The book stands the way expandBookPages built it: page 1 alone,
// then 2-3, 4-5 ... and the last page alone. Page 1 faces the inside of the
// front cover and the last page faces the inside of the back cover, so the
// first and last spread each have one empty half.
//
// A right-to-left (Hebrew) book is read from the right: the even page is the
// right half and the odd page the left one, and page 1 stands on the LEFT.
// A left-to-right book is the mirror.

const pad = (n, size = 2) => String(n).padStart(size, '0')

/**
 * @param {number} count pages in the book (even)
 * @param {{rtl?: boolean}} [opts]
 * @returns {Array<{index: number, name: string, left: number|null, right: number|null, pages: number[]}>}
 *   left/right are 1-based page numbers, null for the empty half
 */
export function spreadsOf(count, { rtl = true } = {}) {
    const total = Math.max(0, Math.floor(count))
    const out = []
    const push = (a, b) => {
        // a is the page that comes first in reading order, b the one after it
        const left = rtl ? b : a
        const right = rtl ? a : b
        const pages = [a, b].filter(Boolean)
        const label = pages.length === 1 ? `p${pad(pages[0], 3)}` : `p${pad(pages[0], 3)}-${pad(pages[1], 3)}`
        out.push({ index: out.length + 1, name: '', left, right, pages, label })
    }
    if (total < 1) return out
    // the empty half is the inside of the cover: before page 1 on the first
    // spread, after the last page on the last one
    push(null, 1)
    for (let p = 2; p < total; p += 2) push(p, p + 1)
    if (total % 2 === 0) push(total, null)
    return out.map(s => ({ ...s, name: `spread-${pad(s.index)}_${s.label}.jpg` }))
}
