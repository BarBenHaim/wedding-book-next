import { describe, expect, it, vi } from 'vitest'
import {
    GOMAKE_PRODUCTS, GoMakeError, buildOrder, cleanCosts, createGoMakeClient, createGoMakeHandlers, estimateBookPages, itemKeyFor, printCostFor, purchaseNumberFor, statusWord, summarizeOrderFiles,
} from '@/lib/gomake'

const SECRET = 'test-secret-not-real'
const ORDER_ID = '7a391244-b6ee-476b-be58-f096913ba3b4'

const valid = (extra = {}) => ({
    weddingId: 'abcDEF123456',
    title: 'דנה ויובל',
    bookType: 'hard',
    quantity: 2,
    pages: 40,
    coverPdfUrl: 'https://files.example.org/cover.pdf',
    internalPagesPdfUrl: 'https://files.example.org/interior.pdf',
    addressCity: 'חיפה',
    addressStreet: 'רחוב הדוגמה',
    addressHomeNumber: '12',
    contactName: 'דנה',
    contactPhone: '0500000000',
    ...extra,
})

const response = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body })

describe('buildOrder', () => {
    it('maps the book type to the supplier product code and keeps one stable line', () => {
        const { payload, problems } = buildOrder(valid(), { clientCode: '90001' })
        expect(problems).toEqual([])
        const [item] = payload.items
        expect(item.productId).toBe(GOMAKE_PRODUCTS.hard)
        expect(item.productId).toBe('11052')
        expect(item.key).toBe(itemKeyFor(payload.purchaseNumber))
        expect(payload.purchaseNumber).toBe(purchaseNumberFor('abcDEF123456'))
        expect(payload.clientCode).toBe('90001')
        expect(item).toMatchObject({ quantity: 2, internalPagesNumber: 40, isForTesting: false })
        // one line, no design variants: the guide does not say which file belongs to which
        expect(payload.items).toHaveLength(1)
        // the files go the way the guide's own example sends them: both in fileUrls, cover first, and the
        // two single-file fields left null (set too, they would be two copies of the same files)
        expect(item.fileUrls).toEqual(['https://files.example.org/cover.pdf', 'https://files.example.org/interior.pdf'])
        expect(item.coverPdfUrl).toBeNull()
        expect(item.internalPagesPdfUrl).toBeNull()
    })

    it('follows the guide\'s full example: one work type for the item, and the delivery contact also in the address notes', () => {
        const { payload } = buildOrder(valid({ quantity: 2, title: 'דנה ויובל', contactName: 'דנה', contactPhone: '0500000000' }), { clientCode: '90001' })
        const [item] = payload.items
        // the example lists workTypes beside fileUrls, quantities adding up to the item's
        expect(item.workTypes).toEqual([{ name: item.workName, quantity: 2 }])
        expect(item.workTypes.reduce((sum, w) => sum + w.quantity, 0)).toBe(item.quantity)
        // the guide shows orderContacts only as an empty list, so who receives the book also goes where the example has text
        expect(payload.addressNotes).toContain('דנה')
        expect(payload.addressNotes).toContain('0500000000')
        expect(payload.orderContacts).toHaveLength(1)
    })

    it('maps soft and flat to their own codes', () => {
        expect(buildOrder(valid({ bookType: 'soft' })).payload.items[0].productId).toBe('11051')
        expect(buildOrder(valid({ bookType: 'flat' })).payload.items[0].productId).toBe('11053')
    })

    it('does not send a size unless both sides are given (the unit is not known)', () => {
        expect(buildOrder(valid()).payload.items[0]).not.toHaveProperty('width')
        expect(buildOrder(valid({ width: 20, height: 20 })).payload.items[0]).toMatchObject({ width: 20, height: 20 })
        expect(buildOrder(valid({ width: 20 })).problems.map(p => p.field)).toContain('width')
    })

    it('names what is wrong, field by field', () => {
        const fields = input => buildOrder(input).problems.map(p => p.field)
        expect(fields(valid({ weddingId: '..' }))).toContain('weddingId')
        expect(fields(valid({ bookType: 'tin' }))).toContain('bookType')
        expect(fields(valid({ quantity: 0 }))).toContain('quantity')
        expect(fields(valid({ quantity: 1.5 }))).toContain('quantity')
        expect(fields(valid({ pages: 26 }))).toContain('pages')
        expect(fields(valid({ pages: 20 }))).toContain('pages')
        expect(fields(valid({ coverPdfUrl: 'http://files.example.org/c.pdf' }))).toContain('coverPdfUrl')
        expect(fields(valid({ internalPagesPdfUrl: 'not a link' }))).toContain('internalPagesPdfUrl')
        expect(fields(valid({ addressCity: '' }))).toContain('addressCity')
        expect(fields(valid({ contactPhone: '' }))).toContain('contactName')
    })
})

function makeHandlers(overrides = {}) {
    const store = new Map()
    const client = { createOrder: vi.fn(async () => ORDER_ID), getStatus: vi.fn(async () => ({ orderNumber: 'SO-1', orderStatusCode: 'Open', productionStatus: 'In process', deliveryStatus: 'NotDelivered' })) }
    let n = 0
    const deps = {
        client,
        clientCode: '90001',
        listRecords: async () => [...store.values()].sort((a, b) => b.createdAt - a.createdAt),
        readRecord: async id => store.get(id) || null,
        saveRecord: async (id, record) => { store.set(id, { ...record }) },
        patchRecord: async (id, patch) => { store.set(id, { ...store.get(id), ...patch }) },
        listEvents: async () => [{ id: 'abcDEF123456', title: 'דנה ויובל', eventType: 'wedding', paid: true }],
        randomId: () => String(++n).padStart(24, '0'),
        now: () => 1_000 + n,
        ...overrides,
    }
    return { handlers: createGoMakeHandlers(deps), store, client }
}

describe('print costs', () => {
    const costsDeps = () => {
        let saved = null
        return { readCosts: async () => saved, saveCosts: async value => { saved = value } }
    }
    const EMPTY = { hard: null, soft: null, flat: null }

    it('starts empty: no cost is invented', async () => {
        const { handlers } = makeHandlers(costsDeps())
        expect((await handlers.list()).costs).toEqual(EMPTY)
    })

    it('saves, per book type, the price of the first 24 pages and the price of every 4 more', async () => {
        const { handlers } = makeHandlers(costsDeps())
        const out = await handlers.saveCosts({ costs: { hard: { base: '46', step: '2' }, soft: { base: '', step: '' }, flat: { base: 56.5, step: 6 } } }, { by: 'owner@example.org' })
        const expected = { hard: { base: 46, step: 2 }, soft: null, flat: { base: 56.5, step: 6 } }
        expect(out.costs).toEqual(expected)
        expect((await handlers.list()).costs).toEqual(expected)
    })

    it('still reads a single number as one price for any length (what was saved before)', () => {
        expect(cleanCosts({ hard: '215.5', soft: '', flat: 180 })).toEqual({ hard: { base: 215.5, step: 0 }, soft: null, flat: { base: 180, step: 0 } })
    })

    it('refuses a cost that is not a sensible price and saves nothing', async () => {
        const deps = costsDeps()
        const { handlers } = makeHandlers(deps)
        for (const bad of ['abc', -5, 99999, NaN, { base: 'x', step: 1 }, { base: 40, step: -1 }, { base: 40, step: 500 }, { base: '', step: 2 }]) {
            await expect(handlers.saveCosts({ costs: { hard: bad } }, { by: 'x' })).rejects.toMatchObject({ code: 'BAD_COST' })
        }
        expect(await deps.readCosts()).toBeNull()
    })

    it('ignores any other key in the request', async () => {
        const { handlers } = makeHandlers(costsDeps())
        const out = await handlers.saveCosts({ costs: { hard: { base: 100, step: 1, secret: 5 }, secret: 5 } }, { by: 'x' })
        expect(Object.keys(out.costs).sort()).toEqual(['flat', 'hard', 'soft'])
        expect(Object.keys(out.costs.hard).sort()).toEqual(['base', 'step'])
    })
})

describe('what one book costs to print', () => {
    const costs = { hard: { base: 46, step: 2 }, soft: { base: 40, step: 2 }, flat: null }

    it('is the price of 24 pages plus a step for every 4 pages more', () => {
        expect(printCostFor(costs, 'hard', 24)).toBe(46)
        expect(printCostFor(costs, 'hard', 28)).toBe(48)
        expect(printCostFor(costs, 'hard', 40)).toBe(54)
        expect(printCostFor(costs, 'soft', 66)).toBe(40 + 11 * 2)
    })

    it('rounds a length that is not a whole step up to the next one, and never goes below the base', () => {
        expect(printCostFor(costs, 'hard', 41)).toBe(56)
        expect(printCostFor(costs, 'hard', 12)).toBe(46)
    })

    it('is null while nobody typed a price, or without a usable length or type', () => {
        expect(printCostFor(costs, 'flat', 40)).toBeNull()
        expect(printCostFor(costs, 'hard', 0)).toBeNull()
        expect(printCostFor(costs, 'hard', 'abc')).toBeNull()
        expect(printCostFor(costs, 'spiral', 40)).toBeNull()
        expect(printCostFor(null, 'hard', 40)).toBeNull()
    })

    it('rounds to agorot', () => {
        expect(printCostFor({ hard: { base: 46.1, step: 1.35 } }, 'hard', 40)).toBe(51.5)
    })
})

describe('how long a book is before its files are prepared', () => {
    it('is two pages for each blessing, in steps of 4, never under 24', () => {
        expect(estimateBookPages(0)).toBe(24)
        expect(estimateBookPages(11)).toBe(24)
        expect(estimateBookPages(12)).toBe(24)
        expect(estimateBookPages(13)).toBe(28)
        expect(estimateBookPages(33)).toBe(68)
    })

    it('is null without a number of blessings', () => {
        expect(estimateBookPages(undefined)).toBeNull()
        expect(estimateBookPages(-3)).toBeNull()
    })
})

describe('the newest prepared files of every event', () => {
    const NOW = Date.parse('2026-12-22T12:00:00Z')
    const rec = (weddingId, setId, part, extra = {}) => ({
        id: 'a'.repeat(24), kind: 'order-file', objectPath: `print-orders/${weddingId}/${setId}/${part}.pdf`,
        bookType: 'hard', pages: 40, unit: 'pages', sentAt: '2026-12-20T10:00:00Z', expiresAt: '2027-01-19T10:00:00Z', ...extra,
    })

    it('keeps, per event, the newest set that has both PDFs', () => {
        const out = summarizeOrderFiles([
            rec('eventAAAAAA', 'setOld0001', 'cover', { sentAt: '2026-12-10T10:00:00Z', pages: 32 }),
            rec('eventAAAAAA', 'setOld0001', 'interior', { sentAt: '2026-12-10T10:00:00Z', pages: 32 }),
            rec('eventAAAAAA', 'setNew0001', 'cover'),
            rec('eventAAAAAA', 'setNew0001', 'interior'),
            rec('eventBBBBBB', 'setOnly001', 'cover'),
        ], NOW)
        expect(Object.keys(out)).toEqual(['eventAAAAAA'])
        expect(out.eventAAAAAA).toMatchObject({ bookType: 'hard', pages: 40, unit: 'pages', sentAt: '2026-12-20T10:00:00Z', expiring: false })
    })

    it('ignores expired and failed records and anything that is not an order file', () => {
        const out = summarizeOrderFiles([
            rec('eventAAAAAA', 'setExp0001', 'cover', { expiresAt: '2026-12-01T00:00:00Z' }),
            rec('eventAAAAAA', 'setExp0001', 'interior', { expiresAt: '2026-12-01T00:00:00Z' }),
            rec('eventCCCCCC', 'setBad0001', 'cover', { failed: true }),
            rec('eventCCCCCC', 'setBad0001', 'interior'),
            { id: 'b'.repeat(24), kind: 'zip', objectPath: 'print-sends/eventDDDDDD/x.zip', pages: 40 },
        ], NOW)
        expect(out).toEqual({})
    })

    it('says when the links are about to run out', () => {
        const out = summarizeOrderFiles([
            rec('eventAAAAAA', 'setSoon001', 'cover', { expiresAt: '2026-12-23T12:00:00Z' }),
            rec('eventAAAAAA', 'setSoon001', 'interior'),
        ], NOW)
        expect(out.eventAAAAAA.expiring).toBe(true)
    })
})

describe('the events of the grid', () => {
    it('hands back the events as the server listed them, with the prepared files of each', async () => {
        const events = [{ id: 'abcDEF123456', title: 'דנה ויובל', eventType: 'wedding', paid: true, blessings: 12, date: '2027-01-30' }]
        const { handlers } = makeHandlers({ listEvents: async () => events, fileSummaries: async () => ({ abcDEF123456: { bookType: 'hard', pages: 40, unit: 'pages', sentAt: '2026-12-20T10:00:00Z', expiring: false } }) })
        const out = await handlers.list()
        expect(out.events).toEqual(events)
        expect(out.files.abcDEF123456.pages).toBe(40)
    })

    it('works without a files source', async () => {
        const { handlers } = makeHandlers()
        expect((await handlers.list()).files).toEqual({})
    })
})

const create = (handlers, extra = {}) => handlers.create({ ...valid(), confirm: 'WT-abcDEF123456', ...extra }, { by: 'owner@example.org' })

describe('create', () => {
    it('writes the record before calling the supplier, then stores the order id', async () => {
        const seen = []
        const { handlers, store, client } = makeHandlers()
        client.createOrder.mockImplementation(async () => {
            seen.push([...store.values()].map(r => r.status))
            return ORDER_ID
        })
        const { order } = await create(handlers)
        expect(seen).toEqual([['sending']])
        expect(order).toMatchObject({ status: 'created', orderId: ORDER_ID, purchaseNumber: 'WT-abcDEF123456', quantity: 2 })
    })

    it('keeps no address, phone or file link in the record', async () => {
        const { handlers, store } = makeHandlers()
        await create(handlers)
        const text = JSON.stringify([...store.values()])
        for (const secret of ['0500000000', 'רחוב הדוגמה', 'files.example.org']) expect(text).not.toContain(secret)
    })

    it('refuses without the order number typed back', async () => {
        const { handlers, client } = makeHandlers()
        await expect(create(handlers, { confirm: 'yes' })).rejects.toMatchObject({ code: 'NOT_CONFIRMED' })
        await expect(create(handlers, { confirm: undefined })).rejects.toMatchObject({ code: 'NOT_CONFIRMED' })
        expect(client.createOrder).not.toHaveBeenCalled()
    })

    it('does not call the supplier when something is wrong', async () => {
        const { handlers, client } = makeHandlers()
        await expect(create(handlers, { pages: 7 })).rejects.toMatchObject({ code: 'INVALID' })
        expect(client.createOrder).not.toHaveBeenCalled()
    })

    it('refuses a second order for the same event unless asked on purpose', async () => {
        const { handlers, client } = makeHandlers()
        await create(handlers)
        await expect(create(handlers)).rejects.toMatchObject({ code: 'NOT_CONFIRMED' }) // the second round has its own number
        await expect(create(handlers, { confirm: 'WT-abcDEF123456-2' })).rejects.toMatchObject({ code: 'ALREADY_ORDERED' })
        expect(client.createOrder).toHaveBeenCalledTimes(1)
        const again = await create(handlers, { confirm: 'WT-abcDEF123456-2', again: true })
        expect(again.order.purchaseNumber).toBe('WT-abcDEF123456-2')
        expect(client.createOrder).toHaveBeenCalledTimes(2)
    })

    it('leaves a silent failure unresolved and blocks a blind retry', async () => {
        const { handlers, client, store } = makeHandlers()
        client.createOrder.mockRejectedValueOnce(new GoMakeError('SUPPLIER_DOWN', 502))
        await expect(create(handlers)).rejects.toMatchObject({ code: 'SUPPLIER_DOWN' })
        const [record] = [...store.values()]
        expect(record.status).toBe('sending')
        // the same order number, because nothing was confirmed
        await expect(create(handlers, { confirm: 'WT-abcDEF123456-2' })).rejects.toMatchObject({ code: 'UNRESOLVED' })
        expect(client.createOrder).toHaveBeenCalledTimes(1)
    })

    it('marks a refusal from the supplier as failed, so the order can be sent again', async () => {
        const { handlers, client, store } = makeHandlers()
        client.createOrder.mockRejectedValueOnce(new GoMakeError('SUPPLIER_REJECTED', 422))
        await expect(create(handlers)).rejects.toMatchObject({ code: 'SUPPLIER_REJECTED' })
        expect([...store.values()][0]).toMatchObject({ status: 'failed', error: 'SUPPLIER_REJECTED' })
        const ok = await create(handlers, { confirm: 'WT-abcDEF123456-2' })
        expect(ok.order.status).toBe('created')
    })

    it('is refused while the connection is not configured', async () => {
        const { handlers } = makeHandlers({ client: null })
        await expect(create(handlers)).rejects.toMatchObject({ code: 'NOT_CONFIGURED' })
        const list = await handlers.list()
        expect(list.configured).toBe(false)
    })
})

describe('a test order', () => {
    const TEST = 'WT-abcDEF123456-TEST'

    it('goes with the files like a real one, and says in words not to print it', () => {
        expect(buildOrder(valid(), { clientCode: '90001' }).payload.items[0].isForTesting).toBe(false)
        const test = buildOrder(valid(), { clientCode: '90001', test: true }).payload
        expect(test.items[0].isForTesting).toBe(false) // true stops the supplier's file download
        expect(test.notes).toContain('לא להדפיס')
        expect(test.items[0].workName).toContain('לא להדפיס')
        expect(buildOrder(valid({ test: true }), { clientCode: '90001' }).payload.items[0].isForTesting).toBe(false) // only the handler's own flag counts
    })

    it('has its own number, is sent as a test and is kept as one', async () => {
        const { handlers, store, client } = makeHandlers()
        const out = await create(handlers, { test: true, confirm: TEST })
        expect(out.order).toMatchObject({ status: 'created', purchaseNumber: TEST, test: true })
        expect(client.createOrder.mock.calls[0][0]).toMatchObject({ purchaseNumber: TEST })
        expect(client.createOrder.mock.calls[0][0].items[0]).toMatchObject({ isForTesting: false, key: itemKeyFor(TEST) })
        expect([...store.values()][0].test).toBe(true)
    })

    it('needs its own number to confirm, not the real one', async () => {
        const { handlers, client } = makeHandlers()
        await expect(create(handlers, { test: true })).rejects.toMatchObject({ code: 'NOT_CONFIRMED' })
        expect(client.createOrder).not.toHaveBeenCalled()
    })

    it('does not use up the real order of the event, and the real one does not block a test', async () => {
        const { handlers, client } = makeHandlers()
        await create(handlers, { test: true, confirm: TEST })
        const real = await create(handlers) // still round one, no ALREADY_ORDERED
        expect(real.order).toMatchObject({ purchaseNumber: 'WT-abcDEF123456', status: 'created' })
        expect(real.order.test).toBeFalsy()
        expect(client.createOrder.mock.calls[1][0].items[0].isForTesting).toBe(false)
        const again = await create(handlers, { test: true, confirm: 'WT-abcDEF123456-TEST2' })
        expect(again.order.purchaseNumber).toBe('WT-abcDEF123456-TEST2')
        expect(client.createOrder).toHaveBeenCalledTimes(3)
    })

    it('previews under the test number and shows nothing but the test ones as previous', async () => {
        const { handlers } = makeHandlers()
        await create(handlers) // a real one first
        const out = await handlers.preview({ ...valid(), test: true })
        expect(out.purchaseNumber).toBe(TEST)
        expect(out.payload.items[0].isForTesting).toBe(false)
        expect(out.previous).toEqual([])
    })
})

describe('preview, refresh and resolve', () => {
    it('previews without saving or sending anything', async () => {
        const { handlers, store, client } = makeHandlers()
        const out = await handlers.preview(valid())
        expect(out.problems).toEqual([])
        expect(out.purchaseNumber).toBe('WT-abcDEF123456')
        expect(out.payload.clientCode).toBe('••••')
        expect(store.size).toBe(0)
        expect(client.createOrder).not.toHaveBeenCalled()
    })

    it('reads the status back and keeps it', async () => {
        const { handlers } = makeHandlers()
        const { order } = await create(handlers)
        const out = await handlers.refresh({ id: order.id })
        expect(out.order).toMatchObject({ orderNumber: 'SO-1', orderStatusCode: 'Open', productionStatus: 'In process', deliveryStatus: 'NotDelivered' })
        expect(out.order.checkedAt).toBeGreaterThan(0)
    })

    it('keeps the supplier\'s own words about the order on the record', async () => {
        const { handlers, client, store } = makeHandlers()
        client.getStatus.mockResolvedValueOnce({ orderNumber: 'SO-1', orderStatusCode: 'Open', productionStatus: null, deliveryStatus: null, supplierRaw: '{"itemCounts":{"fail":0}}' })
        const { order } = await create(handlers)
        await handlers.refresh({ id: order.id })
        expect([...store.values()][0].supplierRaw).toBe('{"itemCounts":{"fail":0}}')
        // it is for reading in the database, not for the screen
        expect(JSON.stringify((await handlers.list()).orders)).not.toContain('itemCounts')
    })

    it('closes an order that never came back, either way', async () => {
        const first = makeHandlers()
        first.client.createOrder.mockRejectedValueOnce(new GoMakeError('SUPPLIER_DOWN', 502))
        await expect(create(first.handlers)).rejects.toBeInstanceOf(GoMakeError)
        const [record] = [...first.store.values()]
        const found = await first.handlers.resolve({ id: record.id, orderId: ORDER_ID })
        expect(found.order).toMatchObject({ status: 'created', orderId: ORDER_ID })

        const second = makeHandlers()
        second.client.createOrder.mockRejectedValueOnce(new GoMakeError('SUPPLIER_DOWN', 502))
        await expect(create(second.handlers)).rejects.toBeInstanceOf(GoMakeError)
        const [pending] = [...second.store.values()]
        expect((await second.handlers.resolve({ id: pending.id })).order.status).toBe('failed')
    })
})

describe('the supplier client', () => {
    const client = fetchImpl => createGoMakeClient({ fetchImpl, clientId: 'id-1', clientSecret: SECRET, timeoutMs: 50 })

    it('sends the two headers and the body, and returns the order id', async () => {
        const fetchImpl = vi.fn(async () => response(200, { success: true, data: ORDER_ID }))
        expect(await client(fetchImpl).createOrder({ a: 1 })).toBe(ORDER_ID)
        const [url, init] = fetchImpl.mock.calls[0]
        expect(url).toBe('https://api.gomake.net/api/sales-orders/create')
        expect(init.method).toBe('POST')
        expect(init.headers).toMatchObject({ 'X-Client-Id': 'id-1', 'X-Client-Secret': SECRET })
        expect(JSON.parse(init.body)).toEqual({ a: 1 })
    })

    it('asks the status endpoint with the order id', async () => {
        const fetchImpl = vi.fn(async () => response(200, { success: true, data: { orderId: ORDER_ID, orderNumber: 'SO-9', orderStatusCode: 'Open', productionStatus: 'In process', deliveryStatus: 'NotDelivered' } }))
        const status = await client(fetchImpl).getStatus(ORDER_ID)
        expect(fetchImpl.mock.calls[0][0]).toBe('https://api.gomake.net/api/sales-orders/get-status')
        expect(JSON.parse(fetchImpl.mock.calls[0][1].body)).toEqual({ orderId: ORDER_ID })
        expect(status.orderNumber).toBe('SO-9')
    })

    it('keeps what the supplier says of the order, as text, and never the secret', async () => {
        const data = { orderId: ORDER_ID, orderNumber: 'SO-9', itemCounts: { total: 1, calculating: 0, done: 1, fail: 0 }, deliveryAddress: 'Hod HaSharon' }
        const status = await client(async () => response(200, { success: true, data })).getStatus(ORDER_ID)
        expect(JSON.parse(status.supplierRaw)).toEqual(data)
        expect(status.supplierRaw).not.toContain(SECRET)
        const huge = await client(async () => response(200, { success: true, data: { orderNumber: 'SO-9', note: 'x'.repeat(20000) } })).getStatus(ORDER_ID)
        expect(huge.supplierRaw.length).toBeLessThanOrEqual(6000)
        expect(huge.orderNumber).toBe('SO-9')
    })

    it('turns each failure into a code and never repeats the secret', async () => {
        const codes = async status => client(async () => response(status, { success: false, message: SECRET })).createOrder({}).catch(err => err)
        expect((await codes(401)).code).toBe('SUPPLIER_AUTH')
        expect((await codes(404)).code).toBe('NOT_FOUND')
        expect((await codes(409)).code).toBe('SUPPLIER_REJECTED')
        expect((await codes(500)).code).toBe('SUPPLIER_DOWN')
        const down = await client(async () => { throw new Error(`boom ${SECRET}`) }).createOrder({}).catch(err => err)
        expect(down.code).toBe('SUPPLIER_DOWN')
        expect(JSON.stringify({ message: down.message, code: down.code })).not.toContain(SECRET)
    })

    it('does not accept a success that has no order id', async () => {
        const err = await client(async () => response(200, { success: true, data: null })).createOrder({}).catch(e => e)
        expect(err.code).toBe('SUPPLIER_DOWN')
    })

    it('gives up on a supplier that does not answer', async () => {
        const hang = (url, init) => new Promise((resolve, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted'))))
        const err = await client(hang).createOrder({}).catch(e => e)
        expect(err.code).toBe('SUPPLIER_DOWN')
    })

    it('refuses to call without credentials', async () => {
        const fetchImpl = vi.fn()
        const err = await createGoMakeClient({ fetchImpl, clientId: '', clientSecret: '' }).createOrder({}).catch(e => e)
        expect(err.code).toBe('NOT_CONFIGURED')
        expect(fetchImpl).not.toHaveBeenCalled()
    })

    it('rejects a malformed order id before any call', async () => {
        const fetchImpl = vi.fn()
        const err = await client(fetchImpl).getStatus('../etc').catch(e => e)
        expect(err.code).toBe('BAD_ORDER')
        expect(fetchImpl).not.toHaveBeenCalled()
    })
})

describe('statusWord', () => {
    it('translates the known words and shows others as they came', () => {
        expect(statusWord('In process')).toBe('בייצור')
        expect(statusWord('Whatever')).toBe('Whatever')
        expect(statusWord(null)).toBe('—')
    })
})

// ── the order takes its files from what the print window kept ───────────────
describe('an event with files kept by the print window', () => {
    const DAY = 24 * 60 * 60 * 1000
    const files = (extra = {}) => ({
        setId: 'aabbccddeeff00112233aabb',
        bookType: 'flat',
        pages: 36,
        unit: 'spreads',
        sentAt: '2026-12-22T10:00:00.000Z',
        msLeft: 29 * DAY,
        cover: { link: 'https://app.test/api/print-download/aaaaaaaaaaaaaaaaaaaaaaa1', bytes: 5e6, downloads: 0 },
        interior: { link: 'https://app.test/api/print-download/bbbbbbbbbbbbbbbbbbbbbbb2', bytes: 5e7, downloads: 0 },
        ...extra,
    })
    const withFiles = (extra, overrides) => makeHandlers({ orderFiles: async () => files(extra), ...overrides })

    it('puts both links, the page count and the book type in the order, whatever was typed', async () => {
        const { handlers } = withFiles()
        const { payload, problems } = await handlers.preview(valid({ bookType: 'hard', pages: 40, coverPdfUrl: '', internalPagesPdfUrl: '' }))
        expect(problems).toEqual([])
        expect(payload.items[0]).toMatchObject({
            fileUrls: ['https://app.test/api/print-download/aaaaaaaaaaaaaaaaaaaaaaa1/cover.pdf', 'https://app.test/api/print-download/bbbbbbbbbbbbbbbbbbbbbbb2/pages.pdf'],
            internalPagesNumber: 36,
            productId: GOMAKE_PRODUCTS.flat,
        })
    })

    it('sends the same links when the order is created, and keeps none of them in the record', async () => {
        const { handlers, client, store } = withFiles()
        await create(handlers, { coverPdfUrl: 'https://elsewhere.example/c.pdf', pages: 40, bookType: 'hard' })
        expect(client.createOrder.mock.calls[0][0].items[0]).toMatchObject({
            fileUrls: ['https://app.test/api/print-download/aaaaaaaaaaaaaaaaaaaaaaa1/cover.pdf', 'https://app.test/api/print-download/bbbbbbbbbbbbbbbbbbbbbbb2/pages.pdf'],
            internalPagesNumber: 36,
            productId: GOMAKE_PRODUCTS.flat,
        })
        expect(JSON.stringify([...store.values()])).not.toContain('print-download')
        expect([...store.values()][0]).toMatchObject({ bookType: 'flat', pages: 36 })
    })

    it('refuses to order when the links are about to stop working, and sends nothing', async () => {
        const { handlers, client, store } = withFiles({ msLeft: 1 * DAY })
        await expect(create(handlers)).rejects.toMatchObject({ code: 'FILES_EXPIRING' })
        expect(client.createOrder).not.toHaveBeenCalled()
        expect(store.size).toBe(0)
    })

    it('still shows the preview when the links are about to stop, so the screen can say so', async () => {
        const { handlers } = withFiles({ msLeft: 1 * DAY })
        const out = await handlers.preview(valid())
        expect(out.files).toMatchObject({ expiring: true })
    })

    it('hands the screen what it needs to show: type, pages, unit, when, and whether the supplier opened them', async () => {
        const { handlers } = withFiles({ cover: { link: 'https://app.test/api/print-download/aaaaaaaaaaaaaaaaaaaaaaa1', bytes: 5e6, downloads: 2, lastDownloadAt: '2026-12-23T08:00:00.000Z' } })
        const { files: shown } = await handlers.files({ weddingId: 'abcDEF123456' })
        expect(shown).toMatchObject({ bookType: 'flat', pages: 36, unit: 'spreads', expiring: false, cover: { downloads: 2, lastDownloadAt: '2026-12-23T08:00:00.000Z' } })
        expect(shown.cover.bytes).toBe(5e6)
    })

    it('says null for an event with no files, and refuses an id that is not one', async () => {
        const { handlers } = makeHandlers({ orderFiles: async () => null })
        expect(await handlers.files({ weddingId: 'abcDEF123456' })).toEqual({ files: null })
        await expect(handlers.files({ weddingId: '../x' })).rejects.toMatchObject({ code: 'BAD_EVENT' })
    })

    // The kept files know the book's size (the print window's own pick), so the order says it without anyone typing it.
    it('sends the size the files were made for, whatever was typed', async () => {
        const { handlers } = withFiles({ size: { w: 20, h: 20 } })
        const { payload } = await handlers.preview(valid({ width: 99, height: 99 }))
        expect(payload.items[0]).toMatchObject({ width: 20, height: 20 })
    })

    // The files carry the supplier's mark with the copies printed inside, so the order's quantity is theirs too.
    it('orders the copies the files were marked for, whatever was typed', async () => {
        const { handlers } = withFiles({ orderNumber: '12355', copies: 5 })
        const { payload } = await handlers.preview(valid({ quantity: 2 }))
        expect(payload.items[0].quantity).toBe(5)
        expect(payload.items[0].workTypes[0].quantity).toBe(5)
    })

    it('keeps the typed copies for files that came without a mark', async () => {
        const { handlers } = withFiles({ orderNumber: null, copies: null })
        const { payload } = await handlers.preview(valid({ quantity: 3 }))
        expect(payload.items[0].quantity).toBe(3)
    })

    it('shows the screen our order number and the copies the files were marked for', async () => {
        const { handlers } = withFiles({ orderNumber: '12355', copies: 5 })
        const { files: shown } = await handlers.files({ weddingId: 'abcDEF123456' })
        expect(shown).toMatchObject({ orderNumber: '12355', copies: 5 })
    })

    it('says null for both when the files were made before the mark', async () => {
        const { handlers } = withFiles({ orderNumber: null, copies: null })
        const { files: shown } = await handlers.files({ weddingId: 'abcDEF123456' })
        expect(shown).toMatchObject({ orderNumber: null, copies: null })
    })

    it('keeps a typed size for files that came without one', async () => {
        const { handlers } = withFiles({ size: null })
        const { payload } = await handlers.preview(valid({ width: 21, height: 21 }))
        expect(payload.items[0]).toMatchObject({ width: 21, height: 21 })
    })

    // The supplier names the files by its own order number, which exists only once the order does.
    describe('tagging the files with the supplier\'s order number', () => {
        const ids = { cover: { id: 'aaaaaaaaaaaaaaaaaaaaaaa1' }, interior: { id: 'bbbbbbbbbbbbbbbbbbbbbbb2' } }
        const kept = () => files({ cover: { ...files().cover, ...ids.cover }, interior: { ...files().interior, ...ids.interior } })
        const tagging = overrides => {
            const tagOrderFiles = vi.fn(async () => 2)
            return { tagOrderFiles, ...makeHandlers({ orderFiles: async () => kept(), tagOrderFiles, ...overrides }) }
        }

        it('asks for the order number as soon as the order exists and tags both files with it', async () => {
            const { handlers, client, store, tagOrderFiles } = tagging()
            const { order } = await create(handlers)
            expect(client.getStatus).toHaveBeenCalledWith(ORDER_ID)
            expect(tagOrderFiles).toHaveBeenCalledWith({ ids: ['aaaaaaaaaaaaaaaaaaaaaaa1', 'bbbbbbbbbbbbbbbbbbbbbbb2'], orderNumber: 'SO-1' })
            expect(store.get(order.id)).toMatchObject({ orderNumber: 'SO-1', status: 'created' })
        })

        it('does not lose the order when the status cannot be read yet', async () => {
            const { handlers, client, store, tagOrderFiles } = tagging()
            client.getStatus.mockRejectedValueOnce(new GoMakeError('SUPPLIER_DOWN', 502))
            const { order } = await create(handlers)
            expect(order.status).toBe('created')
            expect(tagOrderFiles).not.toHaveBeenCalled()
            expect(store.get(order.id).status).toBe('created')
        })

        it('does not tag when the supplier has not given a number yet, and a refresh tags later', async () => {
            const { handlers, client, tagOrderFiles } = tagging()
            client.getStatus.mockResolvedValueOnce({ orderNumber: null, orderStatusCode: 'Open', productionStatus: null, deliveryStatus: null })
            const { order } = await create(handlers)
            expect(tagOrderFiles).not.toHaveBeenCalled()
            await handlers.refresh({ id: order.id })
            expect(tagOrderFiles).toHaveBeenCalledWith({ ids: ['aaaaaaaaaaaaaaaaaaaaaaa1', 'bbbbbbbbbbbbbbbbbbbbbbb2'], orderNumber: 'SO-1' })
        })

        it('works without files, and without the tagging wired', async () => {
            const { handlers } = makeHandlers({ orderFiles: async () => null })
            await expect(create(handlers)).resolves.toMatchObject({ order: { status: 'created' } })
            const bare = makeHandlers({ orderFiles: async () => kept() })
            await expect(create(bare.handlers)).resolves.toMatchObject({ order: { status: 'created' } })
        })

        it('keeps the file ids on the record but never shows them on the screen', async () => {
            const { handlers, store } = tagging()
            const { order } = await create(handlers)
            expect(store.get(order.id).fileIds).toEqual(['aaaaaaaaaaaaaaaaaaaaaaa1', 'bbbbbbbbbbbbbbbbbbbbbbb2'])
            const listed = await handlers.list()
            expect(JSON.stringify(listed)).not.toContain('aaaaaaaaaaaaaaaaaaaaaaa1')
        })
    })

    it('keeps typed links working for an event with no files', async () => {
        const { handlers, client } = makeHandlers({ orderFiles: async () => null })
        await create(handlers)
        expect(client.createOrder.mock.calls[0][0].items[0]).toMatchObject({ fileUrls: ['https://files.example.org/cover.pdf', 'https://files.example.org/interior.pdf'], internalPagesNumber: 40 })
    })
})

describe('one order of several books (30.12, the owner)', () => {
    const DAY = 24 * 60 * 60 * 1000
    const link = (n, part) => `https://app.test/api/print-download/${String(n).repeat(23)}${part}`
    const set = (item, bookType, w) => ({
        setId: `aabbccddeeff00112233aa0${item}`, bookType, pages: 24, unit: bookType === 'flat' ? 'spreads' : 'pages',
        size: { w, h: w }, orderNumber: '10006', copies: 1, item, total: 4, sentAt: `2026-12-30T1${item}:00:00.000Z`, msLeft: 29 * DAY,
        cover: { id: `${'c'.repeat(23)}${item}`, link: link(item, 'c'), bytes: 5e6, downloads: 0 },
        interior: { id: `${'d'.repeat(23)}${item}`, link: link(item, 'p'), bytes: 5e7, downloads: 0 },
    })
    const four = [set(1, 'hard', 20), set(2, 'hard', 29), set(3, 'flat', 20), set(4, 'flat', 29)]
    const kept = (items = four) => ({ ...items[items.length - 1], items, complete: items.length === 4, msLeft: 29 * DAY })

    it('sends one order with a line per book, each named by its full mark, its size and its own files', async () => {
        const tagOrderFiles = vi.fn(async () => 8)
        const { handlers, client, store } = makeHandlers({ orderFiles: async () => kept(), tagOrderFiles })
        await create(handlers)
        const sent = client.createOrder.mock.calls[0][0]
        expect(client.createOrder).toHaveBeenCalledTimes(1)
        expect(sent.items.map(i => [i.workName, i.productId, i.width, i.height, i.quantity, i.internalPagesNumber])).toEqual([
            ['Wd_10006_01_04_01', GOMAKE_PRODUCTS.hard, 20, 20, 1, 24],
            ['Wd_10006_02_04_01', GOMAKE_PRODUCTS.hard, 29, 29, 1, 24],
            ['Wd_10006_03_04_01', GOMAKE_PRODUCTS.flat, 20, 20, 1, 24],
            ['Wd_10006_04_04_01', GOMAKE_PRODUCTS.flat, 29, 29, 1, 24],
        ])
        expect(sent.items[1].fileUrls).toEqual([`${link(2, 'c')}/cover.pdf`, `${link(2, 'p')}/pages.pdf`])
        expect(new Set(sent.items.map(i => i.key)).size).toBe(4)
        expect(sent.items[0].workTypes).toEqual([{ name: 'Wd_10006_01_04_01', quantity: 1 }])
        const record = [...store.values()][0]
        expect(record.items).toHaveLength(4)
        expect(record.items.map(b => [b.bookType, b.workName, b.size?.w])).toEqual([
            ['hard', 'Wd_10006_01_04_01', 20], ['hard', 'Wd_10006_02_04_01', 29], ['flat', 'Wd_10006_03_04_01', 20], ['flat', 'Wd_10006_04_04_01', 29],
        ])
        expect(JSON.stringify(record)).not.toContain('print-download')
        expect(tagOrderFiles.mock.calls[0][0].ids).toHaveLength(8)
    })

    it('refuses to send while a book of the order is not made yet', async () => {
        const { handlers, client } = makeHandlers({ orderFiles: async () => kept(four.slice(0, 3)) })
        await expect(create(handlers)).rejects.toMatchObject({ code: 'INVALID' })
        expect(client.createOrder).not.toHaveBeenCalled()
        const { problems } = await handlers.preview(valid())
        expect(problems.map(p => p.field)).toContain('items')
    })

    it('names a one-book order by its mark too', async () => {
        const { handlers } = makeHandlers({ orderFiles: async () => ({ ...set(1, 'hard', 20), total: 1, item: 1 }) })
        const { payload } = await handlers.preview(valid())
        expect(payload.items).toHaveLength(1)
        expect(payload.items[0].workName).toBe('Wd_10006_01_01_01')
    })
})

describe('the stage of a book, set by hand', () => {
    it('writes the marks of the stage on the event and says what it did', async () => {
        const setStage = vi.fn(async () => true)
        const { handlers } = makeHandlers({ setStage })
        const out = await handlers.setStage({ weddingId: 'abcDEF123456', stage: 'shipped' }, { by: 'owner@example.org' })
        expect(setStage).toHaveBeenCalledWith('abcDEF123456', { printOrderedAt: true, shippedAt: true, deliveredAt: false })
        expect(out).toEqual({ stage: 'shipped' })
    })

    it('clears the marks to go back to "not prepared"', async () => {
        const setStage = vi.fn(async () => true)
        const { handlers } = makeHandlers({ setStage })
        await handlers.setStage({ weddingId: 'abcDEF123456', stage: 'none' })
        expect(setStage).toHaveBeenCalledWith('abcDEF123456', { printOrderedAt: false, shippedAt: false, deliveredAt: false })
    })

    it('refuses a stage it does not know and an event id that is not one, before touching anything', async () => {
        const setStage = vi.fn(async () => true)
        const { handlers } = makeHandlers({ setStage })
        await expect(handlers.setStage({ weddingId: 'abcDEF123456', stage: 'closed' })).rejects.toMatchObject({ code: 'BAD_STAGE', status: 400 })
        await expect(handlers.setStage({ weddingId: '../x', stage: 'shipped' })).rejects.toMatchObject({ code: 'BAD_EVENT', status: 400 })
        await expect(handlers.setStage({ weddingId: '', stage: 'shipped' })).rejects.toMatchObject({ code: 'BAD_EVENT' })
        expect(setStage).not.toHaveBeenCalled()
    })

    it('says so when the event is not there', async () => {
        const { handlers } = makeHandlers({ setStage: async () => false })
        await expect(handlers.setStage({ weddingId: 'abcDEF123456', stage: 'ordered' })).rejects.toMatchObject({ code: 'BAD_EVENT', status: 404 })
    })

    it('never sends anything to the supplier', async () => {
        const { handlers, client } = makeHandlers({ setStage: async () => true })
        await handlers.setStage({ weddingId: 'abcDEF123456', stage: 'ordered' })
        expect(client.createOrder).not.toHaveBeenCalled()
        expect(client.getStatus).not.toHaveBeenCalled()
    })
})
