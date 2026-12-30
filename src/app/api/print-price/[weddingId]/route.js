// GET /api/print-price/:weddingId → { locked, next, balance }
// `balance` is what a book opened with a deposit still owes before print (the shop charges it), else null.
// Asked by the shop (the wt-site plugin), server to server, for a pay link that says the book has a locked
// price: the price never travels in the link, which anyone can edit. `next` is what a new book of the same
// event type would pay, for the line under a guest's thank-you. Nothing here is private.
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { adminDb } from '@/lib/firebaseAdmin'
import { newBookPrice, shopLockedPrice } from '@/lib/payAtEnd'
import { BOOK_TOTAL_PRICE, depositOn, shopBalance } from '@/lib/bookDeposit'

const headers = { 'Cache-Control': 'no-store' }

export async function GET(_req, { params }) {
    const { weddingId } = await params
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(weddingId || '')) return NextResponse.json({ error: 'id' }, { status: 400, headers })
    try {
        const snap = await adminDb.collection('weddings').doc(weddingId).get()
        const wedding = snap.exists ? snap.data() : null
        return NextResponse.json({ locked: shopLockedPrice(wedding), next: depositOn() ? BOOK_TOTAL_PRICE : newBookPrice(wedding?.eventType), balance: shopBalance(wedding) }, { headers })
    } catch (error) {
        console.error('[print price] failed:', error?.code || error?.message)
        return NextResponse.json({ error: 'internal' }, { status: 500, headers })
    }
}
