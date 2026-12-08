import { readFileSync } from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { renderShareCard } from '@/lib/shareCard'
import { allowedImage, cardPath, cardPlan, coverPlan, visualOrder } from '@/lib/shareCardPlan'
import { defaultCoverUrl } from '@/lib/defaultCovers'
import { namedCover } from '@/lib/namedCover'
import nextConfig from '../next.config.mjs'

const load = async url => readFileSync(path.join(process.cwd(), 'public', url))
const party = {
    eventType: 'birthday',
    celebrantName: 'נועם',
    coverDesign: namedCover({ eventType: 'birthday', style: 'island', name: 'נועם' }),
}

describe('visualOrder', () => {
    it('turns Hebrew around and keeps numbers and Latin readable', () => {
        expect(visualOrder('אבג')).toBe('גבא')
        expect(visualOrder('רות 80')).toBe('80 תור')
        expect(visualOrder('גל (Gal)')).toBe('(Gal) לג')
        expect(visualOrder('Dana & Tom')).toBe('Dana & Tom')
    })
})

describe('the cover on the picture', () => {
    it('is the named cover a new book gets', () => {
        const cover = coverPlan(party)
        expect(cover.background).toBe('/covers/named/island.webp')
        expect(cover.name).toMatchObject({ text: 'נועם', style: 'island' })
    })

    it('is the default art when nobody has dressed the cover', () => {
        expect(coverPlan({ eventType: 'bar_mitzvah' }).background).toBe(defaultCoverUrl('bar_mitzvah'))
    })

    it('is left out rather than drawn differently from what the owner designed', () => {
        expect(coverPlan({ coverDesign: { coverTitle: 'המשפחה', coverTexture: '/textures/tex1.png' } })).toBeNull()
        expect(coverPlan({ coverDesign: { coverTexture: 'none' } })).toBeNull()
    })

    it('only fetches our own pictures and our storage', () => {
        expect(allowedImage('/covers/named/island.webp')).toBe(true)
        expect(allowedImage('https://firebasestorage.googleapis.com/v0/b/x/o/a.jpg?alt=media')).toBe(true)
        for (const url of ['http://169.254.169.254/a.png', 'https://example.com/a.png', '//evil.test/a.png', '/api/admin/a.png', '/../a.png']) {
            expect(allowedImage(url)).toBe(false)
        }
    })
})

describe('the picture’s address and words', () => {
    it('changes when the name or the cover changes, and for a link to the book', () => {
        const first = cardPath('abc', party)
        expect(first).toMatch(/^\/api\/og\/abc\?v=[a-z0-9]+$/)
        expect(cardPath('abc', party)).toBe(first)
        expect(cardPath('abc', { ...party, celebrantName: 'רות' })).not.toBe(first)
        expect(cardPath('abc', { ...party, coverDesign: { ...party.coverDesign, coverImage: '/start-assets/glass/ariel-1.webp' } })).not.toBe(first)
        expect(cardPath('abc', party, 'read')).toMatch(/\?for=read&v=/)
    })

    it('speaks to the guest, or to the reader of the finished book', () => {
        expect(cardPlan(party)).toMatchObject({ word: 'נועם', pill: 'כתבו ברכה לספר' })
        expect(cardPlan(party, 'read').pill).toBe('לצפייה בספר')
        expect(cardPlan({})).toMatchObject({ over: '', word: 'ספר הברכות' })
    })
})

describe('renderShareCard', () => {
    const shape = async jpeg => {
        const meta = await sharp(jpeg).metadata()
        expect([meta.format, meta.width, meta.height]).toEqual(['jpeg', 1200, 630])
        expect(jpeg.length).toBeLessThan(300 * 1024) // chat apps drop heavy pictures
    }

    it('draws the card with the cover, light enough for a chat preview', async () => {
        await shape(await renderShareCard(cardPlan(party), load))
    }, 30000)

    it('still draws the name when a cover picture cannot be loaded', async () => {
        const broken = async () => {
            throw new Error('gone')
        }
        await shape(await renderShareCard(cardPlan(party), broken))
    }, 30000)

    it('has every file it reads listed for the server function', () => {
        const listed = nextConfig.outputFileTracingIncludes['src/app/api/og/[weddingId]/route']
        for (const file of listed) expect(() => readFileSync(path.join(process.cwd(), file))).not.toThrow()
        const source = readFileSync(path.join(process.cwd(), 'src/lib/shareCard.js'), 'utf8')
        for (const name of source.match(/[\w-]+\.(ttf|otf)|wide\.webp/g)) {
            expect(listed.some(file => file.endsWith(`/${name}`))).toBe(true)
        }
    })
})
