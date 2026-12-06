// GET /api/print-download/<id>   (no sign-in: the id is the key)
//
// The short link in the mail to the printer. The id is 96 random bits, written
// by /api/admin/print-send; opening it signs a Storage address that works for
// ten minutes and redirects there. An unknown or finished link answers 404.
// Each open is counted on the record, so the owner can see it was opened.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { NextResponse } from 'next/server'
import { printSendHandlers } from '@/lib/printSendServer'

const GONE = `<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>הקישור לא תקף</title>
<body dir="rtl" style="font-family:Arial,sans-serif;max-width:480px;margin:15vh auto;text-align:center;color:#2a1f10">
<h1 style="font-size:22px">הקישור כבר לא תקף</h1><p>אפשר לבקש קישור חדש מ-Wedding Tales.</p></body>`

export async function GET(_req, { params }) {
    const { id } = await params
    try {
        const url = await printSendHandlers.download(id)
        if (url) {
            return new NextResponse(null, { status: 302, headers: { Location: url, 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } })
        }
    } catch (err) {
        console.error('[print-download] failed', err)
    }
    return new NextResponse(GONE, { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } })
}
