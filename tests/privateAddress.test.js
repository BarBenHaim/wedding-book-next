// 23.12.2026: the address of the owner's one link is the key to the book, so no outside service may see it.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import nextConfig from '../next.config.mjs'
import { clarityScript, withoutKey } from '@/lib/privateAddress'

const HOME = 'https://app.weddingtales.co.il'

function open(path, referrer = '') {
    const added = []
    const tag = { parentNode: { insertBefore: script => added.push(script.src) } }
    const document = { referrer, createElement: () => ({}), getElementsByTagName: () => [tag] }
    const window = { location: { pathname: path, origin: HOME }, document }
    new Function('window', 'document', clarityScript('test1'))(window, document)
    return { added, window }
}

describe('Microsoft Clarity', () => {
    it.each(['/manage/secret', '/manage/secret/sign', '/arrange/secret', '/admin', '/admin/customers'])('is not loaded on %s', path => {
        const { added, window } = open(path)
        expect(added).toEqual([])
        expect(window.clarity).toBeUndefined()
    })

    it('is not loaded on a page opened from the one link', () => {
        expect(open('/b/x', `${HOME}/manage/secret`).added).toEqual([])
        expect(open('/b/x', `${HOME}/arrange/secret?from=manage`).added).toEqual([])
    })

    it.each([['/start', ''], ['/b/x', 'https://l.instagram.com/'], ['/wedding/id1/portal', `${HOME}/login`], ['/managers', ''], ['/administration', '']])('is loaded on %s as before', (path, referrer) => {
        expect(open(path, referrer).added).toEqual(['https://www.clarity.ms/tag/test1'])
    })

    it('has no other loader in the layout', () => {
        expect(readFileSync('src/app/layout.js', 'utf8')).not.toContain('clarity.ms')
    })
})

describe('the referrer', () => {
    it('carries only the site, never the address of the one link', async () => {
        const rules = await nextConfig.headers()
        for (const source of ['/manage/:path*', '/arrange/:path*']) {
            expect(rules.find(rule => rule.source === source)?.headers).toContainEqual({ key: 'Referrer-Policy', value: 'strict-origin' })
        }
    })

    it('is kept in the event log without the key', () => {
        expect(withoutKey(`${HOME}/manage/secret/sign`)).toBe(`${HOME}/manage`)
        expect(withoutKey(`${HOME}/arrange/secret?from=manage`)).toBe(`${HOME}/arrange`)
        expect(withoutKey(`${HOME}/wedding/id1/portal`)).toBe(`${HOME}/wedding/id1/portal`)
        expect(readFileSync('src/app/api/log-event/route.js', 'utf8')).toMatch(/withoutKey\(req\.headers\.get\('referer'\)/)
    })
})
