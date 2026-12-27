// "Open free, pay at the end" for bar and bat mitzvah (the owner, 27.12.2026). Off unless
// TALI_PAY_AT_END is 'true'. One product, the printed book. The price is fixed on the day the book
// is opened (PAY_AT_END_PRICE) and kept on it (`price_locked`), even if the price changes later.
import { printPrice } from './onboarding'

export const payAtEndOn = () => process.env.TALI_PAY_AT_END === 'true'

// Fewer blessings than this and a book opened in this way is not offered for print.
export const PRINT_MIN_BLESSINGS = 10

/** What this book pays to print: the price locked on it, else today's. */
export const printPriceOf = (wedding, nowMs = Date.now()) => (Number(wedding?.price_locked) > 0 ? Number(wedding.price_locked) : printPrice(nowMs))

export const enoughToPrint = (wedding, blessings) => blessings >= (Number(wedding?.price_locked) > 0 ? PRINT_MIN_BLESSINGS : 1)

/** A book Tali opened that was not paid for: its owner is still a lead. */
export const isLeadBook = wedding => wedding?.openedBy === 'tali' && wedding?.paymentStage !== 'paid'

/** A lead on the free road gets none of the older follow-ups: they were written for a lead with no book. */
export const onFreeRoad = lead => lead?.tali?.flow === 'free'
