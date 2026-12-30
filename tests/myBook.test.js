import { describe, expect, it } from 'vitest'
import { isSafeBookId, landingOf, managePathOf } from '@/lib/myBook'

describe('sending a signed-in owner to the book link', () => {
    it('takes only the path of a manage link', () => {
        expect(managePathOf('https://app.weddingtales.co.il/manage/abcDEF123_-x')).toBe('/manage/abcDEF123_-x')
        expect(managePathOf('https://app.weddingtales.co.il/manage/abc/blessings')).toBe(null)
        expect(managePathOf('https://evil.example/login')).toBe(null)
        expect(managePathOf('not a url')).toBe(null)
    })
    it('lands only on a manage link or the list of books', () => {
        expect(landingOf({ path: '/manage/abc123' })).toBe('/manage/abc123')
        expect(landingOf({ path: '/my' })).toBe('/my')
        for (const path of [null, '', '//evil.example', 'https://evil.example/manage/x', '/wedding/x/portal', '/manage/../admin']) expect(landingOf({ path })).toBe(null)
        expect(landingOf(null)).toBe(null)
    })
    it('reads only plain book ids', () => {
        expect(isSafeBookId('4ETlgyKb9k20lohkrNo1')).toBe(true)
        for (const id of ['', 'a/b', '../x', 'x'.repeat(80), 123]) expect(isSafeBookId(id)).toBe(false)
    })
})
