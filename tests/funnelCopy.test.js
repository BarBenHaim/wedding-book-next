// 30.12.2026, the funnel audit: no free door on the 404 page, no QR in the mails, the next three steps after a deposit.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'fs'
import { renderWelcomeEmail } from '@/lib/welcomeEmail'

const base = {
    baseUrl: 'https://app.weddingtales.co.il', name: 'דנה', email: 'dana@example.com', bookTitle: 'יואב',
    setPasswordUrl: 'https://x.test/p', guestUrl: 'https://x.test/w', whatsappUrl: 'https://x.test/wa',
    posterUrl: 'https://x.test/poster', loginUrl: 'https://x.test/login', viewerUrl: 'https://x.test/v', deposit: null,
}
const manageUrl = `https://app.weddingtales.co.il/manage/${'T'.repeat(43)}`

describe('the 404 page', () => {
    const src = readFileSync('src/app/not-found.js', 'utf8')
    it('sends to the album page and offers nothing free', () => {
        expect(src).toContain('https://weddingtales.co.il/album/')
        expect(src).not.toContain('בחינם')
        expect(src).not.toContain('/start')
    })
})

describe('the welcome mail', () => {
    it.each([['with the one link', { manageUrl }], ['without it', {}]])('has no sign and no QR %s', (_, extra) => {
        const m = renderWelcomeEmail({ ...base, ...extra })
        expect(m.html + m.text).not.toMatch(/QR|שלט|poster/)
    })

    it('gives a depositor three next steps and the delivery time', () => {
        for (const extra of [{ manageUrl }, {}]) {
            const m = renderWelcomeEmail({ ...base, ...extra, deposit: { balanceDue: 500 } })
            for (const part of [m.html, m.text]) {
                expect(part).toContain('שולחים את הקישור לקבוצת המשפחה בוואטסאפ')
                expect(part).toContain('עוקבים אחרי הברכות שנכנסות')
                expect(part).toContain('מאשרים את העמודים ומשלמים 500 ₪ לפני ההדפסה')
                expect(part).toContain('14 ימי עסקים')
            }
        }
    })

    it('says none of it on a free book', () => {
        expect(renderWelcomeEmail({ ...base, manageUrl }).html).not.toContain('לפני ההדפסה')
    })
})
