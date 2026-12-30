import { describe, expect, it } from 'vitest'
import { countLine, matchesSearch } from '@/lib/manageView'
import { isSampleToken, sampleAllowed, sampleGet, samplePost } from '@/lib/manageSample'
import { BLESSING_MAX_CHARS, blessingLimit } from '@/lib/blessingLimit'

describe('searching the blessings on the owner screen', () => {
    const entry = { name: 'דודה מיכל', text: 'מזל טוב נועמי!\nשתמיד תהיה שמח' }
    it('finds a blessing by the name or by a word', () => {
        expect(matchesSearch(entry, '')).toBe(true)
        expect(matchesSearch(entry, '  מיכל ')).toBe(true)
        expect(matchesSearch(entry, 'תהיה  שמח')).toBe(true)
        expect(matchesSearch(entry, 'כדורגל')).toBe(false)
        expect(matchesSearch({}, 'א')).toBe(false)
    })
    it('ignores Hebrew points', () => {
        expect(matchesSearch({ name: 'שָׁלוֹם', text: '' }, 'שלום')).toBe(true)
    })
    it('says how many blessings are in the book', () => {
        expect(countLine(0)).toBe('עוד אין ברכות')
        expect(countLine(1)).toBe('ברכה אחת בספר')
        expect(countLine(12)).toBe('12 ברכות בספר')
    })
})

describe('the made-up book behind /manage/sample', () => {
    it('exists on a preview and in next dev, never in production', () => {
        expect(sampleAllowed({ VERCEL_ENV: 'preview', NODE_ENV: 'production' })).toBe(true)
        expect(sampleAllowed({ NODE_ENV: 'development' })).toBe(true)
        expect(sampleAllowed({ VERCEL_ENV: 'production', NODE_ENV: 'production' })).toBe(false)
        expect(sampleAllowed({ NODE_ENV: 'production' })).toBe(false)
        expect(isSampleToken('sample', { VERCEL_ENV: 'production', NODE_ENV: 'production' })).toBe(false)
        expect(isSampleToken('other', { VERCEL_ENV: 'preview' })).toBe(false)
    })
    it('answers like the real API and saves nothing', () => {
        const list = sampleGet(new URLSearchParams(''))
        expect(list.ok).toBe(true)
        expect(list.entries.length).toBeGreaterThan(3)
        expect(samplePost({ action: 'edit', entryId: 's1', name: ' דנה ', text: 'שלום' })).toEqual({ ok: true, name: 'דנה', text: 'שלום' })
        expect(samplePost({ action: 'delete', entryId: 's2' })).toEqual({ ok: true, deleted: 's2' })
    })
})

describe('one length for every blessing', () => {
    it('is 1500 characters', () => {
        expect(BLESSING_MAX_CHARS).toBe(1500)
        expect(blessingLimit()).toBe(1500)
    })
})
