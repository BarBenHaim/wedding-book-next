// The new supplier's two sheets (3.12.2026), checked cell by cell, and the
// pixel maths built on them.
import { describe, expect, it } from 'vitest'
import {
    BOOK_TYPES, PAGE_MIN, PAGE_STEP, cmToPx, findSize, isSupportedSize, maxPagesFor, printSpec, sizesFor, spineMm,
} from '@/lib/printSpecs'
import { picabookLayout } from '@/lib/picabookLayout'

describe('spine thickness (mm) by page count', () => {
    // the sheet, as pages -> [hard, soft, flat]
    const sheet = {
        24: [8, 3, 10], 40: [8, 3, 14], 44: [10, 4, 14], 60: [10, 4, 18], 64: [10, 5, 18], 72: [10, 5, 20],
        76: [12, 6, 20], 80: [12, 6, 20], 92: [12, 6], 96: [12, 7], 108: [12, 7], 112: [14, 8], 136: [14, 8],
        140: [16, 9], 148: [16, 9], 152: [16, 10], 160: [16, 10],
    }
    for (const [pages, [hard, soft, flat]] of Object.entries(sheet)) {
        it(`${pages} pages`, () => {
            expect(spineMm('hard', Number(pages))).toBe(hard)
            expect(spineMm('soft', Number(pages))).toBe(soft)
            if (flat !== undefined) expect(spineMm('flat', Number(pages))).toBe(flat)
        })
    }

    it('flat albums stop at 80 pages, the others at 160', () => {
        expect(maxPagesFor('flat')).toBe(80)
        expect(spineMm('flat', 84)).toBeNull()
        expect(maxPagesFor('hard')).toBe(160)
        expect(spineMm('hard', 164)).toBeNull()
        expect(maxPagesFor('soft')).toBe(160)
    })

    it('never gets thinner as the book gets longer', () => {
        for (const { id } of BOOK_TYPES) {
            let last = 0
            for (let pages = PAGE_MIN; pages <= maxPagesFor(id); pages += PAGE_STEP) {
                const mm = spineMm(id, pages)
                expect(mm).toBeGreaterThanOrEqual(last)
                last = mm
            }
        }
    })

    it('always fits inside the strip left for it on the cover', () => {
        for (const { id, bandCm } of BOOK_TYPES) {
            expect(spineMm(id, maxPagesFor(id)) / 10).toBeLessThanOrEqual(bandCm)
        }
    })
})

describe('sizes', () => {
    it('reads the 20x20 rows of the sheet', () => {
        expect(findSize('hard', '20x20')).toMatchObject({ cover: [46, 25], page: [20.5, 20.5], spread: [41, 20.5] })
        expect(findSize('soft', '20x20')).toMatchObject({ cover: [42.2, 21.2], page: [20.5, 20.5], spread: [41, 20.5] })
        expect(findSize('flat', '20x20')).toMatchObject({ cover: [46, 25] })
    })
    it('reads the 29x29 rows of the sheet', () => {
        expect(findSize('hard', '29x29')).toMatchObject({ cover: [64, 33], page: [29.5, 29.5], spread: [59, 29.5] })
        expect(findSize('soft', '29x29')).toMatchObject({ cover: [62, 33] })
    })
    it('a spread is two pages side by side', () => {
        for (const type of ['hard', 'soft', 'flat']) {
            for (const s of sizesFor(type, { onlySupported: false })) {
                if (s.note) continue
                expect(s.spread[0]).toBeCloseTo(s.page[0] * 2, 5)
                expect(s.spread[1]).toBeCloseTo(s.page[1], 5)
            }
        }
    })
    it('offers the square albums only, until there is a design for the others', () => {
        expect(sizesFor('hard').map(s => s.key)).toEqual(['20x20', '29x29'])
        expect(sizesFor('soft').map(s => s.key)).toEqual(['20x20', '29x29'])
        expect(sizesFor('flat').map(s => s.key)).toEqual(['20x20', '29x29'])
        expect(sizesFor('hard', { onlySupported: false })).toHaveLength(6)
        expect(isSupportedSize(findSize('flat', '29x40'))).toBe(false)
    })
})

describe('printSpec', () => {
    const hard = printSpec({ type: 'hard', size: '20x20', pages: 64 })

    it('is null for something the sheets do not have', () => {
        expect(printSpec({ type: 'hard', size: '22x22', pages: 64 })).toBeNull()
        expect(printSpec({ type: 'wood', size: '20x20', pages: 64 })).toBeNull()
    })

    it('gives the sizes in cm and 300 dpi pixels', () => {
        expect(hard.cm.cover).toEqual([46, 25])
        expect(hard.px.page).toEqual({ width: cmToPx(20.5), height: cmToPx(20.5) })
        expect(hard.px.page.width).toBe(2421)
        expect(hard.px.spread).toEqual({ width: 4843, height: 2421 })
        expect(hard.px.cover).toEqual({ width: 5433, height: 2953 })
        expect(hard.spineMm).toBe(10)
    })

    it('puts the faces and the spine band inside the cover with nothing left over', () => {
        const g = hard.geometry
        expect(g.leftX + g.face.width + g.spine.width + g.face.width + g.leftX).toBeGreaterThanOrEqual(g.width - 1)
        expect(g.leftX + g.face.width + g.spine.width + g.face.width + g.leftX).toBeLessThanOrEqual(g.width + 1)
        expect(g.rightX).toBe(g.spine.x + g.spine.width)
        expect(g.face.top * 2 + g.face.height).toBeGreaterThanOrEqual(g.height - 1)
    })

    it('keeps 2 cm of margin on a hard cover for the fold over the board', () => {
        expect(Math.abs(hard.geometry.leftX - cmToPx(2))).toBeLessThanOrEqual(1)
        expect(hard.foldPx).toBe(cmToPx(2))
    })

    it('puts the real spine in the middle of the band', () => {
        const box = hard.spineBox
        expect(box.width).toBe(cmToPx(1))
        const mid = hard.geometry.spine.x + hard.geometry.spine.width / 2
        expect(box.x + box.width / 2).toBeCloseTo(mid, 0)
    })

    it('a soft cover has a 1 cm band and only a little bleed outside the faces', () => {
        const soft = printSpec({ type: 'soft', size: '20x20', pages: 100 })
        expect(soft.geometry.spine.width).toBe(cmToPx(1))
        expect(soft.geometry.leftX).toBeCloseTo(cmToPx(0.6), -1)
        expect(soft.spineMm).toBe(7)
    })

    it('has no spine for a book longer than the type makes', () => {
        const long = printSpec({ type: 'flat', size: '20x20', pages: 100 })
        expect(long.spineMm).toBeNull()
        expect(long.spineBox).toBeNull()
    })
})

describe('the page count rules reach the layout', () => {
    const pages = Array.from({ length: 30 }, (_, i) => ({ id: `p${i}`, _split: i % 2 ? 'text' : 'photo' }))
    it('a flat album stops at 80 pages', () => {
        const long = Array.from({ length: 84 }, (_, i) => ({ id: `p${i}`, _split: i % 2 ? 'text' : 'photo' }))
        expect(picabookLayout(long, { max: maxPagesFor('flat') }).tooLong).toBe(true)
        expect(picabookLayout(long, { max: maxPagesFor('hard') }).tooLong).toBe(false)
    })
    it('the same rules as Picabook when nothing is named', () => {
        expect(picabookLayout(pages).count).toBe(32)
        expect(picabookLayout(pages, { min: 24, max: 160, step: 4 }).count).toBe(32)
    })
})

describe('the cover wrap built on the supplier geometry', () => {
    it('paints each picture on its own face and blends the spine band', async () => {
        const { buildCoverWrap } = await import('@/lib/picabookCover')
        // a small cover with the same shape as the real one: 1 px per 4 mm would be too coarse, so scale down
        const spec = printSpec({ type: 'hard', size: '20x20', pages: 40 })
        const k = 0.05
        const s = v => Math.max(1, Math.round(v * k))
        const g = {
            width: s(spec.geometry.width), height: s(spec.geometry.height),
            leftX: s(spec.geometry.leftX), rightX: s(spec.geometry.rightX),
            spine: { x: s(spec.geometry.spine.x), width: s(spec.geometry.spine.width) },
            face: { width: s(spec.geometry.face.width), height: s(spec.geometry.face.height), top: s(spec.geometry.face.top) },
            scale: 0.05, soften: 2,
        }
        const solid = (w, h, rgb) => {
            const data = new Uint8ClampedArray(w * h * 4)
            for (let i = 0; i < data.length; i += 4) data.set([...rgb, 255], i)
            return { width: w, height: h, data }
        }
        const out = buildCoverWrap(solid(g.face.width, g.face.height, [200, 20, 20]), solid(g.face.width, g.face.height, [20, 20, 200]), g.height, g)
        const at = (x, y) => [...out.data.slice((y * out.width + x) * 4, (y * out.width + x) * 4 + 4)]
        expect(out.width).toBe(g.width)
        expect(at(g.leftX + 3, g.face.top + 3)).toEqual([200, 20, 20, 255])
        expect(at(g.rightX + 3, g.face.top + 3)).toEqual([20, 20, 200, 255])
        // outside the faces it is still the picture's colour, never white
        expect(at(1, 1)[0]).toBeGreaterThan(150)
        expect(at(g.width - 2, g.height - 2)[2]).toBeGreaterThan(150)
        // the middle of the spine is a mix of the two
        const mid = at(g.spine.x + Math.floor(g.spine.width / 2), Math.floor(g.height / 2))
        expect(mid[0]).toBeGreaterThan(30)
        expect(mid[2]).toBeGreaterThan(30)
    })
})
