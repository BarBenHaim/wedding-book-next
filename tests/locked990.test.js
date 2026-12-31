import { describe, expect, it } from 'vitest'
import { shopLockedPrice } from '@/lib/payAtEnd'
import { printCheckoutUrl, shortOf } from '@/lib/printPayment'

describe('a book whose price was set to 990 by hand', () => {
    const book = { price_locked: 990 }
    it('tells the shop to charge 990', () => expect(shopLockedPrice(book)).toBe(990))
    it('has a pay link that names the book and asks for its price', () =>
        expect(printCheckoutUrl('abc', book)).toBe('https://weddingtales.co.il/checkout/?add-to-cart=6271&wt_bal=abc&wt_full=1&wt_lock=1'))
    it('still ignores a price nobody set', () => expect(shopLockedPrice({ price_locked: 5 })).toBe(null))
})
