import { describe, it, expect, vi } from 'vitest'

const font = name => ({ className: `cls-${name}` })
vi.mock('@/app/fonts', () => ({
    notoHebrew: font('noto'), frankRuhl: font('frank'), heebo: font('heebo'), gveretLevin: font('gveret'),
    playpenSansHebrew: font('playpen'), wtSofer: font('sofer'), wtYad: font('yad'),
}))

const { BLESSING_FONTS, withDefaultFont } = await import('@/lib/blessingFonts')

describe('the fonts a book owner can choose for the blessings', () => {
    it('offers the handwriting font first, then the others the app already has', () => {
        expect(BLESSING_FONTS[0]).toMatchObject({ label: 'כתב יד', font: { className: 'cls-yad' } })
        expect(BLESSING_FONTS.map(f => f.font.className).sort()).toEqual(
            ['cls-frank', 'cls-gveret', 'cls-heebo', 'cls-noto', 'cls-playpen', 'cls-sofer', 'cls-yad'],
        )
    })
})

describe('the font a page uses when nobody chose one', () => {
    it('is the handwriting font, for an empty or missing choice', () => {
        expect(withDefaultFont({ fontColor: '#000' })).toEqual({ fontColor: '#000', fontClass: 'cls-yad' })
        expect(withDefaultFont({ fontClass: null }).fontClass).toBe('cls-yad')
    })
    it('never replaces a stored choice, a pinned plain face included', () => {
        for (const fontClass of ['cls-frank', '__className_oldhash', 'wt-plain-face']) {
            const style = { fontClass }
            expect(withDefaultFont(style)).toBe(style)
        }
    })
    it('leaves an English book as it was', () => {
        const style = { locale: 'en' }
        expect(withDefaultFont(style)).toBe(style)
    })
    it('does not write into the design it was given', () => {
        const style = { fontClass: null }
        withDefaultFont(style)
        expect(style.fontClass).toBeNull()
    })
})
