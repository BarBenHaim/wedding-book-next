import { describe, it, expect, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { COVER_STYLES, ISLAND, coverName, nameSize, islandBaseline, namedCover, startCover, nameLines } from '@/lib/namedCover'
import { PUBLIC_EVENT_TYPES } from '@/lib/onboarding'
import { adoptSurfaceKeepCover } from '@/lib/presetFilters'
import { ownerWeddingView } from '@/lib/server/ownerViews'
import { coverBefore, coverPickUpdate, coverUndoUpdate } from '@/lib/ownerLook'

vi.mock('@/app/fonts', () => ({ frankRuhl: { className: 'frank' }, suezOne: { className: 'suez' }, heeboDisplay: { className: 'heebo' } }))

const onDisk = url => fs.existsSync(path.join(process.cwd(), 'public', url))

describe('the name as printed', () => {
    it('joins a couple the Hebrew way, or with & for other letters', () => {
        expect(coverName({ eventType: 'wedding', brideName: ' שקד ', groomName: 'דור' })).toBe('שקד ודור')
        expect(coverName({ eventType: 'wedding', brideName: 'Dana', groomName: 'Tom' })).toBe('Dana & Tom')
        expect(coverName({ eventType: 'wedding', brideName: 'שקד', groomName: '' })).toBe('שקד')
        expect(coverName({ eventType: 'bar_mitzvah', celebrantName: ' נועם ' })).toBe('נועם')
    })

    it('shrinks as the name gets longer, and never below readable', () => {
        for (const style of COVER_STYLES) {
            expect(nameSize('נועם', style)).toBeGreaterThanOrEqual(nameSize('אלכסנדרה מרים', style))
            expect(nameSize('א'.repeat(80), style)).toBe(4)
        }
        expect(nameSize('רות', 'island')).toBe(ISLAND.max)
        expect(nameSize('רות', 'classic', 9)).toBe(9)
    })

    it('keeps a long couple inside the wedding pergola, and breaks a very long name in two', () => {
        const wedding = namedCover({ eventType: 'wedding', style: 'classic', name: 'א' })
        const pair = 'Alexandra & Benjamin'
        expect(nameSize(pair, 'classic', wedding.coverNameMax, wedding.coverNameRoom)).toBeLessThan(nameSize(pair, 'classic'))
        expect(nameLines(pair)).toBe(1)
        expect(nameLines('שם ארוך מאוד של ארבעים תווים בדיוק כאן')).toBe(2)
        expect(nameLines('א'.repeat(40))).toBe(1)
    })

    it('lifts a name with a tailed letter off the tree', () => {
        expect(islandBaseline('ברק')).toBeLessThan(islandBaseline('רות'))
    })
})

describe('the cover fields of a new book', () => {
    it('has art on disk for every event the start page offers, in both styles', () => {
        for (const eventType of PUBLIC_EVENT_TYPES) {
            for (const style of COVER_STYLES) {
                const cover = namedCover({ eventType, style, name: 'נועם' })
                expect(cover.coverTitle).toBe('נועם')
                expect(onDisk(cover.coverTexture), cover.coverTexture).toBe(true)
            }
        }
        expect(onDisk(ISLAND.front)).toBe(true)
        expect(namedCover({ eventType: 'brit', style: 'classic', name: 'א' })).toBeNull()
    })

    it('puts a photo on the classic cover only, and holds it there in print', () => {
        const cover = namedCover({ eventType: 'birthday', style: 'island', name: 'רות', photoUrl: 'https://x/p.png' })
        expect(cover.coverNameStyle).toBe('classic')
        expect(cover.coverImage).toBe('https://x/p.png')
        expect(cover.coverImageFit).toBe('inset')
        expect(cover.coverImageY).toBeGreaterThan(cover.coverTextY)
    })

    it('survives switching the book design later', () => {
        const cover = namedCover({ eventType: 'wedding', style: 'classic', name: 'שקד ודור', photoUrl: 'https://x/p.png' })
        const after = adoptSurfaceKeepCover(cover, { backgroundUrl: '/b.webp', coverTexture: '/other.webp', coverFontSizePercent: 8 })
        for (const [key, value] of Object.entries(cover)) expect(after[key], key).toEqual(value)
    })
})

describe('the cover template prints the name', () => {
    const render = async (style, size = 400) => {
        const { renderToStaticMarkup } = await import('react-dom/server')
        const React = (await import('react')).default
        globalThis.React = React
        const { default: BookCoverTemplate } = await import('@/components/BookCoverTemplate/BookCoverTemplate')
        return renderToStaticMarkup(React.createElement(BookCoverTemplate, { styleSettings: style, scaledWidth: size, scaledHeight: size, fillImage: true }))
    }

    it('lays the island over the name, and drops it when the owner changes the background', async () => {
        const cover = namedCover({ eventType: 'birthday', style: 'island', name: 'רות' })
        const html = await render(cover)
        expect(html).toContain('רות')
        expect(html).toContain('suez')
        expect(html).toContain(ISLAND.front)
        expect(await render({ ...cover, coverTexture: '/textures/tex1.png' })).not.toContain(ISLAND.front)
    })

    it('keeps the photo small under the name in a print export', async () => {
        const html = await render(namedCover({ eventType: 'bar_mitzvah', style: 'classic', name: 'נועם', photoUrl: 'https://x/p.png' }))
        expect(html).toContain('max-width:80%')
        expect(html).not.toContain('object-fit:cover')
    })

    it('fills the page again once the name is taken off the cover', async () => {
        const cover = namedCover({ eventType: 'bar_mitzvah', style: 'classic', name: 'נועם', photoUrl: 'https://x/p.png' })
        expect(await render({ ...cover, coverTitle: '' })).toContain('object-fit:cover')
    })

    it('leaves a cover without a name style exactly as it was', async () => {
        const html = await render({ coverTitle: 'ספר של דנה', coverImage: 'https://x/p.png' })
        expect(html).toContain('object-fit:cover')
        expect(html).not.toContain('frank')
        expect(html).not.toContain('suez')
    })
})

describe("what the start page's choice does to a new book", () => {
    const value = { eventType: 'birthday', celebrantName: 'רות' }
    const studio = { coverTexture: 'https://x/studio-default.webp', frameId: 'gold' }

    it('puts the named art over the studio default, and keeps the rest', () => {
        const cover = startCover(studio, { coverStyle: 'classic', value })
        expect(cover.coverTexture).toBe('/covers/named/birthday.webp')
        expect(cover.coverTitle).toBe('רות')
        expect(cover.frameId).toBe('gold')
    })

    it('leaves the cover to others when the client sends its own design or no choice', () => {
        expect(startCover(studio, { coverStyle: 'classic', value, ownDesign: true })).toBeNull()
        expect(startCover(studio, { value })).toBeNull()
        expect(startCover(studio, { coverStyle: 'neon', value })).toBeNull()
        expect(startCover(studio, { coverStyle: 'classic', value: { eventType: 'brit' } })).toBeNull()
    })
})

describe("the owner's screen", () => {
    const cover = namedCover({ eventType: 'bar_mitzvah', style: 'classic', name: 'נועם', photoUrl: 'https://x/p.png' })

    it('gets every field it takes to draw the named cover', () => {
        expect(ownerWeddingView({ coverDesign: cover }).coverDesign).toEqual(cover)
    })

    it('puts the photo back under the name after a picked look is undone', () => {
        const seen = ownerWeddingView({ coverDesign: cover }).coverDesign
        const before = coverBefore(seen)
        const picked = coverPickUpdate({ url: 'https://x/look.jpg', optionId: 'a', before }).set
        const undo = coverUndoUpdate(before)
        const doc = { ...cover }
        for (const [key, v] of Object.entries(picked)) doc[key.replace('coverDesign.', '')] = v
        for (const [key, v] of Object.entries(undo.set)) doc[key.replace('coverDesign.', '')] = v
        for (const key of undo.remove) delete doc[key.replace('coverDesign.', '')]
        expect(doc).toEqual(cover)
    })
})
