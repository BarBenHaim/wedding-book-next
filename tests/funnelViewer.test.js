import { describe, expect, it } from 'vitest'
import { readFileSync } from 'fs'

// The pages are reversed for a Hebrew book, so the next page in reading order is flipPrev.
describe('the arrows under the book in the viewer', () => {
    const src = readFileSync('src/app/wedding/[weddingId]/viewer/page.js', 'utf8')
    const label = call => src.match(new RegExp(`pageFlip\\(\\)\\.${call}\\(\\)\\}\\s+aria-label='([^']+)'`))?.[1]
    it('names each button after what it does', () => {
        expect(label('flipPrev')).toBe('הבא')
        expect(label('flipNext')).toBe('הקודם')
    })
})
