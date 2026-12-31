// A blessing page never loses text: Bar, 31.12.2026 - "no design, no length".
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { contentFits, SQUEEZE_STEPS, MIN_BOTTOM_MARGIN_PCT } from '../src/lib/artSafeArea'

const template = readFileSync(resolve(__dirname, '../src/components/BookPageTemplate/BookPageTemplate.jsx'), 'utf8')
const page = { pageHeight: 1000, padTop: 35, padBottom: 35, slack: 20 }

describe('bottom margin', () => {
    it('keeps a real margin under the last line, whatever the padding and slack say', () => {
        expect(contentFits({ ...page, top: 40, bottom: 970, artBottom: 0 })).toBe(false)
        expect(contentFits({ ...page, top: 40, bottom: 1000 - MIN_BOTTOM_MARGIN_PCT * 10, artBottom: 0 })).toBe(true)
        expect(MIN_BOTTOM_MARGIN_PCT).toBeGreaterThanOrEqual(5)
    })
})

describe('the ladder always has somewhere left to go', () => {
    it('reaches text small enough for twice the blessing limit', () => {
        const last = SQUEEZE_STEPS[SQUEEZE_STEPS.length - 1]
        expect(last.text).toBeLessThanOrEqual(0.45)
        SQUEEZE_STEPS.forEach((s, i) => {
            if (!i) return
            expect(s.text).toBeLessThanOrEqual(SQUEEZE_STEPS[i - 1].text)
            expect(s.photo).toBeLessThanOrEqual(SQUEEZE_STEPS[i - 1].photo)
        })
    })
})

describe('the page measures itself again when it becomes visible or grows', () => {
    it('watches the page and its content, not only its first layout', () => {
        expect(template).toContain('new ResizeObserver')
    })
})

describe('layouts with a small fixed text box hand a long blessing to the classic page', () => {
    it('has a limit for each of them', () => {
        expect(template).toMatch(/polaroid: \d+/)
        expect(template).toMatch(/scrapbook: \d+/)
        expect(template).toMatch(/notebook: \d+/)
        expect(Number(/collage: (\d+)/.exec(template)?.[1])).toBeLessThanOrEqual(400)
    })
})
