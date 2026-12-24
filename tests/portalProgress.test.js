import { describe, it, expect } from 'vitest'
import { realEntries, shareDone, designDone } from '@/lib/portalProgress'
import { previewName } from '@/lib/previewName'

describe('what the personal area counts as a blessing', () => {
    it('leaves out an entry the system seeded, so the count and the lists are the guests\' own', () => {
        const list = [{ id: 'a', seeded: true }, { id: 'b' }, { id: 'c', name: 'x' }]
        expect(realEntries(list).map(e => e.id)).toEqual(['b', 'c'])
        expect(realEntries(null)).toEqual([])
    })
})

describe('the step "send the link to the guests"', () => {
    it('is not done by a seeded welcome entry or one blessing', () => {
        expect(shareDone({}, [{ seeded: true }])).toBe(false)
        expect(shareDone({}, [{ seeded: true }, { name: 'owner test' }])).toBe(false)
        expect(shareDone({}, [])).toBe(false)
    })
    it('is done by a real share (the stamp) or by blessings from other people', () => {
        expect(shareDone({ linkSharedAt: { seconds: 1 } }, [])).toBe(true)
        expect(shareDone({}, [{ name: 'a' }, { name: 'b' }])).toBe(true)
    })
})

describe('the step "choose a design and a cover"', () => {
    it('is one step, done by a cover from /start or one made from a photo', () => {
        expect(designDone({}, '')).toBe(false)
        expect(designDone({}, '/covers/x.jpg')).toBe(true)
        expect(designDone({ coverDesign: { coverAuto: true } }, '')).toBe(true)
    })
})

describe('the name on a design thumbnail', () => {
    it('is the event\'s own name, not a wedding couple', () => {
        expect(previewName({ celebrantNameHe: 'נועם' })).toBe('נועם')
        expect(previewName({ celebrantName: 'Noam' })).toBe('Noam')
        expect(previewName({ brideNameHe: 'דנה', groomNameHe: 'רון' })).toBe('דנה ורון')
    })
    it('falls back to a plain word and never to Yael and Yoav', () => {
        expect(previewName({})).toBe('שם האירוע')
        expect(previewName(null)).toBe('שם האירוע')
    })
})
