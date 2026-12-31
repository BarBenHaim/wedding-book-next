import { describe, it, expect, vi } from 'vitest'

const font = name => ({ className: `cls-${name}` })
vi.mock('@/app/fonts', () => ({
    notoHebrew: font('noto'), frankRuhl: font('frank'), heebo: font('heebo'), gveretLevin: font('gveret'),
    playpenSansHebrew: font('playpen'), wtSofer: font('sofer'), wtYad: font('yad'),
}))

const { BLESSING_FONTS } = await import('@/lib/blessingFonts')

describe('the fonts a book owner can choose for the blessings', () => {
    it('offers the handwriting font first, then the others the app already has', () => {
        expect(BLESSING_FONTS[0]).toMatchObject({ label: 'כתב יד', font: { className: 'cls-yad' } })
        expect(BLESSING_FONTS.map(f => f.font.className).sort()).toEqual(
            ['cls-frank', 'cls-gveret', 'cls-heebo', 'cls-noto', 'cls-playpen', 'cls-sofer', 'cls-yad'],
        )
    })
})
