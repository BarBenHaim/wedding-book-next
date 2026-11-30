import { describe, it, expect } from 'vitest'
import { coverWrapGeometry, buildCoverWrap } from '@/lib/picabookCover'

// Picabook's hard cover is one picture (919 x 454 editor units). Only the two
// faces show; the rest folds over the board.

const solid = (width, height, rgb) => {
    const data = new Uint8ClampedArray(width * height * 4)
    for (let i = 0; i < data.length; i += 4) data.set([...rgb, 255], i)
    return { width, height, data }
}
const at = (image, x, y) => [...image.data.slice((y * image.width + x) * 4, (y * image.width + x) * 4 + 4)]

describe('coverWrapGeometry', () => {
    it('is the editor canvas at one pixel per unit', () => {
        const g = coverWrapGeometry(454)
        expect([g.width, g.height]).toEqual([919, 454])
        expect(g.face).toEqual({ width: 412, height: 415, top: 20 })
        expect([g.leftX, g.rightX]).toEqual([38, 470])
        expect(g.spine).toEqual({ x: 450, width: 20 })
    })

    it('scales to the print height', () => {
        const g = coverWrapGeometry(2410)
        expect([g.width, g.height]).toEqual([4878, 2410])
        expect(g.face).toEqual({ width: 2187, height: 2203, top: 106 })
    })
})

describe('buildCoverWrap', () => {
    const g = coverWrapGeometry(454)
    const red = solid(g.face.width, g.face.height, [200, 20, 20])
    const blue = solid(g.face.width, g.face.height, [20, 20, 200])
    const out = buildCoverWrap(red, blue, 454)

    it('puts each picture on its own face', () => {
        expect(out.data).toHaveLength(919 * 454 * 4)
        expect(at(out, g.leftX, g.face.top)).toEqual([200, 20, 20, 255])
        expect(at(out, g.leftX + g.face.width - 1, g.face.top + g.face.height - 1)).toEqual([200, 20, 20, 255])
        expect(at(out, g.rightX + 5, 200)).toEqual([20, 20, 200, 255])
    })

    it('carries the colours into the band that folds over the board', () => {
        expect(at(out, 0, 0)).toEqual([200, 20, 20, 255])
        expect(at(out, 10, 450)).toEqual([200, 20, 20, 255])
        expect(at(out, 918, 0)).toEqual([20, 20, 200, 255])
    })

    it('blends the spine from one side to the other', () => {
        expect(at(out, 450, 227)).toEqual([200, 20, 20, 255])
        expect(at(out, 469, 227)).toEqual([20, 20, 200, 255])
        const [r, , b] = at(out, 459, 227)
        expect(r).toBeGreaterThan(90)
        expect(b).toBeGreaterThan(90)
    })

    it('keeps the face sharp and mirrors it outwards', () => {
        // a vertical white stripe at the left edge of the face shows mirrored in the band
        const striped = solid(g.face.width, g.face.height, [0, 0, 0])
        for (let y = 0; y < g.face.height; y++) for (let x = 0; x < 30; x++) striped.data.set([255, 255, 255, 255], (y * g.face.width + x) * 4)
        const wrap = buildCoverWrap(striped, blue, 454)
        expect(at(wrap, g.leftX + 29, 200)).toEqual([255, 255, 255, 255])
        expect(at(wrap, g.leftX + 30, 200)).toEqual([0, 0, 0, 255])
        expect(at(wrap, g.leftX - 12, 200)[0]).toBeGreaterThan(220)
    })

    it('refuses a picture that is not face sized', () => {
        expect(() => buildCoverWrap(solid(10, 10, [0, 0, 0]), blue, 454)).toThrow(/face/)
    })
})
