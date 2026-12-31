// src/lib/pageThemes.js — pure: the three designed page themes (25.12.2026).
//
// A theme is one occasion's whole look in two page pictures: the PHOTO page (the art with an opening cut
// out of it, drawn over the guest's photo) and the WORDS page (the same art with a calm area left for the
// blessing). The renderer already knows how to draw both: the `window` template for the photo page and the
// classic page, on the words picture, for the blessing. All a theme adds is WHERE: the photo opening and
// the text area, measured once per picture, in percent of the page so they scale to any render size.
//
// The coordinates come from the measured v1 pictures (`templates.json` of the design folder). The 2048
// pictures made for print are re-measured the same way before they replace these (see the notes in the
// design folder); the layout targets are the same, so nothing here changes with the resolution.
//
// Nothing here is applied to an existing book. A theme is picked, like any studio preset, from the design
// strip; and the occasions' default design (autoDesign.js) is untouched until the owner decides otherwise.

import { fitFactor, nameFontPercent, DEFAULT_MIN_FACTOR } from './fontFit'

const rect = (x0, y0, x1, y1) => Object.freeze({ x0, y0, x1, y1 })

export const PAGE_THEMES = Object.freeze([
    Object.freeze({
        id: 't1-jerusalem',
        label: 'ירושלים',
        eventTypes: Object.freeze(['bar_mitzvah', 'twins_bar_mitzvah']),
        files: Object.freeze({ photoOverlay: '/themes/pages/t1-jerusalem-photo.webp', blessingPage: '/themes/pages/t1-jerusalem-words.webp', coverOverlay: '/themes/pages/t1-jerusalem-cover.webp' }),
        photoWindow: rect(12.76, 22.41, 87.16, 70.89),
        textArea: rect(8, 13, 80, 60),
        cover: Object.freeze({ photoZone: rect(1.12, 0, 91.15, 58.61), titleZone: rect(28, 61, 90, 91), layout: 'below', eventLine: 'בר מצווה' }),
        colors: Object.freeze({ text: '#1F2E5A', accent: '#B8923A' }),
        paper: '#F9F2E3',
    }),
    Object.freeze({
        id: 't2-wisteria',
        label: 'ויסטריה',
        eventTypes: Object.freeze(['bat_mitzvah']),
        files: Object.freeze({ photoOverlay: '/themes/pages/t2-wisteria-photo.webp', blessingPage: '/themes/pages/t2-wisteria-words.webp', coverOverlay: '/themes/pages/t2-wisteria-cover.webp' }),
        photoWindow: rect(23.44, 23.37, 90.67, 71.85),
        // the calm area of this page is heart-shaped: the box sits where the page is calm at its middle
        textArea: rect(20, 25, 80, 72),
        cover: Object.freeze({ photoZone: rect(0, 0, 100, 58.53), titleZone: rect(12, 62, 88, 88), layout: 'below', eventLine: 'בת מצווה' }),
        colors: Object.freeze({ text: '#5B2A55', accent: '#B8923A' }),
        paper: '#FDFBF5',
    }),
    Object.freeze({
        id: 't3-blush-marble',
        label: 'שיש ורוד',
        eventTypes: Object.freeze(['wedding']),
        files: Object.freeze({ photoOverlay: '/themes/pages/t3-blush-marble-photo.webp', blessingPage: '/themes/pages/t3-blush-marble-words.webp', coverOverlay: '/themes/pages/t3-blush-marble-cover.webp' }),
        photoWindow: rect(10.05, 17.62, 90.03, 76.16),
        textArea: rect(8, 14, 78, 78),
        cover: Object.freeze({ photoZone: rect(38.84, 0, 100, 100), titleZone: rect(3, 22, 35, 76), layout: 'side', eventLine: null }),
        colors: Object.freeze({ text: '#5A3B2E', accent: '#B8923A' }),
        paper: '#FEFAF3',
    }),
    // Jerusalem, the Western Wall (31.12.2026). Offered next to t1-jerusalem, which stays the occasion's
    // default (themeForEvent takes the first match). No cover picture: the book keeps its own cover.
    Object.freeze({
        id: 'jerusalem-kotel',
        label: 'ירושלים · הכותל',
        eventTypes: Object.freeze(['bar_mitzvah', 'twins_bar_mitzvah']),
        files: Object.freeze({ photoOverlay: '/themes/pages/jerusalem-kotel-photo.webp', blessingPage: '/themes/pages/jerusalem-kotel-words.webp' }),
        photoWindow: rect(10.89, 16.94, 88.82, 69.58),
        // the wall and the city start at about 65% of the height
        textArea: rect(11, 19, 89, 62),
        cover: null,
        colors: Object.freeze({ text: '#1E2C58', accent: '#AA8032' }),
        paper: '#FBE3BC',
        // signed under the blessing, under a short gold rule
        values: Object.freeze({
            nameBelow: true, nameRuleColor: '#AA8032', nameColor: '#AA8032', nameFontKey: 'davidLibre',
            nameFontWeight: 700, nameFontSizePercent: 3, nameMarginTop: 1.2, nameMarginBottom: 0,
            fontWeight: 500, keepLastWords: true, fontSizePercent: 4.2, fontMinFactor: 0.43, textLineHeight: 1.4,
        }),
    }),
])

/** The last two words of every paragraph stay on one line, so no line holds a single word. */
export function keepLastWords(text) {
    return String(text || '').replace(/(\S)[ \t]+(?=\S+[ \t]*(?:\n|$))/g, '$1\u00A0')
}

export function themeById(id) {
    return PAGE_THEMES.find(t => t.id === id) || null
}

/** The theme made for this occasion; an occasion without one gets none (its book keeps the design it has). */
export function themeForEvent(eventType) {
    if (!eventType) return null
    return PAGE_THEMES.find(t => t.eventTypes.includes(eventType)) || null
}

/**
 * The text area as the margins a page needs to keep its content inside it, in percent of the page edge
 * (the page is square, so one percent is the same length on every side).
 */
export function textBoxPadding(area) {
    const r = v => Math.round(v * 100) / 100
    return { top: r(area.y0), right: r(100 - area.x1), bottom: r(100 - area.y1), left: r(area.x0) }
}

/**
 * The words page margins a design carries, or null when it carries none or they are unusable (the page then
 * keeps `pagePadding` on every side, exactly as every design made before page themes).
 */
export function validTextBox(box) {
    if (!box || typeof box !== 'object') return null
    const sides = ['top', 'right', 'bottom', 'left']
    if (!sides.every(k => Number.isFinite(box[k]) && box[k] >= 0 && box[k] < 100)) return null
    if (box.left + box.right >= 80 || box.top + box.bottom >= 80) return null
    return { top: box.top, right: box.right, bottom: box.bottom, left: box.left }
}

/**
 * What the themed cover says, top to bottom: the small line before the name, the name, and the occasion
 * (or whatever the owner typed as the cover's subtitle). `names` is the event's own name for itself, built
 * the way every other cover builds it; what the owner typed on the cover wins over it.
 */
export function coverText({ theme, names = '', coverTitle = '', coverSubtitle = '', locale = 'he' } = {}) {
    const typedName = String(coverTitle || '').trim()
    const typedLine = String(coverSubtitle || '').trim()
    return {
        prefix: locale === 'he' ? 'ספר הברכות של' : 'Greetings for',
        name: typedName || String(names || '').trim(),
        line: typedLine || (locale === 'he' ? theme?.cover?.eventLine || null : null),
    }
}

/**
 * The lines the name is set in. On a cover whose title sits in a narrow column beside the photo, a name of
 * two or more words goes on two lines, split at the space nearest its middle, so it can be set large; on any
 * other cover it stays on one line (namedCover.nameLines still breaks a very long one).
 */
export function coverNameLines(name, layout) {
    const text = String(name || '').trim()
    if (!text) return []
    if (layout !== 'side') return [text]
    const spaces = []
    for (let i = 0; i < text.length; i += 1) if (/\s/.test(text[i])) spaces.push(i)
    if (!spaces.length) return [text]
    const middle = text.length / 2
    let at = spaces[0]
    for (const s of spaces) if (Math.abs(s - middle) < Math.abs(at - middle)) at = s
    return [text.slice(0, at).trim(), text.slice(at + 1).trim()]
}

/**
 * Where the guest's photo is drawn on a photo page, in percent of the page: the opening, a hair larger on
 * every side so the picture tucks under the frame artwork and no paper shows between them. A design with
 * no (or an unusable) opening keeps the older window behaviour: the photo fills the whole page.
 */
const BLEED = 0.6
export function windowPhotoBox(rectLike, bleed = BLEED) {
    const r = rectLike
    const ok = r && [r.x0, r.y0, r.x1, r.y1].every(Number.isFinite) && r.x1 > r.x0 && r.y1 > r.y0
    if (!ok) return { left: 0, top: 0, width: 100, height: 100 }
    const left = Math.max(0, r.x0 - bleed)
    const top = Math.max(0, r.y0 - bleed)
    const right = Math.min(100, r.x1 + bleed)
    const bottom = Math.min(100, r.y1 + bleed)
    const round = v => Math.round(v * 100) / 100
    return { left: round(left), top: round(top), width: round(right - left), height: round(bottom - top) }
}

// The size the words page starts at. Short blessings are centred and large; longer ones shrink (fontFit.js)
// to a floor that is still readable on the printed 21 cm page (1.6% of the page height is about 9.5 pt).
const BASE_FONT_PERCENT = 3.2
const FIT_TARGET = 200
const MIN_FACTOR = 0.5

/**
 * The preset values of a theme, ready for the studio list and for applyPresetClean.
 *
 * Fonts are named by key (the browser turns a key into a class name; a server cannot store one), the same
 * way the other built-in presets do.
 */
export function themeValues(id) {
    const t = themeById(id)
    if (!t) return null
    return {
        template: 'window',
        blessingTemplate: 'classic',
        autoSplit: true,
        // 0: every blessing that comes with a photo gets a page of its own facing the photo page
        splitThreshold: 0,
        entriesPerPage: 1,
        backgroundColor: t.paper,
        backgroundUrl: t.files.blessingPage,
        windowOverlayUrl: t.files.photoOverlay,
        windowRect: { ...t.photoWindow },
        coverTheme: t.cover ? t.id : null,
        windowShowName: false,
        textBox: textBoxPadding(t.textArea),
        fontKey: 'frankRuhl',
        fontColor: t.colors.text,
        nameColor: t.colors.text,
        fontSizePercent: BASE_FONT_PERCENT,
        nameFontSizePercent: 2.4,
        nameMarginTop: 0,
        nameMarginBottom: 1.5,
        nameMaxWidth: 100,
        textAlign: 'center',
        nameAlign: 'center',
        textMaxWidth: 100,
        textMarginTop: 0,
        textLineHeight: 1.5,
        pagePadding: 4,
        fontFitTarget: FIT_TARGET,
        fontMinFactor: MIN_FACTOR,
        ...t.values,
    }
}

// ── Blessings of every length ─────────────────────────────────────────────────────────────────────
// Four samples for tests and for the sample books: a line, a paragraph, a long letter and the longest a
// blessing may be (an event's maximum is 1200 characters).
const SENTENCES = [
    'מזל טוב מכל הלב, אנחנו כל כך גאים בך ובדרך שעשית.',
    'תמיד זכרו שהכי חשוב זה לצחוק יחד ולהישאר קרובים גם כשהחיים עמוסים.',
    'מאחלים לכם שנים של אהבה, בריאות ושמחה שלא נגמרת, ושכל חלום שלכם יתגשם.',
    'היה לנו כבוד גדול להיות חלק מהיום המיוחד הזה, ואנחנו כבר מחכים לחגוג איתכם את הבא.',
    'שתמיד תהיו מוקפים באנשים שאוהבים אתכם, ושהבית שלכם יהיה מלא אור וצחוק וריח של שבת.',
]

// Short closers that fill what is left over, so that a sample ends on a whole sentence
const CLOSERS = ['אוהבים אותך!', 'שמחים בשבילכם מאוד!', 'המון אהבה ובריאות.', 'תהיו מאושרים תמיד.', 'אוהבים אתכם!', 'מזל טוב!', 'מזל!']
export const SAMPLE_SENTENCES = Object.freeze([...SENTENCES, ...CLOSERS])

function sampleOf(length) {
    let out = ''
    const room = s => (out ? out.length + 1 + s.length : s.length) <= length
    const add = s => {
        out += `${out ? ' ' : ''}${s}`
    }
    // whole sentences first, then the longest closer that still fits, until nothing fits
    for (let i = 0; room(SENTENCES[i % SENTENCES.length]); i += 1) add(SENTENCES[i % SENTENCES.length])
    const byLength = [...CLOSERS].sort((x, y) => y.length - x.length)
    for (let fit = byLength.find(room); fit; fit = byLength.find(room)) add(fit)
    // the few characters that cannot hold another closer make the length exact
    return out.padEnd(length, '!')
}

export const BLESSING_SAMPLES = Object.freeze({
    short: 'מזל טוב! אוהבים אותך!',
    medium: sampleOf(150),
    long: sampleOf(500),
    max: sampleOf(1200),
})

// ── How a blessing sits on the words page ─────────────────────────────────────────────────────────
// The page is square; everything is in percent of its edge. A Hebrew letter averages about half an em
// wide, a line of text is `textLineHeight` ems tall. This is the same arithmetic the page's own fit uses
// (fontFit.js), asked once, ahead of time, so a theme whose box cannot hold a blessing of the longest
// length at a readable size fails a test instead of a printed book.
const EM_WIDTH = 0.5

export function estimateBlessing({ themeId, text, hasPhoto = false, name = 'דנה כהן' }) {
    const t = themeById(themeId)
    if (!t) throw new Error(`unknown theme ${themeId}`)
    const v = themeValues(themeId)
    const len = String(text || '').length
    // The words page never carries the photo (the photo has its own page), so the photo does not change the
    // size; `hasPhoto` only says that this blessing came with one.
    const factor = fitFactor(len, v.fontFitTarget, v.fontMinFactor ?? DEFAULT_MIN_FACTOR)
    const fontPercent = v.fontSizePercent * factor
    const boxWidth = t.textArea.x1 - t.textArea.x0
    const boxHeight = t.textArea.y1 - t.textArea.y0
    const perLine = Math.max(1, Math.floor(boxWidth / (fontPercent * EM_WIDTH)))
    const lines = Math.max(1, Math.ceil(len / perLine))
    const nameHeight = name ? nameFontPercent(v) * 1.3 + (v.nameMarginTop || 0) + (v.nameMarginBottom || 0) : 0
    const heightPct = lines * fontPercent * v.textLineHeight + nameHeight
    return {
        themeId, hasPhoto, length: len, fontPercent: Math.round(fontPercent * 100) / 100, lines, perLine,
        heightPct: Math.round(heightPct * 100) / 100, boxHeightPct: Math.round(boxHeight * 100) / 100,
        fits: heightPct <= boxHeight + 0.01,
    }
}

export default { PAGE_THEMES, themeById, themeForEvent, themeValues, textBoxPadding, validTextBox, windowPhotoBox, coverText, estimateBlessing, BLESSING_SAMPLES }
