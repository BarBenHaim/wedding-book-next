import { describe, it, expect } from 'vitest'
import { removedEntries } from '@/lib/manageLinks'

const gone = (id, at, extra = {}) => ({ id, name: id, text: 'ברכה', deletedVia: 'manage-link', deletedAt: at, ...extra })

describe('what the owner took out and can still put back', () => {
    it('lists it newest first, in the shape the screen reads', () => {
        const list = removedEntries([gone('a', 10), gone('b', 30), gone('c', 20)])
        expect(list.map(e => e.id)).toEqual(['b', 'c', 'a'])
        expect(list[0]).toMatchObject({ name: 'b', text: 'ברכה', imageUrl: null })
        expect(list[0]).not.toHaveProperty('deletedAt')
    })
    it('leaves out what someone else removed', () => {
        expect(removedEntries([gone('a', 1, { deletedVia: 'admin' }), { id: 'b', text: 'x' }])).toEqual([])
    })
    it('shows the photo the book would show', () => {
        const [entry] = removedEntries([gone('a', 1, { imageUrl: 'https://x/guest.jpg', imageUrlOverride: 'https://x/swap.jpg' })])
        expect(entry.imageUrl).toBe('https://x/swap.jpg')
    })
})
