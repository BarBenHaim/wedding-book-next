import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { BACKDROPS, backdropPlacement, wordPlacement, pageStands, stageWord } from '@/lib/glassGeometry'

describe('the layers of the glass look', () => {
    it('has both pictures on disk', () => {
        for (const p of Object.values(BACKDROPS)) expect(fs.existsSync(path.join(process.cwd(), 'public', p.src)), p.src).toBe(true)
    })

    it('puts the wall where the screen says and leaves no gap on any side', () => {
        for (const [width, height, ledge] of [[390, 844, 480], [390, 420, 190], [360, 640, 330], [1366, 800, 520], [390, 844, 800]]) {
            const p = backdropPlacement({ width, height, ledge })
            const src = p.src === BACKDROPS.tall.src ? BACKDROPS.tall : BACKDROPS.wide
            expect(p.y + src.ledge * p.height).toBeCloseTo(ledge, 5)
            expect(p.x).toBeLessThanOrEqual(0.001)
            expect(p.y).toBeLessThanOrEqual(0.001)
            expect(p.x + p.width).toBeGreaterThanOrEqual(width - 0.001)
            expect(p.y + p.height).toBeGreaterThanOrEqual(height - 0.001)
        }
    })

    it('keeps the giant name under the header and no wider than the screen', () => {
        const w = wordPlacement({ width: 390, ledge: 480, stands: 300, head: 56, natural: 420, size: 200 })
        expect(w.scale * 420).toBeLessThanOrEqual(390)
        // the visible letters reach 0.56 of the font above the page
        expect(180 - w.scale * 200 * 0.56).toBeGreaterThanOrEqual(55.9)
    })

    it('drops the name rather than printing it tiny', () => {
        expect(wordPlacement({ width: 390, ledge: 200, stands: 170, head: 56, natural: 420, size: 200 })).toBeNull()
        expect(wordPlacement({ width: 390, ledge: 480, stands: 300, head: 56, natural: 3000, size: 200 })).toBeNull()
    })
})

describe("the guest page's layout", () => {
    it('stands the page on the wall between the header and the sheet', () => {
        for (const [width, height, sheet] of [[390, 844, 340], [390, 844, 250], [360, 640, 280], [1366, 800, 340]]) {
            const { ledge, side } = pageStands({ width, height, sheet, head: 56 })
            expect(ledge - side).toBeGreaterThanOrEqual(56)
            expect(ledge).toBeLessThanOrEqual(height - sheet)
            expect(side).toBeLessThanOrEqual(width)
        }
    })

    it('gives the page everything when the keyboard is up', () => {
        const { compact, ledge, side } = pageStands({ width: 390, height: 420, sheet: 225, head: 56 })
        expect(compact).toBe(true)
        expect(side).toBeGreaterThanOrEqual(150)
        expect(ledge).toBeLessThanOrEqual(420 - 225)
    })
})

describe('stageWord', () => {
    it('joins a couple the way the book speaks', () => {
        const w = { eventType: 'wedding', brideName: 'Dana', groomName: 'Yuval', brideNameHe: 'דנה', groomNameHe: 'יובל' }
        expect(stageWord(w, 'he')).toBe('דנה ויובל')
        expect(stageWord(w, 'en')).toBe('Dana & Yuval')
    })
    it('names the celebrant or the twins, and nobody else', () => {
        expect(stageWord({ eventType: 'birthday', celebrantName: 'Ruth', ownerName: 'Parent' }, 'it')).toBe('Ruth')
        expect(stageWord({ eventType: 'twins_bar_mitzvah', celebrantName: 'דניאל', celebrantName2: 'נועם' }, 'he')).toBe('דניאל ונועם')
        expect(stageWord({ eventType: 'birthday', ownerName: 'Parent' }, 'he')).toBe('')
        expect(stageWord(null)).toBe('')
    })
})
