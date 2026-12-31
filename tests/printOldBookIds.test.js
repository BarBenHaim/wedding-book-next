import { describe, it, expect } from 'vitest'
import { ORDER_FILE_PATH } from '@/lib/printSend'
import { buildOrder, summarizeOrderFiles } from '@/lib/gomake'

// Books opened by the shop's first webhook are named by the order number (4 digits, e.g. 6781).
describe('print orders for a book with a 4 digit id', () => {
    const record = part => ({ kind: 'order-file', objectPath: `print-orders/6781/abcdef123456/${part}.pdf`, expiresAt: new Date(Date.now() + 9 * 864e5).toISOString(), bookType: 'hard', pages: 44 })

    it('keeps its prepared files', () => {
        expect(ORDER_FILE_PATH.test('print-orders/6781/abcdef123456/cover.pdf')).toBe(true)
        expect(summarizeOrderFiles([record('cover'), record('interior')])['6781']?.pages).toBe(44)
    })

    it('can be chosen in an order', () => {
        expect(buildOrder({ weddingId: '6781' }).problems.map(p => p.field)).not.toContain('weddingId')
    })

    it('still refuses a path that leaves its folder', () => {
        expect(ORDER_FILE_PATH.test('print-orders/../abcdef123456/cover.pdf')).toBe(false)
        expect(buildOrder({ weddingId: '../x' }).problems.map(p => p.field)).toContain('weddingId')
    })
})
