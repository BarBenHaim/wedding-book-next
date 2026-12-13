// The screen after a visitor sends a try-out blessing on the sample event (13.12.2026). They came
// from the chat, so it names no price and does not send them to open a free book; it leads back.
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { DEMO_CHAT_URL } from '@/lib/demoBook'

// Next compiles JSX by itself; vitest here expects React in scope.
vi.stubGlobal('React', React)
// next/font only runs inside Next: every font the app declares gets the same stand-in.
vi.mock('@/app/fonts', async () => {
    const source = (await import('node:fs')).readFileSync('src/app/fonts.js', 'utf8')
    const font = { className: 'font', variable: 'font', style: { fontFamily: 'font' } }
    return Object.fromEntries([...source.matchAll(/export const (\w+)/g)].map(([, name]) => [name, font]))
})

const { default: ThanksGlass } = await import('@/app/wedding/[weddingId]/thanks/ThanksGlass.jsx')

const screen = props => renderToStaticMarkup(React.createElement(ThanksGlass, {
    t: key => key, status: 'done', arrived: true, pitchHref: '/start?utm_source=guest_thanks', ...props,
}))

describe('after a blessing on the sample event', () => {
    const html = screen({ sampleBook: '/wedding/sample/book/token' })
    it('leads to the sample book and back to the chat', () => {
        expect(html).toContain('href="/wedding/sample/book/token"')
        expect(html).toContain(`href="${DEMO_CHAT_URL.replace(/&/g, '&amp;')}"`)
    })
    it('shows no price and no way to open a free book', () => {
        expect(html).not.toMatch(/pitchPrice|pitchCta|glassOwn|\/start/)
    })
})

describe('after a blessing on a real event', () => {
    it('still offers the guest a book of their own', () => {
        const html = screen({})
        expect(html).toContain('pitchPrice')
        expect(html).toContain('/start?utm_source=guest_thanks')
        expect(html).not.toContain('wa.me/972515350253')
    })
})
