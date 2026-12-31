import { describe, it, expect } from 'vitest'
import { existsSync } from 'fs'
import {
    PAGE_THEMES, themeById, themeForEvent, themeValues, textBoxPadding, estimateBlessing, BLESSING_SAMPLES, SAMPLE_SENTENCES, windowPhotoBox, validTextBox, coverText, coverNameLines,
} from '@/lib/pageThemes'
import { applyPresetClean, CANONICAL_STYLE_DEFAULTS } from '@/lib/bookDesignSchema'
import { expandBookPages } from '@/lib/bookPages'

const IDS = ['t1-jerusalem', 't2-wisteria', 't3-blush-marble', 'jerusalem-kotel']

describe('the page themes', () => {
    it('are the ones Bar picked, one default per occasion', () => {
        expect(PAGE_THEMES.map(t => t.id)).toEqual(IDS)
        expect(themeForEvent('bar_mitzvah').id).toBe('t1-jerusalem')
        expect(themeForEvent('twins_bar_mitzvah').id).toBe('t1-jerusalem')
        expect(themeForEvent('bat_mitzvah').id).toBe('t2-wisteria')
        expect(themeForEvent('wedding').id).toBe('t3-blush-marble')
        // an occasion without a theme gets none: the book keeps the house design it already has
        for (const other of ['birthday', 'poker', undefined, null]) expect(themeForEvent(other)).toBe(null)
        expect(themeById('nope')).toBe(null)
    })

    it('keeps every rectangle inside the page, in percent, so it scales to any render size', () => {
        for (const t of PAGE_THEMES) {
            for (const r of [t.photoWindow, t.textArea]) {
                expect(r.x0, t.id).toBeGreaterThanOrEqual(0)
                expect(r.y0, t.id).toBeGreaterThanOrEqual(0)
                expect(r.x1, t.id).toBeLessThanOrEqual(100)
                expect(r.y1, t.id).toBeLessThanOrEqual(100)
                expect(r.x1, t.id).toBeGreaterThan(r.x0 + 20)
                expect(r.y1, t.id).toBeGreaterThan(r.y0 + 20)
            }
        }
    })

    it('uses real files for every picture it names', () => {
        for (const t of PAGE_THEMES) {
            for (const url of [t.files.photoOverlay, t.files.blessingPage, ...(t.cover ? [t.files.coverOverlay] : [])]) expect(existsSync(`public${url}`), `${t.id} ${url}`).toBe(true)
        }
    })

    it('turns into a full book design: the window page for the photo, a calm page for the words', () => {
        for (const t of PAGE_THEMES) {
            const design = applyPresetClean(themeValues(t.id))
            for (const k of Object.keys(CANONICAL_STYLE_DEFAULTS)) expect(design, `${t.id}.${k}`).toHaveProperty(k)
            expect(design.template, t.id).toBe('window')
            expect(design.blessingTemplate, t.id).toBe('classic')
            expect(design.windowOverlayUrl, t.id).toBe(t.files.photoOverlay)
            expect(design.backgroundUrl, t.id).toBe(t.files.blessingPage)
            expect(design.windowRect, t.id).toEqual(t.photoWindow)
            expect(design.coverTheme, t.id).toBe(t.cover ? t.id : null)
            expect(design.fontColor, t.id).toBe(t.colors.text)
            // every blessing that comes with a photo gets its own page facing the photo page
            expect(design.autoSplit, t.id).toBe(true)
            expect(design.splitThreshold, t.id).toBe(0)
            // a font class is a build-time name; a design must never store one
            expect(design.fontClass ?? null, t.id).toBe(null)
        }
    })

    it('a book in a theme turns each blessing with a photo into a photo page and a words page', () => {
        const design = applyPresetClean(themeValues('t1-jerusalem'))
        const pages = expandBookPages(
            [
                { id: 'a', name: 'דנה', text: 'מזל טוב', imageUrl: 'https://x/a.jpg' },
                { id: 'b', name: 'רן', text: 'ברכה בלי תמונה' },
            ],
            { autoSplit: design.autoSplit, splitThreshold: design.splitThreshold },
        )
        const kinds = pages.map(p => p._split || (p.imageUrl ? 'both' : 'text'))
        expect(kinds.slice(0, 2)).toEqual(['text', 'photo'])
        expect(kinds).toContain('text')
        expect(kinds).not.toContain('both')
    })
})

describe('the words page box', () => {
    it('turns the measured text area into page margins, left and right included', () => {
        const pad = textBoxPadding({ x0: 9.38, y0: 17.19, x1: 78.12, y1: 65.62 })
        expect(pad.left).toBeCloseTo(9.38, 2)
        expect(pad.right).toBeCloseTo(21.88, 2)
        expect(pad.top).toBeCloseTo(17.19, 2)
        expect(pad.bottom).toBeCloseTo(34.38, 2)
    })
})

describe('blessings of every length on the words page', () => {
    const LENGTHS = ['short', 'medium', 'long', 'max']

    it('has four sample blessings, from a line to the longest an event allows', () => {
        expect(LENGTHS.map(k => BLESSING_SAMPLES[k].length)).toEqual([...LENGTHS.map(k => BLESSING_SAMPLES[k].length)].sort((a, b) => a - b))
        expect(BLESSING_SAMPLES.short.length).toBeLessThan(40)
        expect(BLESSING_SAMPLES.max.length).toBe(1200)
    })

    for (const id of IDS) {
        for (const kind of LENGTHS) {
            for (const hasPhoto of [false, true]) {
                it(`${id}: a ${kind} blessing ${hasPhoto ? 'next to a photo page' : 'with no photo'} fits its box and stays readable`, () => {
                    const r = estimateBlessing({ themeId: id, text: BLESSING_SAMPLES[kind], hasPhoto })
                    expect(r.fits, JSON.stringify(r)).toBe(true)
                    // readable: never below ~9.5pt on a 21 cm page (1.6% of the page height)
                    expect(r.fontPercent, JSON.stringify(r)).toBeGreaterThanOrEqual(1.6)
                    // never past the box: the estimated block is inside the area the art leaves free
                    expect(r.heightPct, JSON.stringify(r)).toBeLessThanOrEqual(r.boxHeightPct + 0.01)
                })
            }
        }
    }

    it('a short blessing is big, and the longer it gets the smaller it gets (never bigger)', () => {
        for (const id of IDS) {
            const sizes = LENGTHS.map(k => estimateBlessing({ themeId: id, text: BLESSING_SAMPLES[k], hasPhoto: true }).fontPercent)
            for (let i = 1; i < sizes.length; i += 1) expect(sizes[i], `${id} ${LENGTHS[i]}`).toBeLessThanOrEqual(sizes[i - 1])
            expect(sizes[0], id).toBeGreaterThanOrEqual(3)
        }
    })
})

describe('the photo under the opening', () => {
    it('sits in the opening, a hair larger so no paper shows between the photo and the frame', () => {
        const box = windowPhotoBox({ x0: 14.75, y0: 20.31, x1: 85.25, y1: 72.75 })
        expect(box.left).toBeCloseTo(14.75 - 0.6, 2)
        expect(box.top).toBeCloseTo(20.31 - 0.6, 2)
        expect(box.width).toBeCloseTo(70.5 + 1.2, 2)
        expect(box.height).toBeCloseTo(52.44 + 1.2, 2)
    })

    it('is the whole page when the design has no opening rectangle (every older window design)', () => {
        for (const bad of [null, undefined, {}, { x0: 10, y0: 10, x1: 10, y1: 50 }, { x0: 'a' }]) {
            expect(windowPhotoBox(bad)).toEqual({ left: 0, top: 0, width: 100, height: 100 })
        }
    })

    it('never leaves the page', () => {
        const box = windowPhotoBox({ x0: 0, y0: 0, x1: 100, y1: 100 })
        expect(box.left).toBe(0)
        expect(box.top).toBe(0)
        expect(box.width).toBe(100)
        expect(box.height).toBe(100)
    })
})

describe('the margins a page reads from its design', () => {
    it('are the design\'s own margins when they make sense, and nothing otherwise', () => {
        expect(validTextBox({ top: 17, right: 22, bottom: 34, left: 9 })).toEqual({ top: 17, right: 22, bottom: 34, left: 9 })
        for (const bad of [null, undefined, 5, {}, { top: 1, right: 1, bottom: 1 }, { top: 'a', right: 1, bottom: 1, left: 1 },
            { top: -1, right: 1, bottom: 1, left: 1 }, { top: 10, right: 50, bottom: 10, left: 40 }, { top: 40, right: 5, bottom: 45, left: 5 }]) {
            expect(validTextBox(bad)).toBe(null)
        }
    })

    it('every theme\'s text area gives usable margins', () => {
        for (const t of PAGE_THEMES) expect(validTextBox(textBoxPadding(t.textArea)), t.id).not.toBe(null)
    })
})

describe('the cover of a theme', () => {
    it('has its photo zone and title zone inside the cover, with the title clear of the photo', () => {
        for (const t of PAGE_THEMES.filter(x => x.cover)) {
            for (const r of [t.cover.photoZone, t.cover.titleZone]) {
                expect(r.x0, t.id).toBeGreaterThanOrEqual(0)
                expect(r.y0, t.id).toBeGreaterThanOrEqual(0)
                expect(r.x1, t.id).toBeLessThanOrEqual(100)
                expect(r.y1, t.id).toBeLessThanOrEqual(100)
            }
            const p = t.cover.photoZone
            const z = t.cover.titleZone
            if (t.cover.layout === 'below') expect(z.y0, t.id).toBeGreaterThanOrEqual(p.y1)
            else expect(z.x1, t.id).toBeLessThanOrEqual(p.x0)
        }
    })

    it('reads "ספר הברכות של", the name and the occasion, in that order', () => {
        const t = themeById('t1-jerusalem')
        expect(coverText({ theme: t, names: 'אליה' })).toEqual({ prefix: 'ספר הברכות של', name: 'אליה', line: 'בר מצווה' })
        const w = themeById('t3-blush-marble')
        expect(coverText({ theme: w, names: 'יעל ודניאל' })).toEqual({ prefix: 'ספר הברכות של', name: 'יעל ודניאל', line: null })
    })

    it('uses what the owner typed on the cover instead of the defaults', () => {
        const t = themeById('t2-wisteria')
        const text = coverText({ theme: t, names: 'מיה', coverTitle: 'מיה ואחותה', coverSubtitle: 'לכבוד היום הגדול' })
        expect(text.name).toBe('מיה ואחותה')
        expect(text.line).toBe('לכבוד היום הגדול')
        expect(coverText({ theme: t, names: 'מיה', coverTitle: '  ' }).name).toBe('מיה')
    })

    it('has a name, even when the event has none yet', () => {
        const t = themeById('t1-jerusalem')
        expect(coverText({ theme: t, names: '' }).name).toBe('')
        expect(coverText({ theme: t }).prefix).toBe('ספר הברכות של')
    })
})

describe('the name on a side cover', () => {
    it('puts a two-word name on two lines, so it can be set large in a narrow column', () => {
        expect(coverNameLines('יעל ודניאל', 'side')).toEqual(['יעל', 'ודניאל'])
    })

    it('splits a longer name at the space nearest its middle', () => {
        expect(coverNameLines('שקד ודור כהן', 'side')).toEqual(['שקד ודור', 'כהן'])
        expect(coverNameLines('Dana & Tom', 'side')).toEqual(['Dana', '& Tom'])
    })

    it('keeps a one-word name, an empty name and every name on a cover with the title below on one line', () => {
        expect(coverNameLines('אליה', 'side')).toEqual(['אליה'])
        expect(coverNameLines('', 'side')).toEqual([])
        expect(coverNameLines('יעל ודניאל', 'below')).toEqual(['יעל ודניאל'])
    })
})

describe('the blessing samples', () => {
    it('end on a whole sentence, never in the middle of one, at exactly the length asked for', () => {
        for (const [kind, text] of Object.entries(BLESSING_SAMPLES)) {
            const last = text.split(/(?<=[.!])\s+/).pop()
            // the last sentence is one of ours in full, followed by at most a few "!" that make up the exact length
            const whole = SAMPLE_SENTENCES.some(s => last.startsWith(s) && /^!{0,8}$/.test(last.slice(s.length)))
            expect(whole, `${kind}: ${last}`).toBe(true)
        }
        expect(BLESSING_SAMPLES.short.length).toBe(21)
        expect(BLESSING_SAMPLES.max.length).toBe(1200)
    })
})
