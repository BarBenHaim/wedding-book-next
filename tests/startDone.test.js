import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { inviteHref, inviteLine } from '@/lib/startShare'
import he from '@/i18n/messages/he.json'
import en from '@/i18n/messages/en.json'

const done = readFileSync('src/app/start/StartDone.jsx', 'utf8')
const wizard = readFileSync('src/app/start/StartWizard.jsx', 'utf8')
const thanks = readFileSync('src/app/wedding/[weddingId]/thanks/page.js', 'utf8')

describe('the invitation a new book sends', () => {
    it('says what to do and carries the guest link', () => {
        expect(inviteLine('נועה')).toBe('מכינים ספר ברכות לנועה. כותבים ברכה, מוסיפים תמונה, דקה אחת 💛')
        const sent = decodeURIComponent(inviteHref('נועה', 'https://x.test/w/noa').split('?text=')[1])
        expect(sent).toBe(`${inviteLine('נועה')}\nhttps://x.test/w/noa`)
    })

    it('puts a hyphen before a Latin name', () => {
        expect(inviteLine('Noa')).toContain('ל-Noa.')
    })
})

describe('the last screen of /start', () => {
    it('still counts a share', () => {
        expect(wizard).toContain("onShare={() => logEvent(created.weddingId, 'link_shared')}")
        expect(done).toContain('onShare()')
    })

    it('shows the message that will be sent, and keeps the way back into the app', () => {
        expect(done).toContain('<p>{inviteLine(title)}</p>')
        expect(done).toContain('{inApp && <button')
    })
})

describe('the offer on the thank-you page', () => {
    it('opens a free book in Hebrew, with no event id in the address', () => {
        expect(thanks).toContain("const toStart = locale === 'he'")
        expect(thanks).toContain("'/start?utm_source=guest_thanks&utm_campaign=class_loop'")
    })

    it('says free to open, at the real print price', () => {
        expect(he.thanks.pitchPriceFree).toContain('בחינם')
        // the price is the one of the day: the page fills it in, nothing is typed into the text
        expect(he.thanks.pitchPriceFree).toContain('{price} ₪')
        expect(he.thanks.pitchPrice).not.toMatch(/\d{3} ₪/)
        expect(he.thanks.pitchPriceFree).not.toMatch(/\d{3} ₪/)
        expect(thanks).toContain("t('pitchPriceFree', { price: nextPrice })")
        expect(thanks).toContain('useNextBookPrice(weddingId)')
        // the other languages still go to the sales page and quote its terms
        expect(en.thanks.pitchPrice).toContain('90')
        expect(en.thanks.pitchPrice).toContain('600')
    })
})
