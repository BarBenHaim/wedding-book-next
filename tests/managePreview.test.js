// The owner's one link shows that book's cover and name when pasted in WhatsApp (31.12.2026).
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { cardPlan, cardPath } from '../src/lib/shareCardPlan'
import { manageCardMeta } from '../src/lib/manageCard'

const book = { eventType: 'bar_mitzvah', celebrantName: 'איתן ישראל', ownerName: 'פלוני', ownerPhone: '0500000000' }

describe('the manage link preview', () => {
    it('is titled with the book\'s name and says nothing private', () => {
        const meta = manageCardMeta('w1', book, 'https://app.example')
        expect(meta.title).toBe('ספר הברכות של איתן ישראל')
        expect(meta.robots).toEqual({ index: false, follow: false })
        expect(meta.openGraph.siteName).toBe('Wedding Tales')
        expect(meta.openGraph.images[0].url).toMatch(/^https:\/\/app\.example\/api\/og\/w1\?for=manage&v=/)
        expect(meta.twitter.card).toBe('summary_large_image')
        expect(JSON.stringify(meta)).not.toContain('0500000000')
    })
    it('draws its own card: the name, with a button word for the owner', () => {
        const plan = cardPlan(book, 'manage')
        expect(plan).toMatchObject({ over: 'ספר הברכות של', word: 'איתן ישראל', pill: 'הספר שלכם' })
        expect(cardPath('w1', book, 'manage')).not.toBe(cardPath('w1', book, 'write'))
    })
    it('never shows a default cover as if it were the owner\'s', () => {
        expect(cardPlan(book, 'manage').cover).toBe(null)
        expect(cardPlan({ ...book, coverDesign: { coverImage: '/og/default.jpg' } }, 'manage').cover).not.toBe(null)
    })
    it('is named by the manage page\'s layout and served by the card route', () => {
        expect(existsSync('src/app/manage/[token]/layout.js')).toBe(true)
        expect(readFileSync('src/app/api/og/[weddingId]/route.js', 'utf8')).toContain("'manage'")
    })
})
