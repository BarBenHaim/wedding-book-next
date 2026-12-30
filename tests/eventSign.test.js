import { readFileSync } from 'node:fs'
import React, { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('next/font/google', () => ({ Heebo: () => ({ className: 'heebo' }) }))

import SignSheet from '@/components/EventSign/EventSign'
import { homeView, signProps } from '@/lib/ownerHome'

globalThis.React = React
const draw = props => renderToStaticMarkup(createElement(SignSheet, props))

describe('the event sign behind the owner link', () => {
    const page = readFileSync('src/app/manage/[token]/sign/page.js', 'utf8')

    it('never reads Firestore from the browser, on the page or in the shared sheet', () => {
        const sheet = readFileSync('src/components/EventSign/EventSign.jsx', 'utf8')
        for (const src of [page, sheet]) expect(src).not.toMatch(/firebase/)
        expect(page).toContain('?home=1')
        expect(page).not.toContain('view=look')
    })

    it('is no longer offered on the home of the link (30.12, no QR)', () => {
        const home = readFileSync('src/app/manage/[token]/page.js', 'utf8')
        expect(home).not.toContain('/sign`}')
    })

    it('draws the names, the date and the guest address', () => {
        const html = draw(signProps(homeView('77', { eventType: 'birthday', celebrantName: 'רות', slug: 'ruth', weddingDate: '2027-01-05' }, 1)))
        expect(html).toContain('רות')
        expect(html).toContain('5.1.2027')
        expect(html).toContain('app.weddingtales.co.il/w/ruth<')
        expect(html).toContain('size: A4 portrait')
    })

    it('names a book that only has its owner name as the personal area does', () => {
        expect(draw(signProps(homeView('77', { eventType: 'birthday', ownerName: 'דנה' }, 1)))).toContain('דנה')
    })

    it('opens on the design made from the photo when there is one', () => {
        const html = draw(signProps(homeView('77', { celebrantName: 'רות', posterArt: { url: 'https://x.test/art.jpg' } }, 1)))
        expect(html).toContain('src="https://x.test/art.jpg"')
    })
})
