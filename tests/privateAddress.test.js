// 23.12.2026: the address of the owner's one link is the key to the book, so no outside service may see it.
import { readFileSync, readdirSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import nextConfig from '../next.config.mjs'
import { claritySeesThisPage, clarityScript, openPath, withoutKey } from '@/lib/privateAddress'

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

// Moving inside the app keeps a recording that has already started, and the admin shows the links of customers.
describe('the way into the admin', () => {
    const go = (path, options) => {
        const location = { assign: vi.fn(), replace: vi.fn() }
        const router = { push: vi.fn(), replace: vi.fn() }
        vi.stubGlobal('window', { location })
        openPath(router, path, options)
        return Object.entries({ assign: location.assign, reload: location.replace, push: router.push, replace: router.replace })
            .filter(([, fn]) => fn.mock.calls.length).map(([name, fn]) => [name, fn.mock.calls[0][0]])
    }
    afterEach(() => vi.unstubAllGlobals())

    it('is a full page load', () => {
        for (const path of ['/admin', '/admin/customers', '/admin?x=1']) {
            expect(go(path)).toEqual([['assign', path]])
            expect(go(path, { replace: true })).toEqual([['reload', path]])
        }
    })

    it('is as before for every other page', () => {
        for (const path of ['/my', '/wedding/w1/portal', '/administration']) {
            expect(go(path)).toEqual([['push', path]])
            expect(go(path, { replace: true })).toEqual([['replace', path]])
        }
    })

    it('has no other door: nothing outside the admin moves to it, or to where a sign-in leads, by the router', () => {
        const files = ['src/app', 'src/components'].flatMap(dir => readdirSync(dir, { recursive: true, withFileTypes: true })
            .filter(entry => entry.isFile() && /\.jsx?$/.test(entry.name))
            .map(entry => `${entry.parentPath ?? entry.path}/${entry.name}`.replaceAll('\\', '/')))
            .filter(file => !/^src\/app\/(admin|api)\//.test(file))
        expect(files.length).toBeGreaterThan(50)
        for (const file of files) {
            const text = readFileSync(file, 'utf8')
            expect(text, file).not.toMatch(/router\.(push|replace)\(\s*['"`]\/admin/)
            expect(text, file).not.toMatch(/<Link[^>]*href=\{?['"`]\/admin/)
            if (/afterSignIn\(/.test(text)) expect(text, file).not.toMatch(/router\.(push|replace)\(path\)/)
        }
    })

    it('is caught by the admin itself when somebody still got in with a recording running', () => {
        const page = src => ({ querySelector: selector => (selector === 'script[src*="clarity.ms"]' && src ? {} : null) })
        expect(claritySeesThisPage(page(true))).toBe(true)
        expect(claritySeesThisPage(page(false))).toBe(false)
        expect(readFileSync('src/app/admin/ui/Shell.jsx', 'utf8')).toMatch(/claritySeesThisPage\(document\)\) window\.location\.reload\(\)/)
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
