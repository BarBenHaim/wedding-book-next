// /demo as a lead sees it (13.12.2026): the sample bar mitzvah book in the /start look.
// The book, the guest screen and the pictures are one real sample event; no price on the page.
import fs from 'node:fs'
import path from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { DEMO } from '@/lib/salesAgent/catalog'

// Next compiles JSX by itself; vitest here expects React in scope.
vi.stubGlobal('React', React)
vi.mock('@/app/fonts', () => ({ heebo: { className: 'heebo' }, heeboDisplay: { style: { fontFamily: 'Heebo' } } }))

const { default: DemoPage } = await import('@/app/demo/page.jsx')
const html = renderToStaticMarkup(React.createElement(DemoPage))
const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map(m => m[1].replace(/&amp;/g, '&'))
const pictures = [...html.matchAll(/(?:src|srcSet)="(\/[^"]+)"/g)].map(m => m[1])
const local = address => new URL(address).pathname + new URL(address).search

describe('the demo page', () => {
    it('opens the sample book and the guest page of the same event', () => {
        expect(hrefs).toContain(local(DEMO.sampleBook))
        expect(hrefs).toContain(local(DEMO.blessingPage))
        expect(local(DEMO.sampleBook).split('/')[2]).toBe(local(DEMO.blessingPage).split('/')[2])
    })
    it('shows only pictures that are in the app', () => {
        expect(pictures.length).toBeGreaterThanOrEqual(6)
        const missing = pictures.filter(src => !fs.existsSync(path.join(process.cwd(), 'public', src)))
        expect(missing).toEqual([])
    })
    it('names no price and does not send a chat lead to the free book', () => {
        expect(html).not.toMatch(/₪|690|990/)
        expect(hrefs.filter(href => /\/start(\b|$)/.test(href))).toEqual([])
    })
    it('brings the lead back to the chat', () => {
        expect(hrefs.some(href => href.startsWith('https://wa.me/972515350253'))).toBe(true)
    })
})
