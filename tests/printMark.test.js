// The supplier's mark, printed inside the two PDFs of an order, and where it sits.
// Their format (24.12.2026): two letters, the order number on our site (not their SO number),
// the item's number, the number of items in the order, the copies of this item:
//   Wd_12355_01_02_01
// On the cover it goes on the back cover at the lower right, away from the strip that folds over
// the board; in the pages file, on the last page.
import { describe, expect, it } from 'vitest'
import { MARK_PREFIX, MAX_COPIES, barcodeBox, code128Values, code128Widths, markBox, markText, orderNumberDigits } from '@/lib/printMark'
import { PRINT_SIZES, cmToPx, printSpec } from '@/lib/printSpecs'

describe('the order number on our site', () => {
    it.each([['12355', '12355'], [12355, '12355'], ['  10001 ', '10001'], ['1', '1'], ['123456789', '123456789']])('reads %j as %s', (input, out) => {
        expect(orderNumberDigits(input)).toBe(out)
    })

    it.each([[''], [null], [undefined], ['SO-110741'], ['12a'], ['1234567890'], ['0'], ['00012'], ['-5'], ['1.5']])('refuses %j', input => {
        expect(orderNumberDigits(input)).toBeNull()
    })
})

describe('the mark text', () => {
    it('is two letters, the order number, item, items in the order and copies, each part from 2 digits', () => {
        expect(MARK_PREFIX).toBe('Wd')
        expect(markText({ orderNumber: '12355', item: 1, total: 2, copies: 1 })).toBe('Wd_12355_01_02_01')
        expect(markText({ orderNumber: '12355', copies: 5 })).toBe('Wd_12355_01_01_05')
        expect(markText({ orderNumber: 10001, copies: 12 })).toBe('Wd_10001_01_01_12')
    })

    it('keeps the copies up to the limit', () => {
        expect(MAX_COPIES).toBe(99)
        expect(markText({ orderNumber: '10001', copies: 99 })).toBe('Wd_10001_01_01_99')
    })

    it.each([[0], [100], [-1], [1.5], ['x'], [null], [undefined]])('has no mark for %j copies', copies => {
        expect(markText({ orderNumber: '10001', copies })).toBeNull()
    })

    it.each([[{ orderNumber: 'SO-110741' }], [{ orderNumber: '' }], [{ orderNumber: '10001', item: 0 }], [{ orderNumber: '10001', item: 3, total: 2 }], [{ orderNumber: '10001', total: 100 }]])('has no mark for %j', extra => {
        expect(markText({ copies: 1, ...extra })).toBeNull()
    })
})

describe('where the mark sits', () => {
    const spec = printSpec({ type: 'hard', size: '20x20', pages: 40 })
    const cover = rtl => markBox({ part: 'cover', width: spec.px.cover.width, height: spec.px.cover.height, geometry: spec.geometry, rtl })

    it('on the cover: inside the back face, at its lower right, clear of the fold', () => {
        const box = cover(true)
        const g = spec.geometry
        // a Hebrew book: the back cover is the right face of the flat wrap
        const faceRight = g.rightX + g.face.width
        const faceBottom = g.face.top + g.face.height
        expect(box.right).toBeLessThan(faceRight)
        expect(box.right).toBeGreaterThan(faceRight - cmToPx(2))
        expect(box.bottom).toBeLessThan(faceBottom)
        expect(box.bottom).toBeGreaterThan(faceBottom - cmToPx(2))
        // the strip that folds over the board is 2 cm at every edge of a hard cover
        expect(box.right).toBeLessThanOrEqual(spec.px.cover.width - spec.foldPx)
        expect(box.bottom).toBeLessThanOrEqual(spec.px.cover.height - spec.foldPx)
    })

    it('on the cover of a book that opens the other way: the back is the left face', () => {
        const box = cover(false)
        const g = spec.geometry
        expect(box.right).toBeLessThan(g.leftX + g.face.width)
        expect(box.right).toBeGreaterThan(g.leftX)
    })

    it('on the pages: at the lower right of the last page, clear of the edge', () => {
        const box = markBox({ part: 'interior', width: spec.px.page.width, height: spec.px.page.height })
        expect(box.right).toBeLessThan(spec.px.page.width - cmToPx(0.5))
        expect(box.right).toBeGreaterThan(spec.px.page.width - cmToPx(2))
        expect(box.bottom).toBeLessThan(spec.px.page.height - cmToPx(0.5))
        expect(box.bottom).toBeGreaterThan(spec.px.page.height - cmToPx(2))
    })

    it('is small: a font about 3 mm high, the same on the cover and on a page', () => {
        expect(cover(true).fontPx).toBe(cmToPx(0.3))
        expect(markBox({ part: 'interior', width: spec.px.page.width, height: spec.px.page.height }).fontPx).toBe(cmToPx(0.3))
    })

    it('keeps clear of the fold on a soft cover too (0.6 cm cut, not 2)', () => {
        const soft = printSpec({ type: 'soft', size: '20x20', pages: 40 })
        const box = markBox({ part: 'cover', width: soft.px.cover.width, height: soft.px.cover.height, geometry: soft.geometry, rtl: true })
        expect(box.right).toBeLessThanOrEqual(soft.px.cover.width - soft.foldPx)
        expect(box.bottom).toBeLessThanOrEqual(soft.px.cover.height - soft.foldPx)
    })

    it('knows no other part', () => {
        expect(markBox({ part: 'spine', width: 100, height: 100 })).toBeNull()
    })
})

// The supplier's word, 28.12.2026: a Code 128 of the full number, where the number is on the cover.
describe('the barcode of the mark', () => {
    it('is Code 128 set B: start, one symbol a character, the check symbol, stop', () => {
        // "PJJ123C": the check value in set B is 55
        expect(code128Values('PJJ123C')).toEqual([104, 48, 42, 42, 17, 18, 19, 35, 55, 106])
    })

    it('has 11 modules a symbol and 13 for the stop', () => {
        const widths = code128Widths('Wd_10001_01_01_02')
        expect(widths.reduce((a, b) => a + b, 0)).toBe(11 * 19 + 13)
    })

    it.each([[''], [null], ['שלום'], ['a\nb']])('has no barcode for %j', text => {
        expect(code128Values(text)).toBeNull()
        expect(code128Widths(text)).toBeNull()
    })

    const text = 'Wd_123456789_01_01_99' // the longest mark an order of one item can carry
    const books = PRINT_SIZES.map(s => [s.type, `${s.w}x${s.h}`])

    it.each(books)('on a %s %s cover: inside the back face, above the text, with quiet zones', (type, size) => {
        const spec = printSpec({ type, size, pages: 40 })
        for (const rtl of [true, false]) {
            const box = markBox({ part: 'cover', geometry: spec.geometry, rtl })
            const code = barcodeBox(box, text)
            const g = spec.geometry
            const faceLeft = rtl ? g.rightX : g.leftX
            expect(code.x).toBeGreaterThan(faceLeft)
            expect(code.x + code.width).toBeLessThan(faceLeft + g.face.width)
            expect(code.y).toBeGreaterThan(g.face.top)
            expect(code.y + code.height).toBeLessThanOrEqual(box.bottom - box.fontPx)
            // whole pixels, a bar at least 0.25 mm, 10 clear modules at each side, 8 mm high
            expect(code.modulePx).toBe(3)
            expect(code.height).toBe(cmToPx(0.8))
            expect(code.bars[0].x - code.x).toBe(10 * code.modulePx)
            const last = code.bars.at(-1)
            expect(code.x + code.width - (last.x + last.width)).toBe(10 * code.modulePx)
            expect(code.bars.every(b => Number.isInteger(b.x) && Number.isInteger(b.width))).toBe(true)
        }
    })

    // the back cover's address and copyright line sit in its middle, about 2.5 cm to each side
    it.each(books.filter(([, size]) => size === '20x20' || size === '29x29'))('on a %s %s cover: clear of the words in the middle of the back', (type, size) => {
        const spec = printSpec({ type, size, pages: 40 })
        for (const rtl of [true, false]) {
            const code = barcodeBox(markBox({ part: 'cover', geometry: spec.geometry, rtl }), 'Wd_10001_01_01_01')
            const middle = (rtl ? spec.geometry.rightX : spec.geometry.leftX) + spec.geometry.face.width / 2
            expect(code.x).toBeGreaterThan(middle + cmToPx(2.5))
        }
    })

    it('is nothing when there is no box or no text', () => {
        expect(barcodeBox(null, text)).toBeNull()
        expect(barcodeBox({ right: 500, bottom: 500, fontPx: 35 }, '')).toBeNull()
    })
})
