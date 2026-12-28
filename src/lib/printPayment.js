// Paying for a book that was opened free: the shop's checkout names the book, and the
// order webhook (api/createWedding) marks that book paid instead of opening a new one.
// The shop plugin charges the full price for wt_full=1 and the deposit's balance without it.

import { isFreePlan } from './onboarding'
import { enoughToPrint, printPriceOf } from './payAtEnd'

export const isFreeBook = wedding => isFreePlan(wedding) && wedding.paymentStage !== 'deposit'

// The list of steps only reaches payment after it was made, so a book with blessings in it
// carries its own button. An empty book is not asked to pay.
export const offersPrint = (wedding, blessings) => isFreeBook(wedding) && wedding.paymentStage !== 'paid' && enoughToPrint(wedding, blessings)

// wt_lock=1 tells the shop to ask the app for the price locked on the book before it charges.
export const printCheckoutUrl = (weddingId, wedding) =>
    `${balanceCheckoutUrl(weddingId)}&wt_full=1${Number(wedding?.price_locked) > 0 ? '&wt_lock=1' : ''}`

// The rest of a deposit.
export const balanceCheckoutUrl = weddingId =>
    `https://weddingtales.co.il/checkout/?add-to-cart=6271&wt_bal=${encodeURIComponent(weddingId)}`

// What this payment left unpaid. The price travels in a link anyone can edit, and a person
// orders the print by hand, so a short payment is reported to them rather than refused.
export function shortOf(wedding, total, nowMs = Date.now()) {
    const owed = isFreeBook(wedding) ? printPriceOf(wedding, nowMs) : Number(wedding?.balanceDue) || 0
    const paid = Number(total)
    return owed > 0 && Number.isFinite(paid) && paid < owed - 0.5 ? Math.round(owed - paid) : 0
}
