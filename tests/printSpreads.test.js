import { describe, expect, it } from 'vitest'
import { spreadsOf } from '@/lib/printSpreads'

describe('spreadsOf', () => {
    const rtl = spreadsOf(24)
    it('a 24-page book is 13 spreads: page 1 alone, eleven pairs, page 24 alone', () => {
        expect(rtl).toHaveLength(13)
        expect(rtl[0].pages).toEqual([1])
        expect(rtl[12].pages).toEqual([24])
        expect(rtl.slice(1, 12).every(s => s.pages.length === 2)).toBe(true)
    })
    it('every page lands on exactly one spread', () => {
        const seen = rtl.flatMap(s => s.pages)
        expect(seen).toEqual(Array.from({ length: 24 }, (_, i) => i + 1))
    })
    it('a Hebrew book has page 1 on the left and the even page of a pair on the right', () => {
        expect(rtl[0]).toMatchObject({ left: 1, right: null })
        expect(rtl[1]).toMatchObject({ left: 3, right: 2 })
        expect(rtl[12]).toMatchObject({ left: null, right: 24 })
    })
    it('a left-to-right book is the mirror', () => {
        const ltr = spreadsOf(24, { rtl: false })
        expect(ltr[0]).toMatchObject({ left: null, right: 1 })
        expect(ltr[1]).toMatchObject({ left: 2, right: 3 })
        expect(ltr[12]).toMatchObject({ left: 24, right: null })
    })
    it('names sort in reading order and say which pages they hold', () => {
        expect(rtl[0].name).toBe('spread-01_p001.jpg')
        expect(rtl[1].name).toBe('spread-02_p002-003.jpg')
        expect(rtl[12].name).toBe('spread-13_p024.jpg')
        const names = rtl.map(s => s.name)
        expect([...names].sort()).toEqual(names)
    })
    it('an empty book has no spreads', () => {
        expect(spreadsOf(0)).toEqual([])
    })
})
