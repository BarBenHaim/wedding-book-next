// Measuring the free start page: which ad a book came from (utm_*) and the Meta pixel.
import { readFileSync } from 'node:fs'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { PIXEL_ID, rememberUtm, recallUtm, utmFields, startPixel, trackBookOpened } from '@/lib/startMeasure'
// At the top, not inside a test: loading the route takes longer than one test is given.
import { POST } from '@/app/api/onboarding/create-event/route'

const saved = vi.hoisted(() => [])
vi.mock('@/lib/firebaseAdmin', () => {
    const none = { get: async () => ({ docs: [], size: 0, empty: true, exists: false }) }
    return {
        adminAuth: { verifyIdToken: async () => ({ uid: 'u1', email: 'owner@example.com' }) },
        adminStorage: {},
        adminDb: {
            collection: name => ({
                where: () => ({ ...none, limit: () => none }),
                doc: () => ({
                    ...none,
                    id: 'w1',
                    set: async d => { if (name === 'weddings') saved.push(d) },
                    collection: () => ({ add: async () => {} }),
                }),
            }),
        },
    }
})

function fakeWindow({ host = 'app.weddingtales.co.il', search = '', referrer = '', webview = false, blockStorage = false } = {}) {
    const store = new Map()
    const scripts = []
    const refuse = () => { throw new Error('storage blocked') }
    const win = {
        scripts,
        location: { hostname: host, origin: `https://${host}`, search },
        document: { referrer, createElement: () => ({}), head: { appendChild: s => scripts.push(s) } },
        sessionStorage: blockStorage
            ? { getItem: refuse, setItem: refuse }
            : { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => { store.set(k, String(v)) } },
    }
    if (webview) win.ReactNativeWebView = {}
    return win
}
const calls = win => win.fbq.queue.map(args => [...args])
const events = win => calls(win).filter(c => c[0] === 'track').map(c => c[1])

const AD = '?utm_source=meta&utm_medium=paid&utm_campaign=free_book&utm_content=film_v2&fbclid=abc&email=x%40y.com'
const AD_UTM = { source: 'meta', campaign: 'free_book', content: 'film_v2' }

describe('utm: which ad the visitor came from', () => {
    it('keeps source, campaign and content from the landing URL, and nothing else', () => {
        const win = fakeWindow({ search: AD })
        rememberUtm(win)
        expect(recallUtm(win)).toEqual(AD_UTM)
    })

    it('still knows them after the URL lost its parameters', () => {
        const win = fakeWindow({ search: AD })
        rememberUtm(win)
        win.location.search = ''
        rememberUtm(win)
        expect(recallUtm(win)).toEqual(AD_UTM)
    })

    it('takes the newer ad when the same tab arrives from another one', () => {
        const win = fakeWindow({ search: AD })
        rememberUtm(win)
        win.location.search = '?utm_source=instagram'
        rememberUtm(win)
        expect(recallUtm(win)).toEqual({ source: 'instagram' })
    })

    it('reads the URL when the browser refuses storage', () => {
        const win = fakeWindow({ search: AD, blockStorage: true })
        rememberUtm(win)
        expect(recallUtm(win)).toEqual(AD_UTM)
    })

    it('has nothing to say for a visit with no ad', () => {
        const win = fakeWindow()
        rememberUtm(win)
        expect(recallUtm(win)).toBeUndefined()
    })

    it('cleans what a client sends: three text keys, no control characters, capped', () => {
        const dirty = { source: ' me\u0000ta ', campaign: ['x'], content: 'c'.repeat(500), medium: 'paid', email: 'x@y.com' }
        expect(utmFields(dirty)).toEqual({ utm: { source: 'meta', content: 'c'.repeat(120) } })
    })

    it('adds no field at all when there is nothing to save (Firestore refuses undefined)', () => {
        for (const nothing of [undefined, null, 'meta', [], {}, { source: '   ' }, { source: 5 }]) {
            expect(Object.keys(utmFields(nothing))).toEqual([])
        }
    })
})

describe('the created book remembers its ad', () => {
    beforeEach(() => { saved.length = 0 })

    async function create(extra) {
        const res = await POST(new Request('https://app.weddingtales.co.il/api/onboarding/create-event', {
            method: 'POST',
            headers: { authorization: 'Bearer t', 'content-type': 'application/json' },
            body: JSON.stringify({ eventType: 'birthday', celebrantName: 'רות', ...extra }),
        }))
        expect(res.status).toBe(200)
        return saved[0]
    }

    it('saves the cleaned utm on the event document', async () => {
        const doc = await create({ utm: { ...AD_UTM, email: 'x@y.com' } })
        expect(doc.utm).toEqual(AD_UTM)
    })

    it('opens a book without an ad exactly as before', async () => {
        const doc = await create({})
        expect('utm' in doc).toBe(false)
    })
})

describe('the Meta pixel', () => {
    it('stays off anywhere but the live host', () => {
        for (const host of ['localhost', 'wedding-book.vercel.app', 'evilweddingtales.co.il']) {
            const win = fakeWindow({ host })
            startPixel(win)
            expect(win.fbq, host).toBeUndefined()
            expect(win.scripts, host).toHaveLength(0)
        }
    })

    it('stays off inside the mobile app, which promises no ad tracking', () => {
        const win = fakeWindow({ webview: true })
        startPixel(win)
        trackBookOpened(win, 'app-book')
        expect(win.fbq).toBeUndefined()
    })

    it('stays off when the visitor came from a private link of ours, which the pixel would report', () => {
        for (const path of ['/b/secret-token', '/enter?code=secret', '/wedding/id1/portal', '/w/slug1', '/manage/secret-token', '/manage/secret-token/sign']) {
            const win = fakeWindow({ referrer: `https://app.weddingtales.co.il${path}` })
            startPixel(win)
            expect(win.fbq, path).toBeUndefined()
        }
    })

    it('loads once and sends PageView, with nothing about the visitor', () => {
        const win = fakeWindow({ referrer: 'https://l.instagram.com/' })
        startPixel(win)
        expect(win.scripts.map(s => s.src)).toEqual(['https://connect.facebook.net/en_US/fbevents.js'])
        // Auto collection is switched off BEFORE init: this pixel has automatic matching on at
        // Meta, which would otherwise send a hash of the e-mail typed on this page.
        expect(calls(win)).toEqual([
            ['set', 'autoConfig', false],
            ['set', 'autoConfig', false, PIXEL_ID],
            ['init', PIXEL_ID],
            ['track', 'PageView'],
        ])
        // Otherwise it reports every later address, private book links included.
        expect(win.fbq.disablePushState).toBe(true)
    })

    it('counts a second visit to the page without loading twice', () => {
        const win = fakeWindow()
        startPixel(win)
        startPixel(win)
        expect(win.scripts).toHaveLength(1)
        expect(events(win)).toEqual(['PageView', 'PageView'])
    })

    it('reports a registration once per book, with no details', () => {
        const win = fakeWindow()
        startPixel(win)
        trackBookOpened(win, 'book-1')
        trackBookOpened(win, 'book-1')
        expect(calls(win).filter(c => c[1] === 'CompleteRegistration')).toEqual([['track', 'CompleteRegistration']])
    })

    it('never breaks the page that calls it', () => {
        expect(() => { startPixel({}); trackBookOpened({}, 'x'); rememberUtm({}); recallUtm({}) }).not.toThrow()
    })
})

// The start page is being redesigned on another branch: a merge must not drop the measuring.
describe('the start page is wired', () => {
    const read = path => readFileSync(path, 'utf8')

    it('mounts the measuring, sends the utm and reports the new book', () => {
        expect(read('src/app/start/page.js')).toContain('<StartMeasure />')
        const wizard = read('src/app/start/StartWizard.jsx')
        expect(wizard).toContain('utm: recallUtm(window)')
        expect(wizard).toContain('trackBookOpened(window, json.weddingId)')
    })
})
