// "A deposit opens the book" (the owner, 30.12.2026): the printed 30×30 album is 690 ₪ in total,
// 190 ₪ opens the book and is not refunded, and the other 500 ₪ is paid before print. Off unless
// BOOK_DEPOSIT is 'true'; the shop plugin that knows wt_open (wt-site v45) must be installed first.

export const BOOK_TOTAL_PRICE = 690
export const BOOK_DEPOSIT = 190

export const depositOn = () => process.env.BOOK_DEPOSIT === 'true'

// A book waiting for its deposit is kept here, not in `weddings`, so no page or link of it exists yet.
export const PENDING_BOOKS = 'pendingBooks'

export const depositCheckoutUrl = pendingId =>
    `https://weddingtales.co.il/checkout/?add-to-cart=6271&wt_dep=1&wt_open=${encodeURIComponent(pendingId)}`

const money = n => Math.round(n * 100) / 100

/** What the deposit order writes on the book. null when the order paid less than the deposit. */
export function depositFields(orderId, total) {
    const paid = Number(total)
    if (!Number.isFinite(paid) || paid < BOOK_DEPOSIT - 0.5) return null
    return {
        price_locked: BOOK_TOTAL_PRICE,
        paymentStage: 'deposit',
        balanceDue: money(Math.max(0, BOOK_TOTAL_PRICE - paid)),
        deposit: { amount: paid, orderId },
        orderId,
        amountPaid: total,
    }
}

/** What the shop charges before print for this book, or null when it owes no balance. */
export const shopBalance = wedding =>
    wedding?.paymentStage === 'deposit' && Number(wedding.balanceDue) > 0 ? Number(wedding.balanceDue) : null
