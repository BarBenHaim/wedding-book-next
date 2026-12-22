import { describe, expect, it } from 'vitest'
import { STAGES, isStage, stageFlags, stageOfBook, statusMessage, whatsappUrl } from '@/lib/printStatus'

describe('where a book stands, from the marks on it', () => {
    it('is "none" when nothing was marked', () => {
        expect(stageOfBook({})).toBe('none')
        expect(stageOfBook(null)).toBe('none')
    })

    it('goes by the furthest mark, whatever the order they were written in', () => {
        expect(stageOfBook({ printOrderedAt: 1 })).toBe('ordered')
        expect(stageOfBook({ printOrderedAt: 1, shippedAt: 2 })).toBe('shipped')
        expect(stageOfBook({ shippedAt: 2 })).toBe('shipped')
        expect(stageOfBook({ printOrderedAt: 1, shippedAt: 2, deliveredAt: 3 })).toBe('delivered')
        expect(stageOfBook({ deliveredAt: 3 })).toBe('delivered')
    })

    it('knows the four stages and nothing else', () => {
        expect(STAGES.map(stage => stage.id)).toEqual(['none', 'ordered', 'shipped', 'delivered'])
        expect(isStage('shipped')).toBe(true)
        expect(isStage('closed')).toBe(false)
        expect(isStage(undefined)).toBe(false)
    })
})

describe('which marks a stage leaves on the book', () => {
    it('marks everything up to the stage and nothing after it', () => {
        expect(stageFlags('none')).toEqual({ printOrderedAt: false, shippedAt: false, deliveredAt: false })
        expect(stageFlags('ordered')).toEqual({ printOrderedAt: true, shippedAt: false, deliveredAt: false })
        expect(stageFlags('shipped')).toEqual({ printOrderedAt: true, shippedAt: true, deliveredAt: false })
        expect(stageFlags('delivered')).toEqual({ printOrderedAt: true, shippedAt: true, deliveredAt: true })
    })

    it('refuses a stage it does not know', () => {
        expect(stageFlags('closed')).toBeNull()
        expect(stageFlags('')).toBeNull()
        expect(stageFlags(undefined)).toBeNull()
    })

    it('reads back as the same stage', () => {
        for (const { id } of STAGES) {
            const flags = stageFlags(id)
            expect(stageOfBook(Object.fromEntries(Object.entries(flags).filter(([, on]) => on).map(([field]) => [field, 1])))).toBe(id)
        }
    })
})

describe('the WhatsApp link', () => {
    it('opens the chat of an Israeli mobile with the text ready in it', () => {
        const url = whatsappUrl('972501234567', 'היי דנה, מה שלומך?\nשורה שנייה & עוד')
        expect(url.startsWith('https://wa.me/972501234567?text=')).toBe(true)
        expect(decodeURIComponent(url.split('?text=')[1])).toBe('היי דנה, מה שלומך?\nשורה שנייה & עוד')
    })

    it('gives no link without a usable mobile number', () => {
        expect(whatsappUrl('', 'היי')).toBe('')
        expect(whatsappUrl(undefined, 'היי')).toBe('')
        expect(whatsappUrl('0501234567', 'היי')).toBe('')
        expect(whatsappUrl('97250123', 'היי')).toBe('')
        expect(whatsappUrl('972501234567abc', 'היי')).toBe('')
    })

    it('keeps the number and the text out of anything but the link itself', () => {
        const url = whatsappUrl('972501234567', 'היי')
        expect(url).toBe('https://wa.me/972501234567?text=%D7%94%D7%99%D7%99')
    })
})

describe('the message about the book', () => {
    const base = { name: 'דנה', event: 'יובל ודנה', blessings: 24, viewUrl: 'https://app.example.org/wedding/abc/book/tok', stage: 'none', filesReady: false }

    it('says whose book it is, how many blessings it holds and shows it', () => {
        const text = statusMessage(base)
        expect(text).toContain('היי דנה')
        expect(text).toContain('בספר הברכות של יובל ודנה')
        expect(text).toContain('24 ברכות')
        expect(text).toContain('https://app.example.org/wedding/abc/book/tok')
    })

    it('counts one blessing and none in plain words', () => {
        expect(statusMessage({ ...base, blessings: 1 })).toContain('ברכה אחת')
        expect(statusMessage({ ...base, blessings: 1 })).not.toContain('1 ברכות')
        expect(statusMessage({ ...base, blessings: 0 })).toContain('עדיין אין ברכות')
        expect(statusMessage({ ...base, blessings: 0 })).not.toContain('0 ברכות')
    })

    it('does not make up a count when it is not known', () => {
        const text = statusMessage({ ...base, blessings: null })
        expect(text).not.toMatch(/null|undefined|NaN/)
        expect(text).toContain('בספר הברכות של יובל ודנה')
    })

    it('leaves the link and its lead-in out when the book has no view link', () => {
        const text = statusMessage({ ...base, viewUrl: '' })
        expect(text).not.toContain('https://')
        expect(text).not.toContain('כך הוא נראה')
    })

    it('greets without a name when there is none', () => {
        expect(statusMessage({ ...base, name: '' }).startsWith('היי')).toBe(true)
        expect(statusMessage({ ...base, name: '' })).not.toContain('היי undefined')
    })

    it('ends with the line of the stage the book is at', () => {
        const lines = ['none', 'ordered', 'shipped', 'delivered'].map(stage => statusMessage({ ...base, stage }).split('\n').filter(Boolean).at(-1))
        expect(new Set(lines).size).toBe(4)
        expect(lines[1]).toContain('הוזמן להדפסה')
        expect(lines[2]).toContain('בדרך')
        expect(lines[3]).toContain('אצלכם')
    })

    it('tells apart a book that is still gathering blessings from one with files ready to print', () => {
        const gathering = statusMessage({ ...base, filesReady: false }).split('\n').filter(Boolean).at(-1)
        const ready = statusMessage({ ...base, filesReady: true }).split('\n').filter(Boolean).at(-1)
        expect(gathering).not.toBe(ready)
        expect(ready).toContain('מוכן להדפסה')
    })

    it('never carries a price, a date or a number of days', () => {
        for (const stage of ['none', 'ordered', 'shipped', 'delivered']) {
            const text = statusMessage({ ...base, stage, filesReady: true })
            expect(text).not.toMatch(/₪|ש"ח|ימי עבודה|\d{1,2}\.\d{1,2}\.\d{2,4}/)
        }
    })
})
