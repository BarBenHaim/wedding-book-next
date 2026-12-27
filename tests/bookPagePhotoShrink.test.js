// A long blessing was printed over its photo: the flex column shrank the photo's box but not the
// photo, so the page looked as if it fit and the squeeze ladder never ran. Layout cannot be
// measured in these tests, so this pins the one rule that keeps the measurement honest.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('the classic book page', () => {
    it('never lets the flex column squeeze the photo box', () => {
        const source = readFileSync(new URL('../src/components/BookPageTemplate/BookPageTemplate.jsx', import.meta.url), 'utf8')
        const photo = source.slice(source.indexOf('{hasImage && (() => {'), source.indexOf('{hasText && ('))
        expect(photo).toMatch(/flexShrink: 0/)
    })
})
