// The birthday sales page served by the app at /birthday (static files in public/birthday).
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import nextConfig from '../next.config.mjs'

const ROOT = path.resolve(__dirname, '../public/birthday')
const read = name => fs.readFileSync(path.join(ROOT, name), 'utf8')

describe('the birthday page', () => {
    it('is served at /birthday', async () => {
        const { afterFiles } = await nextConfig.rewrites()
        expect(afterFiles).toContainEqual({ source: '/birthday', destination: '/birthday/index.html' })
    })

    it('does not sell stands, and stays out of search', () => {
        const html = read('index.html')
        expect(html).not.toContain('מעמד')
        expect(html).toContain('<meta name="robots" content="noindex">')
    })

    it('measures with the shop pixel and the app recordings, without collecting what people type', () => {
        const html = read('index.html')
        expect(html).toContain("fbq('set', 'autoConfig', false, '2060071331475956')")
        expect(html).toContain("fbq('init', '2060071331475956')")
        expect(html).toContain("fbq('track', 'PageView')")
        expect(html).toContain('xhmexj42pw')
        expect(html).toMatch(/<section class="try"[^>]*data-clarity-mask="True"/)
        expect(html).toMatch(/<dialog id="ld"[^>]*data-clarity-mask="True"/)
    })

    it('has a link preview', () => {
        expect(read('index.html')).toContain('<meta property="og:image" content="https://app.weddingtales.co.il/birthday/img/og.jpg">')
        expect(fs.existsSync(path.join(ROOT, 'img/og.jpg'))).toBe(true)
    })

    it('resolves its files from /birthday, and every one of them is there', () => {
        const html = read('index.html')
        expect(html).toContain('<base href="/birthday/">')
        const used = [
            ...[...html.matchAll(/(?:src|srcset|href)="((?!https?:|#|\/|data:)[^"]+\.(?:webp|png|jpg|css|js))"/g)].map(m => m[1]),
            ...[...read('style.css').matchAll(/url\('?((?!data:|https?:)[^')]+)'?\)/g)].map(m => m[1]),
            ...[...read('app.js').matchAll(/'((?:img|font)\/[a-z0-9-]+\.(?:webp|png|jpg|ttf))'/g)].map(m => m[1]),
        ]
        expect(used.length).toBeGreaterThan(12)
        expect(used.filter(file => !fs.existsSync(path.join(ROOT, file)))).toEqual([])
    })

    it('sends its buttons to WhatsApp with the birthday words, so the bot answers as to a birthday', () => {
        const js = read('app.js')
        expect(js).toContain('toWhatsApp: true')
        expect(js).toContain("'https://wa.me/972515350253?text=' + encodeURIComponent('היי, מעניין אותי ספר ברכות ליום הולדת')")
        const html = read('index.html')
        expect(html).not.toContain('מתחילים ספר ב-')
        expect(html.match(/data-open="[a-z]+">מתחילים בוואטסאפ</g)).toHaveLength(4)
    })

    it('hands the shop what it reads: the birthday, the name and who sent the buyer', () => {
        const js = read('app.js')
        expect(js).toContain('https://weddingtales.co.il/checkout/?add-to-cart=6271&wt_dep=1')
        expect(js).toContain("ev: 'birthday'")
        expect(js).toContain('wt_draft=')
        expect(js).toContain('wt_src=')
        expect(js).toContain(';domain=.weddingtales.co.il')
    })
})
