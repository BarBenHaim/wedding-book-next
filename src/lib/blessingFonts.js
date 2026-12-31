import { heebo, frankRuhl, notoHebrew, gveretLevin, playpenSansHebrew, wtSofer, wtYad } from '@/app/fonts'

// The fonts offered for a book's blessing text, in the order the owner sees them.
export const BLESSING_FONTS = [
    { font: wtYad, label: 'כתב יד' },
    { font: wtSofer, label: 'סופר' },
    { font: gveretLevin, label: 'גברת לוין' },
    { font: playpenSansHebrew, label: 'Playpen' },
    { font: frankRuhl, label: 'Frank Ruhl' },
    { font: notoHebrew, label: 'Noto' },
    { font: heebo, label: 'Heebo' },
]

// A Hebrew book whose design names no font is written in the first one. Applied when a page is drawn
// and never saved: a font written into the design would detach the book from its studio preset.
export function withDefaultFont(style) {
    if (style?.fontClass || style?.locale === 'en') return style
    return { ...style, fontClass: BLESSING_FONTS[0].font.className }
}
