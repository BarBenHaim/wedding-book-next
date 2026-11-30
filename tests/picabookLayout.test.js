import { describe, it, expect } from 'vitest'
import { picabookLayout, PICABOOK_MAX } from '@/lib/picabookLayout'

// The print order for Picabook: page counts in steps of 4, no blessing moves,
// a split blessing's text and photo stay on one open spread.

// Builds pages from a shape string: D divider, T P a split pair, t a single page.
const book = shape => shape.replace(/\s+/g, '').split('').map((c, i) => (
    c === 'D' ? { id: `d${i}`, _divider: true }
        : c === 'T' ? { id: `e${i}`, _split: 'text' }
            : c === 'P' ? { id: `e${i}`, _split: 'photo' }
                : { id: `e${i}` }
))
const shapeOf = pages => pages.map(p => p._divider ? 'D' : p._split === 'text' ? 'T' : p._split === 'photo' ? 'P' : 't').join('')
const added = (input, out) => out.filter(p => !input.includes(p))
// 1-based even page + the next odd one is a spread
const pairsFace = pages => pages.every((p, i) => p._split !== 'text' || ((i + 1) % 2 === 0 && pages[i + 1]?._split === 'photo'))

describe('picabookLayout', () => {
    it('rounds up to a step of 4 and never below 24', () => {
        expect(picabookLayout(book('t'.repeat(5))).count).toBe(24)
        expect(picabookLayout(book('t'.repeat(25))).count).toBe(28)
        expect(picabookLayout(book('t'.repeat(64))).count).toBe(64)
        expect(picabookLayout(book('t'.repeat(65))).pages).toHaveLength(68)
    })

    it('keeps every page, in order, and only adds decorative ones', () => {
        const input = book('D' + 'TP'.repeat(12) + 'tt')
        const out = picabookLayout(input).pages
        expect(out.filter(p => input.includes(p))).toEqual(input)
        expect(added(input, out).every(p => p._divider)).toBe(true)
        expect(new Set(out.map(p => p.id)).size).toBe(out.length)
        expect(pairsFace(out)).toBe(true)
    })

    it('keeps a closing page last', () => {
        const input = book('D' + 'TP'.repeat(12) + 't')
        const out = picabookLayout(input).pages
        expect(out).toHaveLength(28)
        expect(out.at(-1)).toBe(input.at(-1))
    })

    it('puts the added pages at the very end when the closing page need not stay last', () => {
        const input = book('D' + 'TP'.repeat(12) + 't')
        const out = picabookLayout(input, { keepLastPage: false }).pages
        expect(out).toHaveLength(28)
        expect(out.at(-1)._divider).toBe(true)
        expect(pairsFace(out)).toBe(true)
    })

    it('appends after a photo-and-text pair that ends the book', () => {
        const input = book('D' + 'TP'.repeat(12))
        const out = picabookLayout(input).pages
        expect(shapeOf(out)).toBe('D' + 'TP'.repeat(12) + 'DDD')
    })

    it('spreads the added pages over the single pages after the last pair', () => {
        // 21 pages: 3 to add, and three gaps after the last pair
        const input = book('D' + 'TP'.repeat(8) + 'tttt')
        const out = picabookLayout(input).pages
        expect(shapeOf(out)).toBe('D' + 'TP'.repeat(8) + 'tDtDtDt')
    })

    it('does not set an added page beside an existing decorative page when another gap is free', () => {
        const input = book('D' + 'TP'.repeat(9) + 'tDtt')
        const out = picabookLayout(input).pages
        expect(shapeOf(out)).toBe('D' + 'TP'.repeat(9) + 'tDtDt')
    })

    it('the exported book of 29.11: 65 pages go to 68, nothing moves', () => {
        const input = book('D' + 'TP'.repeat(6) + 'tt' + 'TP'.repeat(19) + 'tDTPTPtDTPtt')
        expect(input).toHaveLength(65)
        const result = picabookLayout(input)
        expect(result.count).toBe(68)
        expect(result.added).toBe(3)
        expect(result.pages.at(-1)).toBe(input.at(-1))
        expect(result.pages.slice(0, 63)).toEqual(input.slice(0, 63))
    })

    it('takes a larger count in steps of 4 and never trims for a smaller one', () => {
        const input = book('t'.repeat(30))
        expect(picabookLayout(input, { pageCount: 40 }).count).toBe(40)
        expect(picabookLayout(input, { pageCount: 41 }).count).toBe(44)
        expect(picabookLayout(input, { pageCount: 24 }).count).toBe(32)
        expect(picabookLayout(input, { pageCount: 24 }).required).toBe(32)
        expect(picabookLayout(input, { pageCount: 999 }).count).toBe(PICABOOK_MAX)
    })

    it('reports a book that is too long and leaves it whole', () => {
        const input = book('t'.repeat(141))
        const result = picabookLayout(input)
        expect(result.tooLong).toBe(true)
        expect(result.pages).toEqual(input)
    })

    it('drops the leaf the spreads added at the end, so the closing page can stay last', () => {
        const input = book('D' + 'TP'.repeat(12) + 'tD')
        const result = picabookLayout(input)
        expect(result.endsOnSingle).toBe(true)
        expect(result.count).toBe(28)
        expect(result.added).toBe(2)
        expect(result.pages.at(-1)).toBe(input.at(-2))
        expect(result.pages).not.toContain(input.at(-1))
    })

    it('does not count that last leaf towards the length', () => {
        const result = picabookLayout(book('t'.repeat(24) + 'D'))
        expect(result.count).toBe(24)
        expect(result.added).toBe(0)
    })

    it('says whether the book ends on a single page', () => {
        expect(picabookLayout(book('TPt')).endsOnSingle).toBe(true)
        expect(picabookLayout(book('tTP')).endsOnSingle).toBe(false)
    })

    it('handles an empty book', () => {
        expect(picabookLayout([]).pages).toHaveLength(24)
    })
})
