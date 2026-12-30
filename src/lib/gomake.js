// Print orders to GoMake, the layer that connects our book supplier's production
// system (api.gomake.net). Pure logic with its dependencies passed in, so the tests
// run it without the network or Firebase (same shape as lib/printSend.js).
//
// What holds here, not in the screen:
//  - only a super admin can ask (the route checks the token first);
//  - the client id and secret come from the server environment and never reach the
//    browser, a record, a log line or an error message;
//  - one event gets one order: a second `create` for the same event is refused
//    unless it is asked for on purpose, and a request that never came back is not
//    retried by itself (it may have gone through);
//  - the exact payload is built by one function, so what the screen shows before
//    "send" is what is sent.
//
// Sources: GoMake's create-orders guide (public) and the integration sheet the supplier
// sent. Open questions for the supplier are written next to the code they affect.

import { PAGE_MIN, PAGE_STEP, typeById } from '@/lib/printSpecs'
import { ORDER_FILE_PATH } from '@/lib/printSend'
import { markText } from '@/lib/printMark'
import { stageFlags } from '@/lib/printStatus'

export const GOMAKE_BASE_URL = 'https://api.gomake.net'
export const GOMAKE_CLIENT_NAME = 'Wedding Tales'

// The supplier's product codes (sent as strings), by our book type.
export const GOMAKE_PRODUCTS = { soft: '11051', hard: '11052', flat: '11053' }

const REQUEST_TIMEOUT_MS = 20_000
const EVENT_ID = /^[A-Za-z0-9_-]{6,64}$/
const ORDER_ID = /^[0-9a-fA-F-]{8,64}$/
const MAX_QUANTITY = 500
// Books in one order (one line each). The supplier's mark has two digits for it.
const MAX_ORDER_ITEMS = 20
// An order is refused when the file links kept for it would stop working within this long:
// the supplier fetches the files on its own time.
const MIN_LINK_MS = 2 * 24 * 60 * 60 * 1000

export class GoMakeError extends Error {
    constructor(code, status = 400) {
        super(code)
        this.code = code
        this.status = status
    }
}

// The words the screen shows for each reason a request is refused.
export const GOMAKE_MESSAGES = {
    NOT_CONFIGURED: 'החיבור לגומק עוד לא הוגדר בשרת (מזהה, סוד וקוד לקוח)',
    BAD_EVENT: 'מזהה האירוע לא תקין',
    BAD_STAGE: 'שלב הספר לא תקין',
    BAD_ORDER: 'מזהה ההזמנה לא תקין',
    NOT_FOUND: 'ההזמנה לא נמצאה',
    INVALID: 'חסרים או שגויים פרטים בהזמנה',
    NOT_CONFIRMED: 'צריך לאשר את ההזמנה בשם שלה לפני השליחה',
    ALREADY_ORDERED: 'לאירוע הזה כבר יש הזמנה אצל הספק',
    UNRESOLVED: 'שליחה קודמת של האירוע הזה לא נסגרה: בדקו מול הספק לפני שליחה נוספת',
    SUPPLIER_REJECTED: 'הספק דחה את הבקשה',
    SUPPLIER_AUTH: 'הספק לא קיבל את פרטי ההתחברות',
    SUPPLIER_DOWN: 'הספק לא ענה. ההזמנה לא ידועה: בדקו מול הספק',
    BAD_COST: 'מחיר ההדפסה לא תקין: מספר בין 0 ל-5,000 ש"ח',
    FILES_EXPIRING: 'הקישורים לקבצי הספר עומדים לפוג. הכינו את הקבצים מחדש בחלון "הכן ספר להדפסה" ושלחו שוב',
}

// What printing one copy costs us, per book type, as the supplier quoted it: the price
// of the first PAGE_MIN pages (`base`) and what every PAGE_STEP more pages add (`step`).
// Never invented: a type with no figure stays null until the owner types one.
const COST_TYPES = ['hard', 'soft', 'flat']
const MAX_COST = 5000
const MAX_STEP = 200
export const EMPTY_COSTS = { hard: null, soft: null, flat: null }

const blank = value => value === undefined || value === null || value === ''
const money2 = value => Math.round(value * 100) / 100
function amount(raw, max) {
    const value = typeof raw === 'number' || typeof raw === 'string' ? Number(raw) : NaN
    if (!Number.isFinite(value) || value < 0 || value > max) throw new GoMakeError('BAD_COST', 400)
    return money2(value)
}

export function cleanCosts(input) {
    const out = { ...EMPTY_COSTS }
    for (const type of COST_TYPES) {
        const raw = input?.[type]
        if (blank(raw)) continue
        // A single number is what was kept before pages mattered: one price for any length.
        if (typeof raw !== 'object') { out[type] = { base: amount(raw, MAX_COST), step: 0 }; continue }
        if (Array.isArray(raw)) throw new GoMakeError('BAD_COST', 400)
        if (blank(raw.base)) {
            if (!blank(raw.step)) throw new GoMakeError('BAD_COST', 400)
            continue
        }
        out[type] = { base: amount(raw.base, MAX_COST), step: blank(raw.step) ? 0 : amount(raw.step, MAX_STEP) }
    }
    return out
}

/**
 * What one copy of a book costs us to print, from the prices typed by hand:
 * the base (first PAGE_MIN pages) plus a step for every PAGE_STEP pages more, a length
 * that is not a whole step rounded up. Null when no price was typed or the length is unusable.
 */
export function printCostFor(costs, bookType, pages) {
    const price = costs?.[bookType]
    const length = Number(pages)
    if (!price || !Number.isFinite(price.base) || !Number.isFinite(length) || length <= 0) return null
    const steps = Math.max(0, Math.ceil((length - PAGE_MIN) / PAGE_STEP))
    return money2(price.base + steps * (Number(price.step) || 0))
}

/**
 * How long the book will be, guessed from the number of blessings, for an event whose files
 * are not prepared yet: two pages for each blessing (a picture page and a words page), in
 * steps of PAGE_STEP, never under PAGE_MIN. Only a guess; the prepared files give the real count.
 */
export function estimateBookPages(blessings) {
    const n = Number(blessings)
    if (blessings === undefined || blessings === null || !Number.isFinite(n) || n < 0) return null
    return Math.max(PAGE_MIN, Math.ceil((n * 2) / PAGE_STEP) * PAGE_STEP)
}

/**
 * The newest prepared set (cover.pdf and interior.pdf both still linked) of every event,
 * from the `order-file` records of printSends, as { [eventId]: { bookType, pages, unit, sentAt, expiring } }.
 */
export function summarizeOrderFiles(records, now = Date.now()) {
    const sets = new Map()
    for (const r of records || []) {
        const match = ORDER_FILE_PATH.exec(String(r?.objectPath || ''))
        if (!match || r.kind !== 'order-file' || r.failed || !r.expiresAt || Date.parse(r.expiresAt) <= now) continue
        const key = `${match[1]}/${match[2]}`
        const group = sets.get(key) || { weddingId: match[1] }
        group[match[3]] = r
        sets.set(key, group)
    }
    const out = {}
    for (const group of sets.values()) {
        if (!group.cover || !group.interior) continue
        const sentAt = String(group.cover.sentAt || '')
        if (out[group.weddingId] && String(out[group.weddingId].sentAt || '') >= sentAt) continue
        out[group.weddingId] = {
            bookType: group.cover.bookType,
            pages: Number(group.cover.pages),
            unit: group.cover.unit,
            sentAt: group.cover.sentAt || null,
            expiring: Math.min(Date.parse(group.cover.expiresAt), Date.parse(group.interior.expiresAt)) - now < MIN_LINK_MS,
        }
    }
    return out
}

// Status words as the supplier's example shows them (the list is not complete: an
// unknown word is shown as it came).
const STATUS_WORDS = {
    Open: 'פתוחה', Draft: 'טיוטה', Approved: 'אושרה', Canceled: 'בוטלה', Done: 'הושלמה',
    'In process': 'בייצור', NotDelivered: 'טרם נמסרה', PartiallyDelivered: 'נמסרה חלקית', Delivered: 'נמסרה',
}
export const statusWord = value => (value ? STATUS_WORDS[value] || String(value) : '—')

// One order per event: the number the supplier sees and the key of its one line.
export const purchaseNumberFor = (weddingId, round = 1) => `WT-${weddingId}${round > 1 ? `-${round}` : ''}`
export const itemKeyFor = purchaseNumber => `BOOK-${purchaseNumber}`
// A test order has numbers of its own, so it never uses up the real order of the event.
export const testPurchaseNumberFor = (weddingId, round = 1) => `WT-${weddingId}-TEST${round > 1 ? round : ''}`

const text = (value, max) => String(value ?? '').trim().slice(0, max)
const numberOrNull = value => {
    if (value === '' || value == null) return null
    const n = Number(value)
    return Number.isFinite(n) ? n : NaN
}
const isHttps = value => {
    try {
        return new URL(value).protocol === 'https:'
    } catch {
        return false
    }
}

// What the form sends -> what the supplier gets, and what is wrong with it.
// `problems` is a list of { field, message } for the screen; the payload is only
// meant to be sent when it is empty. One book type and one line per order: the
// design variants (`workTypes`) are not used, because the guide does not say which
// file belongs to which variant.
// `test` is the handler's own flag (never the form's). A test order goes with everything a real one has:
// by the guide `isForTesting: true` stops the file download, so the supplier saw an order with no files.
// It stays false, and the order says in words that it is not to be printed.
export function buildOrder(input, { clientCode = '', purchaseNumber, test = false } = {}) {
    const problems = []
    const bad = (field, message) => problems.push({ field, message })

    if (!EVENT_ID.test(String(input?.weddingId || ''))) bad('weddingId', 'לבחור אירוע')

    // One line per book. A multi-book order (30.12.2026, the owner: one order with all the books) comes with
    // `items`, one per book, in the order of the books; a one-book order is the input itself.
    const many = Array.isArray(input?.items) && input.items.length > 1
    if (Array.isArray(input?.items) && input.items.length > MAX_ORDER_ITEMS) bad('items', `עד ${MAX_ORDER_ITEMS} ספרים בהזמנה`)
    if (many && input?.complete === false) bad('items', 'חסרים ספרים בהזמנה: להכין את כל הספרים מחלון ההדפסה')
    const books = many ? input.items.slice(0, MAX_ORDER_ITEMS) : [input]
    const label = (i, field) => (many ? `${field}${i + 1}` : field)
    const says = (i, message) => (many ? `ספר ${i + 1}: ${message}` : message)

    const number = purchaseNumber || purchaseNumberFor(String(input?.weddingId || ''))
    const title = text(input?.title, 80)
    const lines = books.map((book, i) => {
        const type = typeById(book?.bookType)
        if (!type || !GOMAKE_PRODUCTS[book?.bookType]) bad(label(i, 'bookType'), says(i, 'לבחור סוג ספר'))

        const quantity = Number(book?.quantity)
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) bad(label(i, 'quantity'), says(i, `כמות בין 1 ל-${MAX_QUANTITY}`))

        const pages = Number(book?.pages)
        if (!Number.isInteger(pages) || pages < PAGE_MIN || pages % PAGE_STEP !== 0) bad(label(i, 'pages'), says(i, `מספר עמודים בקפיצות של ${PAGE_STEP}, מ-${PAGE_MIN}`))

        const coverPdfUrl = text(book?.coverPdfUrl, 2000)
        const internalPagesPdfUrl = text(book?.internalPagesPdfUrl, 2000)
        if (!isHttps(coverPdfUrl)) bad(label(i, 'coverPdfUrl'), says(i, 'קישור https לקובץ הכריכה'))
        if (!isHttps(internalPagesPdfUrl)) bad(label(i, 'internalPagesPdfUrl'), says(i, 'קישור https לקובץ העמודים'))

        const width = numberOrNull(book?.width)
        const height = numberOrNull(book?.height)
        for (const [field, value] of [['width', width], ['height', height]]) {
            if (Number.isNaN(value) || (value !== null && value <= 0)) bad(label(i, field), says(i, 'מידה חיובית'))
        }
        if ((width === null) !== (height === null)) bad(label(i, 'width'), says(i, 'לשלוח רוחב וגובה יחד, או לא לשלוח אף אחד'))

        // The job name (30.12.2026, the owner): the full number, exactly as printed on the cover, inside the book
        // and in the file names (lib/printMark, e.g. Wd_12355_01_04_01). Files from before the mark keep the old name.
        const mark = text(book?.mark, 60)
        const workName = mark || (title ? `ספר ברכות — ${title}` : 'ספר ברכות')
        return {
            key: many ? `${itemKeyFor(number)}-${String(i + 1).padStart(2, '0')}` : itemKeyFor(number),
            productId: GOMAKE_PRODUCTS[book?.bookType] || '',
            workName: test ? `בדיקה - לא להדפיס: ${workName}` : workName,
            quantity,
            internalPagesNumber: pages,
            ...(width !== null && height !== null ? { width, height } : {}),
            // The files go the way the guide's own example sends them: both in fileUrls (cover, then pages),
            // the two single-file fields null. Set as well they would be two copies of the same files, and the
            // supplier opened an order with no files when only those two fields carried them.
            fileUrls: [coverPdfUrl, internalPagesPdfUrl],
            // One graphic version of the book, as in the example (quantities add up to the item's).
            workTypes: [{ name: workName, quantity }],
            coverPdfUrl: null,
            internalPagesPdfUrl: null,
            isForTesting: false,
        }
    })

    const city = text(input?.addressCity, 80)
    const street = text(input?.addressStreet, 120)
    const homeNumber = text(input?.addressHomeNumber, 20)
    // The guide: the city is what makes an address.
    if (!city) bad('addressCity', 'עיר למשלוח')
    if (!street) bad('addressStreet', 'רחוב למשלוח')

    const contactName = text(input?.contactName, 80)
    const contactPhone = text(input?.contactPhone, 30)
    const contactMail = text(input?.contactMail, 120)
    if (!contactName || !contactPhone) bad('contactName', 'איש קשר: שם וטלפון')

    const markNote = test ? 'הזמנת בדיקה - לא להדפיס ולא לחייב' : ''
    const payload = {
        clientCode: String(clientCode || ''),
        clientName: GOMAKE_CLIENT_NAME,
        purchaseNumber: number,
        notes: text([markNote, input?.notes].filter(Boolean).join('. '), 500),
        addressCity: city,
        addressStreet: street,
        addressHomeNumber: homeNumber,
        // The guide shows orderContacts only as an empty list, so its fields are a guess; who receives the book
        // also goes in the notes of the address, which the example fills with text.
        addressNotes: text(`איש קשר לקבלת הספר: ${contactName} ${contactPhone}`, 200),
        orderContacts: contactName
            ? [{ contactName, contactPhone, ...(contactMail ? { contactMail } : {}) }]
            : [],
        items: lines,
    }
    return { payload, problems }
}

// What a record keeps of an order: enough to find it and read its state, never the
// address, phone or file links (the supplier has those).
export function recordFromOrder({ id, payload, input, by, now, orderId = null, test = false }) {
    const item = payload.items[0]
    return {
        id,
        weddingId: String(input.weddingId),
        title: text(input.title, 80),
        purchaseNumber: payload.purchaseNumber,
        bookType: Array.isArray(input.items) && input.items.length > 1 ? input.items[0].bookType : input.bookType,
        quantity: item.quantity,
        pages: item.internalPagesNumber,
        // a multi-book order: what each line is (no links), so the screen can say it
        ...(payload.items.length > 1 ? { items: payload.items.map((line, i) => ({ bookType: input.items[i]?.bookType || null, quantity: line.quantity, pages: line.internalPagesNumber, workName: line.workName, ...(line.width && line.height ? { size: { w: line.width, h: line.height } } : {}) })) } : {}),
        city: payload.addressCity,
        ...(test ? { test: true } : {}),
        status: orderId ? 'created' : 'sending',
        orderId,
        orderNumber: null,
        orderStatusCode: null,
        productionStatus: null,
        deliveryStatus: null,
        createdAt: now,
        createdBy: by || null,
        checkedAt: null,
        error: null,
    }
}

const readJson = async res => {
    try {
        return await res.json()
    } catch {
        return null
    }
}

const RAW_MAX = 6000
const rawText = value => {
    try {
        const text = JSON.stringify(value ?? null)
        return text.slice(0, RAW_MAX)
    } catch {
        return null
    }
}

// The supplier's API: the two headers go on every call (the guide's own examples do
// it this way; the token exchange behind it is the gateway's). The secret is only
// ever put in a header.
export function createGoMakeClient({ fetchImpl, clientId, clientSecret, baseUrl = GOMAKE_BASE_URL, timeoutMs = REQUEST_TIMEOUT_MS }) {
    async function post(path, body) {
        if (!clientId || !clientSecret) throw new GoMakeError('NOT_CONFIGURED', 503)
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), timeoutMs)
        let res
        try {
            res = await fetchImpl(`${baseUrl}${path}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-Client-Id': clientId, 'X-Client-Secret': clientSecret },
                body: JSON.stringify(body),
                signal: controller.signal,
            })
        } catch {
            throw new GoMakeError('SUPPLIER_DOWN', 502)
        } finally {
            clearTimeout(timer)
        }
        const data = await readJson(res)
        if (res.status === 401 || res.status === 403) throw new GoMakeError('SUPPLIER_AUTH', 502)
        if (res.status === 404) throw new GoMakeError('NOT_FOUND', 404)
        if (res.status >= 500) throw new GoMakeError('SUPPLIER_DOWN', 502)
        if (!res.ok || data?.success === false) throw new GoMakeError('SUPPLIER_REJECTED', 422)
        return data?.data
    }
    return {
        // -> the supplier's order id
        async createOrder(payload) {
            const orderId = await post('/api/sales-orders/create', payload)
            if (typeof orderId !== 'string' || !ORDER_ID.test(orderId)) throw new GoMakeError('SUPPLIER_DOWN', 502)
            return orderId
        },
        // -> { orderId, orderNumber, orderStatusCode, productionStatus, deliveryStatus }
        async getStatus(orderId) {
            if (!ORDER_ID.test(String(orderId || ''))) throw new GoMakeError('BAD_ORDER', 400)
            const data = await post('/api/sales-orders/get-status', { orderId })
            return {
                orderNumber: data?.orderNumber == null ? null : String(data.orderNumber),
                orderStatusCode: data?.orderStatusCode ?? null,
                productionStatus: data?.productionStatus ?? null,
                deliveryStatus: data?.deliveryStatus ?? null,
                // What the supplier says of the order, as it came: the guide does not list the answer's fields,
                // and this is the only way to see what they hold (files, address, item counts).
                supplierRaw: rawText(data),
            }
        },
    }
}

// The four things the screen can ask. `deps`: client (or null when not
// configured), clientCode, listRecords, readRecord, saveRecord, patchRecord,
// listEvents, randomId, now.
export function createGoMakeHandlers(deps) {
    const configured = Boolean(deps.client && deps.clientCode)

    async function readCosts() {
        const stored = (await deps.readCosts?.()) || {}
        const out = { ...EMPTY_COSTS }
        // What was kept is read as carefully as what is typed; a bad value is left out, not shown.
        for (const type of COST_TYPES) {
            try { out[type] = cleanCosts({ [type]: stored[type] })[type] } catch { out[type] = null }
        }
        return out
    }

    // Hands the supplier's order number to the two files of an order. Never throws: naming is a courtesy to the
    // supplier's desk, not a part of the order.
    async function tagFiles(fileIds, orderNumber) {
        if (!deps.tagOrderFiles || !Array.isArray(fileIds) || !fileIds.length || !orderNumber) return
        try {
            await deps.tagOrderFiles({ ids: fileIds, orderNumber })
        } catch (err) {
            console.error('[gomake] tagging the order files failed', err?.code || err?.message)
        }
    }

    // Right after the order is created: what the supplier says of it, and the files tagged with its number.
    async function nameFilesAfter(orderId, fileIds) {
        if (!deps.client) return {}
        try {
            const status = await deps.client.getStatus(orderId)
            if (!status) return {}
            await tagFiles(fileIds, status.orderNumber)
            return { ...status, checkedAt: deps.now() }
        } catch {
            return {}
        }
    }

    // The files the print window kept for this event, if any. They are the truth for the
    // two links, the page count and the book type: what was typed for those is ignored,
    // so an order cannot say 40 pages for a 36-page PDF.
    async function withFiles(input) {
        const weddingId = String(input?.weddingId || '')
        const files = EVENT_ID.test(weddingId) ? await deps.orderFiles?.(weddingId) : null
        if (!files) return { input, files: null }
        // One book's order fields from its kept set: the links end in .pdf, as every link in the guide's example
        // does; the size the files were made for comes with them; the copies and the full mark are the ones
        // printed inside the PDFs, so the order says the same.
        const fromSet = set => {
            const mark = set.orderNumber && set.copies ? markText({ orderNumber: set.orderNumber, item: set.item || 1, total: set.total || 1, copies: set.copies }) : null
            return {
                bookType: set.bookType,
                pages: set.pages,
                coverPdfUrl: `${set.cover.link}/cover.pdf`,
                internalPagesPdfUrl: `${set.interior.link}/pages.pdf`,
                ...(set.size ? { width: set.size.w, height: set.size.h } : {}),
                ...(set.copies ? { quantity: set.copies } : {}),
                ...(mark ? { mark } : {}),
            }
        }
        // A multi-book order: one line per book, in the order of the books (30.12.2026, the owner).
        if (files.total > 1 && Array.isArray(files.items)) {
            return {
                files,
                input: {
                    ...input,
                    ...fromSet(files.items[0] || files),
                    items: files.items.map(fromSet),
                    complete: files.complete === true,
                },
            }
        }
        // The files are the truth for the two links, the page count and the book type: what was typed for those
        // is ignored, so an order cannot say 40 pages for a 36-page PDF.
        return { files, input: { ...input, ...fromSet(files) } }
    }

    // Every file id of the kept sets (two per book), for the supplier's names after the order is made.
    const fileIdsOf = files => {
        if (!files) return []
        const sets = Array.isArray(files.items) && files.items.length ? files.items : [files]
        return sets.flatMap(set => [set.cover?.id, set.interior?.id]).filter(Boolean)
    }

    // What the screen may show of them. The links stay on the server.
    const shapeFiles = files => (files ? {
        setId: files.setId,
        bookType: files.bookType,
        pages: files.pages,
        unit: files.unit,
        // our order number and the copies printed inside the files (null for files made before the mark)
        orderNumber: files.orderNumber || null,
        copies: files.copies || null,
        // a multi-book order: this book's place, how many books, whether all of them are kept, and each one
        item: files.item || null,
        total: files.total || null,
        ...(files.total > 1 ? {
            complete: files.complete === true,
            items: (files.items || []).map(set => ({ item: set.item, bookType: set.bookType, pages: set.pages, size: set.size || null, copies: set.copies || null, sentAt: set.sentAt })),
        } : {}),
        sentAt: files.sentAt,
        expiring: files.msLeft < MIN_LINK_MS,
        cover: { bytes: files.cover.bytes, downloads: files.cover.downloads, lastDownloadAt: files.cover.lastDownloadAt || null },
        interior: { bytes: files.interior.bytes, downloads: files.interior.downloads, lastDownloadAt: files.interior.lastDownloadAt || null },
    } : null)

    // A test order and a real one are counted apart: the records, the round and the number are
    // those of the same kind only.
    async function numberFor(weddingId, test = false) {
        const records = (await deps.listRecords()).filter(r => r.weddingId === weddingId && Boolean(r.test) === test)
        const round = records.length + 1
        return { records, round, purchaseNumber: test ? testPurchaseNumberFor(weddingId, round) : purchaseNumberFor(weddingId, round) }
    }

    return {
        async list() {
            const [orders, events, costs, files] = await Promise.all([deps.listRecords(), deps.listEvents(), readCosts(), deps.fileSummaries?.()])
            return { configured, orders: orders.map(({ supplierRaw, fileIds, ...rest }) => rest), events, costs, files: files || {} }
        },

        // The files kept for an event (no links), or null.
        async files({ weddingId } = {}) {
            const id = String(weddingId || '')
            if (!EVENT_ID.test(id)) throw new GoMakeError('BAD_EVENT', 400)
            const files = await deps.orderFiles?.(id)
            return { files: shapeFiles(files || null) }
        },

        // Where the book stands for the customer, set by hand from the card: the same three
        // marks the customer board writes (printStatus.js). It sends nothing to the supplier.
        async setStage(input) {
            const weddingId = String(input?.weddingId || '')
            if (!EVENT_ID.test(weddingId)) throw new GoMakeError('BAD_EVENT', 400)
            const flags = stageFlags(input?.stage)
            if (!flags) throw new GoMakeError('BAD_STAGE', 400)
            if (!(await deps.setStage?.(weddingId, flags))) throw new GoMakeError('BAD_EVENT', 404)
            return { stage: input.stage }
        },

        // The print cost per copy, kept by hand: the supplier's sheets carry no prices.
        async saveCosts(input, { by = '' } = {}) {
            const costs = cleanCosts(input?.costs)
            await deps.saveCosts?.({ ...costs, updatedAt: deps.now(), updatedBy: String(by).slice(0, 120) })
            return { costs }
        },

        // Nothing is sent: the payload as it would go, and what is wrong with it.
        async preview(input) {
            const weddingId = String(input?.weddingId || '')
            if (!EVENT_ID.test(weddingId)) throw new GoMakeError('BAD_EVENT', 400)
            const test = input?.test === true
            const { records, purchaseNumber } = await numberFor(weddingId, test)
            const kept = await withFiles(input)
            const { payload, problems } = buildOrder(kept.input, { clientCode: deps.clientCode, purchaseNumber, test })
            return {
                purchaseNumber,
                test,
                payload: redact(payload),
                problems,
                files: shapeFiles(kept.files),
                previous: records.map(r => ({ id: r.id, purchaseNumber: r.purchaseNumber, status: r.status })),
                configured,
            }
        },

        // The one call that spends money. Needs `confirm` to equal the order's own
        // number (a click on the wrong button cannot pass it), writes a record
        // BEFORE calling the supplier, and refuses a second order for the same
        // event unless `again` is set.
        async create(input, { by } = {}) {
            if (!configured) throw new GoMakeError('NOT_CONFIGURED', 503)
            const weddingId = String(input?.weddingId || '')
            if (!EVENT_ID.test(weddingId)) throw new GoMakeError('BAD_EVENT', 400)
            const test = input?.test === true
            const { records, purchaseNumber } = await numberFor(weddingId, test)
            if (input?.confirm !== purchaseNumber) throw new GoMakeError('NOT_CONFIRMED', 400)
            if (records.some(r => r.status === 'sending')) throw new GoMakeError('UNRESOLVED', 409)
            // A second test needs no extra yes: it costs nothing and prints nothing.
            if (!test && records.some(r => r.status === 'created') && input?.again !== true) throw new GoMakeError('ALREADY_ORDERED', 409)

            const kept = await withFiles(input)
            if (kept.files && kept.files.msLeft < MIN_LINK_MS) throw new GoMakeError('FILES_EXPIRING', 409)
            input = kept.input
            const { payload, problems } = buildOrder(input, { clientCode: deps.clientCode, purchaseNumber, test })
            if (problems.length) {
                const err = new GoMakeError('INVALID', 400)
                err.problems = problems
                throw err
            }
            const id = deps.randomId()
            const record = recordFromOrder({ id, payload, input, by, now: deps.now(), test })
            await deps.saveRecord(id, record)
            try {
                const orderId = await deps.client.createOrder(payload)
                const fileIds = fileIdsOf(kept.files)
                const patch = { status: 'created', orderId, ...(fileIds.length ? { fileIds } : {}) }
                await deps.patchRecord(id, patch)
                // The supplier names the files by its own order number and opens them seconds from now, so ask for
                // it at once. A failure here changes nothing: the order exists, and a refresh asks again.
                const later = await nameFilesAfter(orderId, fileIds)
                const done = { ...patch, ...later }
                if (Object.keys(later).length) await deps.patchRecord(id, later)
                return { order: { ...record, ...done } }
            } catch (err) {
                // A refusal from the supplier is final; a silence is not (the order may exist).
                const definite = err instanceof GoMakeError && ['SUPPLIER_REJECTED', 'SUPPLIER_AUTH', 'NOT_CONFIGURED'].includes(err.code)
                if (definite) await deps.patchRecord(id, { status: 'failed', error: err.code })
                else await deps.patchRecord(id, { error: err instanceof GoMakeError ? err.code : 'UNKNOWN' })
                throw err
            }
        },

        // Asks the supplier where an order stands and keeps the answer.
        async refresh({ id }) {
            if (!deps.client) throw new GoMakeError('NOT_CONFIGURED', 503)
            const record = await deps.readRecord(String(id || ''))
            if (!record) throw new GoMakeError('NOT_FOUND', 404)
            if (!record.orderId) throw new GoMakeError('BAD_ORDER', 400)
            const status = await deps.client.getStatus(record.orderId)
            const patch = { ...status, checkedAt: deps.now(), status: 'created' }
            await deps.patchRecord(record.id, patch)
            await tagFiles(record.fileIds, status.orderNumber)
            return { order: { ...record, ...patch } }
        },

        // The owner learns that an order that never came back does exist at the supplier
        // (or does not): the only way out of 'sending'.
        async resolve({ id, orderId }) {
            const record = await deps.readRecord(String(id || ''))
            if (!record) throw new GoMakeError('NOT_FOUND', 404)
            if (record.status !== 'sending') throw new GoMakeError('BAD_ORDER', 400)
            if (orderId) {
                if (!ORDER_ID.test(String(orderId))) throw new GoMakeError('BAD_ORDER', 400)
                const patch = { status: 'created', orderId: String(orderId), error: null }
                await deps.patchRecord(record.id, patch)
                return { order: { ...record, ...patch } }
            }
            const patch = { status: 'failed', error: 'NOT_AT_SUPPLIER' }
            await deps.patchRecord(record.id, patch)
            return { order: { ...record, ...patch } }
        },
    }
}

// The preview shows the order as it goes: the contact and the file links are the
// owner's own input. Only the account's client code at the supplier is masked.
function redact(payload) {
    return { ...payload, clientCode: payload.clientCode ? '••••' : '' }
}
