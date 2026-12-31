// "Send to the printer" for the print window: the ZIP is far too big to attach
// (a 64-page book is 100 MB, Gmail stops at 25), so the browser uploads it to
// Storage through a short-lived signed address and the printer gets an e-mail
// with a download link.
//
// This file is the logic with its dependencies passed in, so the tests run it
// without Firebase or Gmail (same shape as salesAgent/salesVariableHandlers).
// The route is a thin wrapper: src/app/api/admin/print-send/route.js.
//
// Rules that hold here, not in the screen:
//  - only a super admin can ask (the route checks the token before anything);
//  - the recipient is the printer's address from lib/printSpecs, never a value
//    from the request, and the owner gets a copy of every mail;
//  - the file must sit under print-sends/<event>/, so the route can never be
//    pointed at another object in the bucket.

import { PAGE_MIN, PAGE_STEP, SUPPLIER, findSize, sizeKey, spineMm, typeById } from '@/lib/printSpecs'
import { MARK_PREFIX, MAX_COPIES, MAX_ITEMS, orderNumberDigits } from '@/lib/printMark'

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS
// How long the printer's link works. The link in the mail is our own short
// address (/api/print-download/<id>); each click signs a fresh Storage address
// for a few minutes, so the link can live longer than Google's 7-day ceiling
// and can be stopped by deleting its record.
export const LINK_DAYS = 14
const DOWNLOAD_ID = /^[a-f0-9]{24}$/
const FRESH_MS = 10 * 60 * 1000
export const MAX_ZIP_BYTES = 1024 * 1024 * 1024
export const MIN_ZIP_BYTES = 1024

const EVENT_ID = /^[A-Za-z0-9_-]{4,64}$/
const FILE_NAME = /^[A-Za-z0-9א-ת._-]{1,120}\.zip$/
const OBJECT_PATH = /^print-sends\/([A-Za-z0-9_-]{4,64})\/([A-Za-z0-9_-]{8,64})\/([A-Za-z0-9א-ת._-]{1,120}\.zip)$/

// The two PDFs of an order (cover, pages), kept apart from the ZIP: the order
// screen gives the supplier a link for each. The folder is built from the event
// and the set id, never taken from a request.
const SET_ID = /^[A-Za-z0-9_-]{8,64}$/
// The supplier's own rule for a file name (their sheet of file-naming rules): order_<number>_<kind>.pdf, the
// kind being H, S or L (hard, soft, flat) and then C for the cover or P for the pages. <number> is the order
// number on OUR site (their word, 24.12.2026; not their SO number), digits only. It is reserved before the files
// are made, because the same number is printed inside them (lib/printMark), so the name is given when a link is
// opened.
const NAME_KIND = { hard: 'H', soft: 'S', flat: 'L' }
const NAME_PART = { cover: 'C', interior: 'P' }
// 30.12.2026, the owner: the full number (order, book of books, copies, as in the mark: lib/printMark) is in the
// file names too, the same as on the cover, inside the book and in the order's job name. An order of several books
// has one number for all of them, so without the book's place two books of one kind would share a name:
// <mark>_<kind><part>.pdf, the mark being exactly what is printed (Wd_<number>_<item>_<total>_<copies>),
// e.g. Wd_10006_02_04_01_HC.pdf. Files kept before copies were kept keep the old name, order_<number>_<kind><part>.pdf.
const two = n => String(n).padStart(2, '0')
export function orderFileName({ bookType, part, orderNumber, item, total, copies } = {}) {
    const kind = NAME_KIND[bookType]
    const side = NAME_PART[part]
    const digits = String(orderNumber ?? '').replace(/\D/g, '')
    if (!kind || !side || !digits) return null
    const place = itemPlace(item, total)
    const count = Number(copies)
    if (!place || !Number.isInteger(count) || count < 1 || count > MAX_COPIES) return `order_${digits}_${kind}${side}.pdf`
    return `${MARK_PREFIX}_${digits}_${two(place.item)}_${two(place.total)}_${two(count)}_${kind}${side}.pdf`
}

// A book's place in a multi-book order: { item, total } when both are whole and 1 <= item <= total <= MAX_ITEMS,
// { item: 1, total: 1 } when neither is given (a one-book order), null when they are given and wrong.
export function itemPlace(item, total) {
    const given = value => value !== undefined && value !== null && value !== ''
    if (!given(item) && !given(total)) return { item: 1, total: 1 }
    const i = Number(item)
    const t = Number(total)
    if (!Number.isInteger(i) || !Number.isInteger(t) || i < 1 || t < 1 || i > t || t > MAX_ITEMS) return null
    return { item: i, total: t }
}

export const ORDER_FILE_PATH = /^print-orders\/([A-Za-z0-9_-]{4,64})\/([A-Za-z0-9_-]{8,64})\/(cover|interior)\.pdf$/
const ORDER_PARTS = ['cover', 'interior']
const ORDER_BOOK_TYPES = ['hard', 'soft', 'flat']
const ORDER_UNITS = ['pages', 'spreads']
// How long the supplier's links work. Longer than the ZIP's: the supplier's system
// fetches the files when it gets to the order, and we do not know when that is.
export const ORDER_LINK_DAYS = 30
const isServedPath = path => OBJECT_PATH.test(String(path || '')) || ORDER_FILE_PATH.test(String(path || ''))

// What a package holds, read back from its file name, for records made before
// the summary was stored: print-<title>-<type>-<w>x<h>-<pages>p-<unit>.zip
export function summaryFromFilename(filename) {
    const m = /^print-(.+)-(hard|soft|flat)-(\d+)x(\d+)-(\d+)p-(pages|spreads)\.zip$/.exec(String(filename || ''))
    if (!m) return {}
    const title = m[1].replace(/_/g, ' ').trim()
    const pages = Number(m[5])
    return {
        title,
        albumName: `ספר הברכות של ${title}`,
        typeLabel: typeById(m[2])?.label || '',
        size: `${m[3]}×${m[4]}`,
        pages,
        unit: m[6],
        spineMm: spineMm(m[2], pages),
    }
}

export class PrintSendError extends Error {
    constructor(code, status = 400) {
        super(code)
        this.code = code
        this.status = status
    }
}

const escapeHtml = value => String(value ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]))
const mb = bytes => (bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)

// What the mail says about the book. Everything is optional text from the
// owner's own window; it only ever lands in the body, escaped.
function cleanSummary(input = {}) {
    const text = (value, max) => String(value ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, max)
    const count = value => (Number.isFinite(Number(value)) && Number(value) > 0 ? Math.round(Number(value)) : null)
    return {
        title: text(input.title, 120),
        albumName: text(input.albumName, 160),
        typeLabel: text(input.typeLabel, 40),
        size: text(input.size, 20),
        pages: count(input.pages),
        // 'pdf' for packages made as PDFs; anything else is an older package of JPGs
        format: input.format === 'pdf' ? 'pdf' : 'jpg',
        files: count(input.files),
        unit: input.unit === 'spreads' ? 'spreads' : 'pages',
        cover: input.cover !== false,
        spineMm: count(input.spineMm),
    }
}

export function buildPrintMail({ summary, link, bytes, owner, now = new Date(), expiresAt = null }) {
    const s = cleanSummary(summary)
    const unit = s.unit === 'spreads' ? 'כפולות' : 'עמודים בודדים'
    const rows = [
        ['ספר', s.albumName || s.title || ''],
        ['סוג', s.typeLabel],
        ['גודל', s.size ? `${s.size} ס"מ` : ''],
        ['עמודים בספר', s.pages ? String(s.pages) : ''],
        ['עובי שדרה', s.spineMm ? `${s.spineMm} מ"מ` : ''],
        ['הקבצים', s.format === 'pdf'
            ? `${s.files ? `${s.files} קבצי PDF, ` : ''}${unit}${s.cover ? ', כולל כריכה פרושה (cover.pdf)' : ''}`
            : `${s.files ? `${s.files} קבצים, ` : ''}${unit}${s.cover ? ', כולל כריכה פרושה (cover_wrap.jpg)' : ''}`],
        ['גודל החבילה', `${mb(bytes)} MB`],
    ].filter(([, value]) => value)
    const until = expiresAt ? new Date(expiresAt) : new Date(now.getTime() + LINK_DAYS * DAY_MS)
    const untilText = until.toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'Asia/Jerusalem' })
    const subject = `קבצים להדפסה: ${s.albumName || s.title || 'ספר ברכות'}`

    const text = [
        'שלום,',
        'מצורף קישור להורדת קבצי ספר להדפסה (חבילה אחת, ZIP). בתוכה README עם כל הפרטים.',
        '',
        ...rows.map(([key, value]) => `${key}: ${value}`),
        '',
        `להורדה: ${link}`,
        `הקישור תקף עד ${untilText}.`,
        '',
        `שאלות או הערות: להשיב למייל הזה (${owner}).`,
        'Wedding Tales',
    ].join('\n')

    const html = `<div dir="rtl" style="font-family: Arial, sans-serif; text-align: right; line-height: 1.7; color: #1f1a12">
<p>שלום,</p>
<p>מצורף קישור להורדת קבצי ספר להדפסה (חבילה אחת, ZIP). בתוכה README עם כל הפרטים.</p>
<table style="border-collapse: collapse; margin: 14px 0">
${rows.map(([key, value]) => `<tr><td style="padding: 3px 0 3px 18px; color: #7a6a52">${escapeHtml(key)}</td><td style="padding: 3px 0; font-weight: bold">${escapeHtml(value)}</td></tr>`).join('\n')}
</table>
<p><a href="${escapeHtml(link)}" style="display: inline-block; background: #b8893d; color: #fff; text-decoration: none; font-weight: bold; padding: 11px 24px; border-radius: 8px">הורדת הקבצים</a></p>
<p style="font-size: 13px; color: #7a6a52">הקישור תקף עד ${escapeHtml(untilText)}. אם הוא כבר לא נפתח, אפשר להשיב למייל הזה ונשלח חדש.</p>
<p style="font-size: 13px; color: #7a6a52">שאלות או הערות: להשיב למייל הזה. Wedding Tales</p>
</div>`
    return { subject, text, html }
}

// deps: fileForPath(path), signWrite(file, {contentType, expires}), signRead(file, {expires}),
//       sendMail(message), saveSend(id, record), readSend(id), touchSend(id, patch), listSends(weddingId),
//       randomId(), now(), mailFrom, owner, baseUrl
export function createPrintSendHandlers(deps) {
    const now = () => deps.now()

    // The kept order sets of an event whose two PDFs both still have a working link, newest first,
    // as [setId, { cover, interior }] pairs.
    function liveSets(records, weddingId) {
        const sets = new Map()
        for (const r of records || []) {
            const match = ORDER_FILE_PATH.exec(String(r?.objectPath || ''))
            if (!match || r.kind !== 'order-file' || r.failed || !DOWNLOAD_ID.test(String(r.id || ''))) continue
            if (match[1] !== weddingId || !r.expiresAt || Date.parse(r.expiresAt) <= now()) continue
            const group = sets.get(match[2]) || {}
            group[match[3]] = r
            sets.set(match[2], group)
        }
        return [...sets.entries()]
            .filter(([, group]) => group.cover && group.interior)
            .sort(([, a], [, b]) => String(b.cover.sentAt || '').localeCompare(String(a.cover.sentAt || '')))
    }

    // What the order screen and the order itself take from one set (its links stay on the server side).
    function viewSet([setId, group]) {
        const view = r => ({
            id: r.id,
            link: `${deps.baseUrl}/api/print-download/${r.id}`,
            bytes: Number(r.bytes) || 0,
            downloads: Number(r.downloads) || 0,
            lastDownloadAt: r.lastDownloadAt || null,
        })
        const orderNumber = orderNumberDigits(group.cover.printOrderNumber)
        const copies = Number.isInteger(group.cover.copies) && group.cover.copies >= 1 ? group.cover.copies : null
        const place = orderNumber ? itemPlace(group.cover.printItem, group.cover.printItems) : null
        return {
            setId,
            bookType: group.cover.bookType,
            pages: Number(group.cover.pages),
            unit: group.cover.unit,
            size: (() => {
                const found = typeof group.cover.size === 'string' ? findSize(group.cover.bookType, group.cover.size) : null
                return found ? { w: found.w, h: found.h } : null
            })(),
            orderNumber,
            copies,
            item: place ? place.item : null,
            total: place ? place.total : null,
            sentAt: group.cover.sentAt || null,
            msLeft: Math.min(Date.parse(group.cover.expiresAt), Date.parse(group.interior.expiresAt)) - now(),
            cover: view(group.cover),
            interior: view(group.interior),
        }
    }

    return {
        // Step 1: an address the browser may PUT the ZIP to, for one hour.
        async prepare({ weddingId, filename } = {}) {
            if (!EVENT_ID.test(String(weddingId || ''))) throw new PrintSendError('BAD_EVENT')
            const name = String(filename || '')
            if (!FILE_NAME.test(name)) throw new PrintSendError('BAD_FILENAME')
            const sendId = deps.randomId()
            const objectPath = `print-sends/${weddingId}/${sendId}/${name}`
            const uploadUrl = await deps.signWrite(deps.fileForPath(objectPath), {
                contentType: 'application/zip',
                expires: now() + HOUR_MS,
            })
            if (typeof uploadUrl !== 'string' || !uploadUrl.startsWith('https://')) throw new PrintSendError('SIGNING_FAILED', 500)
            return { uploadUrl, objectPath, contentType: 'application/zip' }
        },

        // Step 2: the file is there; mail the printer a link, copy the owner.
        // mode 'mail' (default): we mail the printer from the system address, owner in copy.
        // mode 'compose': nothing is sent. The link is made and the finished text is
        // handed back, so the owner can send it from his own mailbox (the window opens
        // Gmail with it filled in). Same record, same link, same rules.
        async send({ objectPath, summary, mode } = {}, { by } = {}) {
            const match = OBJECT_PATH.exec(String(objectPath || ''))
            if (!match) throw new PrintSendError('BAD_OBJECT')
            const [, weddingId, , filename] = match
            const file = deps.fileForPath(objectPath)
            const [exists] = await file.exists()
            if (!exists) throw new PrintSendError('NOT_UPLOADED', 409)
            const [meta] = await file.getMetadata()
            const bytes = Number(meta?.size || 0)
            if (bytes < MIN_ZIP_BYTES) throw new PrintSendError('EMPTY_FILE', 409)
            if (bytes > MAX_ZIP_BYTES) throw new PrintSendError('TOO_BIG', 413)

            // The link is ours and short. Mail from a free Gmail address with a
            // 700-character storage address in it is what Microsoft 365 files as junk.
            const downloadId = deps.randomId()
            const link = `${deps.baseUrl}/api/print-download/${downloadId}`
            const expiresAt = new Date(now() + LINK_DAYS * DAY_MS).toISOString()

            // The record comes first, so the link works the moment the mail lands.
            // If the mail fails the record is closed again: a link nobody got.
            await deps.saveSend(downloadId, {
                weddingId,
                objectPath,
                filename,
                bytes,
                to: SUPPLIER.email,
                supplier: SUPPLIER.id,
                by: by || null,
                sentAt: new Date(now()).toISOString(),
                expiresAt,
                downloads: 0,
                summary: cleanSummary(summary),
            })
            const mail = buildPrintMail({ summary, link, bytes, owner: deps.owner, now: new Date(now()) })
            if (mode === 'compose') {
                return { ok: true, mode: 'compose', to: SUPPLIER.email, owner: deps.owner, bytes, linkDays: LINK_DAYS, link, subject: mail.subject, text: mail.text }
            }
            try {
                await deps.sendMail({
                    from: deps.mailFrom,
                    to: SUPPLIER.email,
                    cc: deps.owner,
                    replyTo: deps.owner,
                    subject: mail.subject,
                    text: mail.text,
                    html: mail.html,
                })
            } catch (err) {
                await deps.touchSend(downloadId, { expiresAt: new Date(0).toISOString(), failed: true }).catch(() => {})
                throw err
            }
            return { ok: true, to: SUPPLIER.email, cc: deps.owner, bytes, linkDays: LINK_DAYS, link, subject: mail.subject, text: mail.text }
        },

        // Order files, step 0: our own number for this order. The print window asks for it before it builds the
        // files, to print it inside them; finishOrderFiles keeps it with them.
        async reserveOrderNumber() {
            if (!deps.nextOrderNumber) throw new PrintSendError('NOT_CONFIGURED', 503)
            const orderNumber = orderNumberDigits(await deps.nextOrderNumber())
            if (!orderNumber) throw new PrintSendError('SIGNING_FAILED', 500)
            return { orderNumber }
        },

        // Order files, step 0 for book 2, 3... of a multi-book order: the number the order already has, taken from
        // the newest kept set of this event that is the book just before it (item - 1) in an order of the same size.
        // No such set means book 1 was never made (or its links are over): the window says so and makes nothing.
        async continueOrderNumber({ weddingId, item, total } = {}) {
            if (!EVENT_ID.test(String(weddingId || ''))) throw new PrintSendError('BAD_EVENT')
            const place = itemPlace(item, total)
            if (!place || place.item < 2) throw new PrintSendError('BAD_BOOK')
            const sets = liveSets(await (deps.listOrderFiles || deps.listSends)(weddingId), weddingId)
            const before = sets.find(([, g]) => g.cover.printItems === place.total && g.cover.printItem === place.item - 1 && orderNumberDigits(g.cover.printOrderNumber))
            if (!before) throw new PrintSendError('NO_ORDER_START', 409)
            return { orderNumber: orderNumberDigits(before[1].cover.printOrderNumber), item: place.item, total: place.total }
        },

        // Order files, step 1: an address for each of the two PDFs (cover, pages), one hour.
        async prepareOrderFiles({ weddingId } = {}) {
            if (!EVENT_ID.test(String(weddingId || ''))) throw new PrintSendError('BAD_EVENT')
            const setId = deps.randomId()
            const files = {}
            for (const part of ORDER_PARTS) {
                const objectPath = `print-orders/${weddingId}/${setId}/${part}.pdf`
                const uploadUrl = await deps.signWrite(deps.fileForPath(objectPath), { contentType: 'application/pdf', expires: now() + HOUR_MS })
                if (typeof uploadUrl !== 'string' || !uploadUrl.startsWith('https://')) throw new PrintSendError('SIGNING_FAILED', 500)
                files[part] = { uploadUrl, objectPath }
            }
            return { setId, files, contentType: 'application/pdf' }
        },

        // Order files, step 2: both PDFs are there. One record each, under the same
        // short link the ZIP uses, so the supplier opens it and each open is counted.
        // What the book is (type, pages, unit) is stored with them: the order takes it
        // from here and not from what is typed, so it cannot say 40 pages of a 36-page PDF.
        async finishOrderFiles({ weddingId, setId, bookType, pages, unit, size, orderNumber, copies, item, total } = {}, { by } = {}) {
            if (!EVENT_ID.test(String(weddingId || ''))) throw new PrintSendError('BAD_EVENT')
            if (!SET_ID.test(String(setId || ''))) throw new PrintSendError('BAD_SET')
            const pageCount = Number(pages)
            if (!ORDER_BOOK_TYPES.includes(bookType) || !ORDER_UNITS.includes(unit)
                || !Number.isInteger(pageCount) || pageCount < PAGE_MIN || pageCount % PAGE_STEP !== 0) {
                throw new PrintSendError('BAD_BOOK')
            }
            // The book's size, from the supplier's own table: a key it has for this kind of album, or none (an older window).
            const wantsSize = size !== undefined && size !== null && size !== ''
            const sizeInfo = wantsSize && typeof size === 'string' ? findSize(bookType, size) : null
            if (wantsSize && !sizeInfo) throw new PrintSendError('BAD_BOOK')
            // Our order number and the copies are printed inside the PDFs (the supplier's mark), so they come
            // together, or not at all (a window from before the mark).
            const given = value => value !== undefined && value !== null && value !== ''
            if (given(orderNumber) !== given(copies)) throw new PrintSendError('BAD_BOOK')
            const number = given(orderNumber) ? orderNumberDigits(orderNumber) : null
            const copyCount = given(copies) ? Number(copies) : null
            if (given(orderNumber) && (!number || !Number.isInteger(copyCount) || copyCount < 1 || copyCount > MAX_COPIES)) throw new PrintSendError('BAD_BOOK')
            // The book's place in a multi-book order (printed in the mark too). Only with a number: it is the number's.
            const place = itemPlace(item, total)
            if (!place || (place.total > 1 && !number)) throw new PrintSendError('BAD_BOOK')
            const sizes = {}
            for (const part of ORDER_PARTS) {
                const file = deps.fileForPath(`print-orders/${weddingId}/${setId}/${part}.pdf`)
                const [exists] = await file.exists()
                if (!exists) throw new PrintSendError('NOT_UPLOADED', 409)
                const [meta] = await file.getMetadata()
                const bytes = Number(meta?.size || 0)
                if (bytes < MIN_ZIP_BYTES) throw new PrintSendError('EMPTY_FILE', 409)
                if (bytes > MAX_ZIP_BYTES) throw new PrintSendError('TOO_BIG', 413)
                sizes[part] = bytes
            }
            const sentAt = new Date(now()).toISOString()
            const expiresAt = new Date(now() + ORDER_LINK_DAYS * DAY_MS).toISOString()
            const out = { setId, bookType, pages: pageCount, unit, sentAt, expiresAt, ...(number ? { orderNumber: number, copies: copyCount, item: place.item, total: place.total } : {}) }
            for (const part of ORDER_PARTS) {
                const downloadId = deps.randomId()
                const objectPath = `print-orders/${weddingId}/${setId}/${part}.pdf`
                await deps.saveSend(downloadId, {
                    kind: 'order-file', part, setId, weddingId, objectPath,
                    filename: `${part}.pdf`, bytes: sizes[part], bookType, pages: pageCount, unit,
                    ...(sizeInfo ? { size: sizeKey(sizeInfo.w, sizeInfo.h) } : {}),
                    ...(number ? { printOrderNumber: number, copies: copyCount, printItem: place.item, printItems: place.total } : {}),
                    to: null, supplier: SUPPLIER.id, by: by || null, sentAt, expiresAt, downloads: 0,
                })
                out[part] = { link: `${deps.baseUrl}/api/print-download/${downloadId}`, bytes: sizes[part], downloads: 0 }
            }
            return out
        },

        // The newest set of an event whose two PDFs both still have a working link,
        // or null. `msLeft` is how long the sooner of the two lasts.
        async latestOrderFiles({ weddingId } = {}) {
            if (!EVENT_ID.test(String(weddingId || ''))) throw new PrintSendError('BAD_EVENT')
            // Asked for on their own when the wiring can: the general listing cuts at 40
            // records of any kind, and an older set must never win because ZIPs filled it.
            const sets = liveSets(await (deps.listOrderFiles || deps.listSends)(weddingId), weddingId)
            if (!sets.length) return null
            const newest = viewSet(sets[0])
            if (!(newest.total > 1)) return newest
            // A multi-book order (30.12.2026, the owner): every book of it, the newest set for each place, all with
            // the same number and the same count of books. `complete` is false while a place has no set yet.
            const items = []
            for (let place = 1; place <= newest.total; place += 1) {
                const found = sets.find(([, g]) => orderNumberDigits(g.cover.printOrderNumber) === newest.orderNumber
                    && g.cover.printItems === newest.total && g.cover.printItem === place)
                if (found) items.push(viewSet(found))
            }
            return {
                ...newest,
                items,
                complete: items.length === newest.total,
                msLeft: Math.min(...items.map(i => i.msLeft)),
            }
        },

        // The packages already uploaded for this event whose link still works,
        // newest first, one per file, each with the finished message to copy.
        async list({ weddingId } = {}) {
            if (!EVENT_ID.test(String(weddingId || ''))) throw new PrintSendError('BAD_EVENT')
            const records = await deps.listSends(weddingId)
            const live = records
                .filter(r => r && r.id && DOWNLOAD_ID.test(r.id) && OBJECT_PATH.test(String(r.objectPath || '')) && !r.failed && r.expiresAt && Date.parse(r.expiresAt) > now())
                .sort((a, b) => String(b.sentAt || '').localeCompare(String(a.sentAt || '')))
            const seen = new Set()
            const items = []
            for (const r of live) {
                if (seen.has(r.objectPath)) continue
                seen.add(r.objectPath)
                const link = `${deps.baseUrl}/api/print-download/${r.id}`
                const summary = r.summary && Object.keys(r.summary).length ? r.summary : summaryFromFilename(r.filename)
                const mail = buildPrintMail({ summary, link, bytes: Number(r.bytes) || 0, owner: deps.owner, expiresAt: r.expiresAt })
                items.push({
                    id: r.id,
                    filename: r.filename,
                    title: cleanSummary(summary).albumName || r.filename,
                    sentAt: r.sentAt || null,
                    expiresAt: r.expiresAt,
                    downloads: Number(r.downloads) || 0,
                    lastDownloadAt: r.lastDownloadAt || null,
                    bytes: Number(r.bytes) || 0,
                    link,
                    subject: mail.subject,
                    text: mail.text,
                })
            }
            return { items, owner: deps.owner, to: SUPPLIER.email }
        },

        // The order exists at the supplier and has its own number: remember it on the two files, so the supplier
        // opens them under its names. Only order files are touched, and a number with no digits is no number.
        async tagOrderFiles({ ids, orderNumber } = {}) {
            const digits = String(orderNumber ?? '').replace(/\D/g, '').slice(0, 20)
            if (!digits || !Array.isArray(ids)) return 0
            let tagged = 0
            for (const id of ids.slice(0, 2 * MAX_ITEMS)) {
                if (!DOWNLOAD_ID.test(String(id || ''))) continue
                const record = await deps.readSend(id)
                if (!record || record.kind !== 'order-file') continue
                await deps.touchSend(id, { supplierOrderNumber: digits })
                tagged += 1
            }
            return tagged
        },

        // The printer (or anyone holding the link) opens it: a Storage address
        // that works for ten minutes, or null when the link is unknown or over.
        // The id is the only key, 96 random bits, so it is never guessed.
        async download(id) {
            if (!DOWNLOAD_ID.test(String(id || ''))) return null
            const record = await deps.readSend(id)
            if (!record || !record.objectPath || !isServedPath(record.objectPath)) return null
            if (!record.expiresAt || Date.parse(record.expiresAt) <= now()) return null
            const file = deps.fileForPath(record.objectPath)
            const [exists] = await file.exists()
            if (!exists) return null
            // an order file with our order number is served under the supplier's own name for it
            const filename = record.kind === 'order-file' ? orderFileName({ bookType: record.bookType, part: record.part, orderNumber: record.printOrderNumber, item: record.printItem, total: record.printItems, copies: record.copies }) : null
            const url = await deps.signRead(file, { expires: now() + FRESH_MS, ...(filename ? { filename } : {}) })
            if (typeof url !== 'string' || !url.startsWith('https://')) return null
            // so the owner can see that the printer did open it
            await deps.touchSend(id, { downloads: (Number(record.downloads) || 0) + 1, lastDownloadAt: new Date(now()).toISOString() })
            return url
        },
    }
}
