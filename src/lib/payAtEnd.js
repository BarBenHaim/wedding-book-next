// "Open free, pay at the end" for bar and bat mitzvah (the owner, 27.12.2026). Off unless
// TALI_PAY_AT_END is 'true'. One product, the printed book. The price is fixed on the day the book
// is opened (PAY_AT_END_PRICE) and kept on it (`price_locked`), even if the price changes later.
import { PAY_AT_END_PRICE, printPrice } from './onboarding'

export const payAtEndOn = () => process.env.TALI_PAY_AT_END === 'true'

// Fewer blessings than this and a book opened in this way is not offered for print.
export const PRINT_MIN_BLESSINGS = 10

/** What this book pays to print: the price locked on it, else today's. */
export const printPriceOf = (wedding, nowMs = Date.now()) => (Number(wedding?.price_locked) > 0 ? Number(wedding.price_locked) : printPrice(nowMs))

export const enoughToPrint = (wedding, blessings) => blessings >= (Number(wedding?.price_locked) > 0 ? PRINT_MIN_BLESSINGS : 1)

/** What a new book of this event type pays to print. `on` is payAtEndOn(), passed in because a browser cannot read it. */
export const newBookPrice = (eventType, on = payAtEndOn(), nowMs = Date.now()) => (on && /_mitzvah$/.test(eventType || '') ? PAY_AT_END_PRICE : printPrice(nowMs))

// Every price a book was ever locked at. Add the old one here when PAY_AT_END_PRICE changes.
const LOCKED_PRICES = [PAY_AT_END_PRICE, 490, 990] // 490: books opened before 29.12.2026 keep it. 990: set by hand (31.12.2026)

/** The price the shop is told to charge for this book, or null for «by today's date». Only a price we set counts. */
export const shopLockedPrice = wedding => (LOCKED_PRICES.includes(wedding?.price_locked) ? wedding.price_locked : null)

/** A book Tali opened that was not paid for: its owner is still a lead. */
export const isLeadBook = wedding => wedding?.openedBy === 'tali' && wedding?.paymentStage !== 'paid'

/** A lead on the free road gets none of the older follow-ups: they were written for a lead with no book. */
export const onFreeRoad = lead => lead?.tali?.flow === 'free'
