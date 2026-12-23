// The button that sends the one link to the owner, after a change of owner. Invented data only.
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/firebaseClient', () => ({ auth: {}, db: {}, storage: {} }))
// Next compiles JSX by itself; vitest here expects React in scope.
vi.stubGlobal('React', React)
const { default: BookLink } = await import('@/app/admin/ui/BookLink.jsx')

const screen = props => renderToStaticMarkup(React.createElement(BookLink, { weddingId: 'w1', ownerName: 'דנה', phone: '972500000001', ...props }))

describe('the link of the customer on the admin screens', () => {
    it('is sent to the number of the owner', () => {
        expect(screen()).toContain('לשלוח לו את הקישור')
        expect(screen()).not.toContain('עד שיישמר')
    })

    it('is not sent to the number of the owner before this one', () => {
        const html = screen({ phoneUnconfirmed: true })
        expect(html).not.toContain('לשלוח לו את הקישור')
        expect(html).toContain('קישור לניהול הספר לא יישלח בוואטסאפ עד שיישמר טלפון של הבעלים.')
        expect(html).toContain('כריכה')
    })
})
