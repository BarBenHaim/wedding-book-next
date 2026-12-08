import { describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { DEFAULT_TONE, LOOKS, TONES, choicesFor, coverBack, frontOf, lookCover, looksFor, paintingsFor, plainArt, wearCover } from '@/lib/coverLooks'
import { coverPictures, lookNamePlace, nameSize, startCover } from '@/lib/namedCover'
import { PUBLIC_EVENT_TYPES } from '@/lib/onboarding'
import { ownerWeddingView } from '@/lib/server/ownerViews'
import { coverPlan } from '@/lib/shareCardPlan'

vi.mock('@/app/fonts', () => ({ frankRuhl: { className: 'frank' }, suezOne: { className: 'suez' }, heeboDisplay: { className: 'heebo' } }))

const onDisk = url => fs.existsSync(path.join(process.cwd(), 'public', url))
const noam = { eventType: 'bar_mitzvah', celebrantName: 'נועם' }
const ART = 'https://firebasestorage.googleapis.com/v0/b/x/o/cover-look.jpg?alt=media'
const FRONT = 'https://firebasestorage.googleapis.com/v0/b/x/o/cover-front.jpg?alt=media'

describe('the cover looks', () => {
    it('offers the photo looks only with a photo', () => {
        expect(looksFor(true)).toEqual(['depth', 'arch', 'bleed', 'gold'])
        expect(looksFor(false)).toEqual(['gold', 'letters'])
    })

    it('has a colour for every event and a ready picture for every look without a photo', () => {
        for (const eventType of PUBLIC_EVENT_TYPES) expect(TONES[DEFAULT_TONE[eventType]], eventType).toBeTruthy()
        for (const look of looksFor(false)) {
            for (const tone of Object.keys(TONES)) {
                expect(onDisk(plainArt(look, tone)), plainArt(look, tone)).toBe(true)
                expect(onDisk(plainArt(look, tone).replace('.jpg', '-s.jpg'))).toBe(true)
            }
        }
    })

    it('has the pictures of the made-up books on the first screen', () => {
        for (const name of ['depth', 'depth-front', 'arch', 'bleed', 'gold']) expect(onDisk(`/covers/samples/${name}.jpg`), name).toBe(true)
    })

    it('keeps the name live text, big when short and inside the cover when long', () => {
        const cover = lookCover({ look: 'depth', tone: 'night', name: 'נועם', art: ART, front: FRONT, withPhoto: true })
        expect(cover).toMatchObject({ coverTitle: 'נועם', coverNameStyle: 'bold', coverImage: '', coverTexture: ART })
        const size = name => nameSize(name, cover.coverNameStyle, cover.coverNameMax, cover.coverNameRoom)
        expect(size('בר')).toBe(LOOKS.depth.max)
        expect(size('אלכסנדרה ובנימין')).toBeLessThan(size('נועם'))
    })

    it('stands the gold name in the middle when there is no photo', () => {
        const alone = lookCover({ look: 'gold', tone: 'cream', name: 'רות', art: plainArt('gold', 'cream') })
        const withPhoto = lookCover({ look: 'gold', tone: 'cream', name: 'רות', art: ART, withPhoto: true })
        expect(alone.coverTextY).toBe(LOOKS.gold.yAlone)
        expect(withPhoto.coverTextY).toBe(LOOKS.gold.y)
        expect(alone.coverNameMax).toBeGreaterThan(withPhoto.coverNameMax)
    })

    it('drops the front picture once another background is under it', () => {
        const cover = lookCover({ look: 'depth', tone: 'night', name: 'נועם', art: ART, front: FRONT, withPhoto: true })
        expect(frontOf(cover).src).toBe(FRONT)
        expect(coverPictures(cover)).toEqual([ART, FRONT])
        expect(frontOf({ ...cover, coverTexture: '/textures/tex1.png' })).toBeNull()
    })
})

describe('a look on a new book', () => {
    it('is written with the pictures the page sent', () => {
        const cover = startCover({}, { coverStyle: 'depth', tone: 'wine', value: noam, art: ART, front: FRONT })
        expect(cover).toMatchObject({ coverLook: 'depth', coverTone: 'wine', coverTitle: 'נועם', coverTexture: ART })
        expect(frontOf(cover).src).toBe(FRONT)
    })

    it('falls back to the classic when a photo look has no picture, keeping the photo', () => {
        const cover = startCover({}, { coverStyle: 'arch', tone: 'wine', value: noam, photoUrl: 'https://x/p.png' })
        expect(cover).toMatchObject({ coverNameStyle: 'classic', coverImage: 'https://x/p.png', coverTitle: 'נועם' })
        expect(cover.coverLook).toBeUndefined()
    })

    it('uses the ready picture without a photo, and the event colour for an unknown one', () => {
        const cover = startCover({}, { coverStyle: 'letters', tone: 'nope', value: noam })
        expect(cover.coverTexture).toBe(plainArt('letters', DEFAULT_TONE.bar_mitzvah))
    })

    it('leaves a client that brought its own design alone', () => {
        expect(startCover({}, { coverStyle: 'gold', value: noam, ownDesign: true })).toBeNull()
        expect(startCover({}, { coverStyle: 'toString', value: noam })).toBeNull()
    })

    it('reaches the owner and the link picture with its front picture', () => {
        const coverDesign = startCover({}, { coverStyle: 'depth', tone: 'night', value: noam, art: ART, front: FRONT })
        const seen = ownerWeddingView({ ...noam, coverDesign }).coverDesign
        expect(frontOf(seen).src).toBe(FRONT)
        const plan = coverPlan({ ...noam, coverDesign })
        expect(plan.background).toBe(ART)
        expect(plan.front).toMatchObject({ src: FRONT, ...LOOKS.depth.box })
    })
})

describe('a name with a tail', () => {
    const base = { size: 31, y: 22, frontTop: 30 }

    it('stands clear above the photo, and a name without one tucks into it', () => {
        const tail = lookNamePlace({ ...base, look: 'depth', name: 'איתן' })
        const flat = lookNamePlace({ ...base, look: 'depth', name: 'נועם' })
        expect(tail.baseline + 0.203 * tail.size).toBeLessThanOrEqual(30)
        expect(flat.baseline).toBeGreaterThan(30)
        expect(tail.baseline - 0.75 * tail.size).toBeGreaterThan(0) // the tallest letter stays on the cover
    })

    it('rises off the bottom edge on the arch and the full photo', () => {
        for (const look of ['arch', 'bleed']) expect(lookNamePlace({ look, name: 'ברוך', size: 21, y: 83 }).y).toBeLessThan(83)
        expect(lookNamePlace({ look: 'letters', name: 'ברוך', size: 21, y: 50 }).y).toBe(50)
    })
})

describe('the covers of the design screen', () => {
    it('have no words of their own', () => {
        const painter = fs.readFileSync(path.join(process.cwd(), 'src/lib/coverBake.js'), 'utf8')
        expect(painter).not.toMatch(/fillText|strokeText|ספר הברכות/)
    })

    it('offer paintings for the event, with their pictures in the repo', () => {
        for (const eventType of [...PUBLIC_EVENT_TYPES, 'other', undefined]) {
            for (const look of paintingsFor(eventType)) {
                expect(LOOKS[look].painting, look).toBe(true)
                expect(onDisk(plainArt(look, 'night')), look).toBe(true)
                expect(onDisk(plainArt(look, 'night').replace('.jpg', '-s.jpg')), look).toBe(true)
            }
        }
        expect(choicesFor('bar_mitzvah', false)).toEqual(['jerusalem', 'kotel', 'olive', 'gold', 'letters'])
        expect(choicesFor('birthday', true)).toEqual(['depth', 'arch', 'bleed', 'balloons', 'olive', 'bloom', 'gold'])
        // /start keeps its own shorter list
        expect(looksFor(true)).not.toContain('kotel')
    })

    it('stand the name where the title was, and lower under a photo', () => {
        const alone = lookCover({ look: 'kotel', tone: 'night', name: 'איתן', art: plainArt('kotel') })
        const under = lookCover({ look: 'kotel', tone: 'night', name: 'איתן', art: ART, withPhoto: true })
        expect(alone).toMatchObject({ coverNameStyle: 'classic', coverTitle: 'איתן', coverSubtitle: '', coverTextColor: LOOKS.kotel.color })
        expect(under.coverTextY).toBeGreaterThan(alone.coverTextY)
        expect(coverPlan({ ...noam, coverDesign: alone }).background).toBe('/covers/painted/kotel.jpg')
    })

    const older = {
        frame: '/frames/f.png', coverImage: 'https://x/old.jpg', coverImageScale: 42, coverImageFit: 'inset',
        coverTitle: 'ספר הברכות', coverSubtitle: 'בר מצווה', coverTextBg: 'rgba(255,255,255,0.8)',
        coverTexture: '/textures/tex1.png', coverAuto: { optionId: 'a' },
    }

    it('leave nothing of the cover before them, and nothing of the pages is touched', () => {
        const next = wearCover(older, lookCover({ look: 'sea', tone: 'emerald', name: 'שקד', art: plainArt('sea') }))
        expect(next).toMatchObject({ coverImage: '', coverSubtitle: '', coverTextBg: null, coverImageFit: null, coverAuto: null, coverFrame: 'none' })
        expect(next.frame).toBe('/frames/f.png')
    })

    it('spell every field out, so that a merging save really replaces them', () => {
        const withFront = wearCover(older, lookCover({ look: 'depth', tone: 'night', name: 'נועם', art: ART, front: FRONT, withPhoto: true }))
        const flat = wearCover(withFront, lookCover({ look: 'jerusalem', tone: 'night', name: 'נועם', art: plainArt('jerusalem') }))
        // what the database holds after merging the second save onto the first
        const stored = { ...withFront, ...flat }
        expect(frontOf(stored)).toBeNull()
        expect(stored.coverLook).toBe('jerusalem')
    })

    it('put the earlier cover back as it was', () => {
        const next = wearCover(older, lookCover({ look: 'depth', tone: 'night', name: 'נועם', art: ART, front: FRONT, withPhoto: true }))
        const stored = { ...next, ...coverBack(older) }
        expect(stored).toMatchObject(older)
        expect(stored).toMatchObject({ coverLook: null, coverNameStyle: null, coverFront: null, coverFrame: 'none' })
    })
})

