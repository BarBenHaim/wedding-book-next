// "Send to the printer": the ZIP goes to Storage by a signed address and the
// printer gets a download link by e-mail. These tests run the handlers with
// fake Storage and a fake mailbox: nothing is uploaded and nothing is sent.
import { describe, expect, it, vi } from 'vitest'
import { SUPPLIER } from '@/lib/printSpecs'
import { LINK_DAYS, PrintSendError, buildPrintMail, createPrintSendHandlers, orderFileName, summaryFromFilename } from '@/lib/printSend'

const NOW = Date.UTC(2026, 11, 6, 9, 0, 0)
const OWNER = 'owner@example.test'

function setup({ exists = true, size = 90 * 1024 * 1024 } = {}) {
    const sent = []
    const logged = []
    const touched = []
    const store = new Map()
    const files = []
    const deps = {
        fileForPath: path => {
            const file = {
                path,
                exists: async () => [exists],
                getMetadata: async () => [{ size: String(size) }],
            }
            files.push(file)
            return file
        },
        signWrite: vi.fn(async (file, { contentType, expires }) => `https://storage.test/put/${file.path}?type=${contentType}&exp=${expires}`),
        signRead: vi.fn(async (file, { expires }) => `https://storage.test/get/${file.path}?exp=${expires}`),
        sendMail: async message => { sent.push(message) },
        saveSend: async (id, record) => { logged.push({ id, ...record }); store.set(id, record) },
        readSend: async id => store.get(id) || null,
        listSends: async weddingId => [...store.entries()].filter(([, r]) => r.weddingId === weddingId).map(([id, r]) => ({ id, ...r })),
        touchSend: async (id, patch) => { touched.push({ id, ...patch }); store.set(id, { ...(store.get(id) || {}), ...patch }) },
        randomId: () => 'abcdef0123456789abcdef01',
        now: () => NOW,
        mailFrom: '"Wedding Tales" <mail@example.test>',
        owner: OWNER,
        baseUrl: 'https://app.test',
    }
    return { handlers: createPrintSendHandlers(deps), deps, sent, logged, touched, store }
}

const PATH = 'print-sends/evt12345/abcdef0123456789abcdef01/print-Dalia-hard-20x20-64p-pages.zip'
const SUMMARY = { title: 'דליה', albumName: 'ספר הברכות של דליה', typeLabel: 'כרומו קשה', size: '20×20', pages: 64, files: 68, unit: 'pages', cover: true, spineMm: 10 }

describe('the printer', () => {
    it('is Top Print, at the address the owner gave', () => {
        expect(SUPPLIER.name).toBe('טופ פרינט')
        expect(SUPPLIER.email).toBe('shay@top-album.co.il')
    })
})

describe('prepare: the address the browser uploads to', () => {
    it('signs a one-hour write for a zip under the event folder', async () => {
        const { handlers, deps } = setup()
        const out = await handlers.prepare({ weddingId: 'evt12345', filename: 'print-Dalia-hard-20x20-64p-pages.zip' })
        expect(out.objectPath).toBe(PATH)
        expect(out.contentType).toBe('application/zip')
        expect(out.uploadUrl.startsWith('https://')).toBe(true)
        expect(deps.signWrite.mock.calls[0][1]).toEqual({ contentType: 'application/zip', expires: NOW + 60 * 60 * 1000 })
    })

    it.each([
        ['an event id that climbs out of its folder', { weddingId: '../x', filename: 'a.zip' }, 'BAD_EVENT'],
        ['a missing event', { filename: 'a.zip' }, 'BAD_EVENT'],
        ['a file that is not a zip', { weddingId: 'evt12345', filename: 'a.exe' }, 'BAD_FILENAME'],
        ['a name with a slash', { weddingId: 'evt12345', filename: '../a.zip' }, 'BAD_FILENAME'],
    ])('refuses %s', async (_name, input, code) => {
        const { handlers, deps } = setup()
        await expect(handlers.prepare(input)).rejects.toMatchObject({ code })
        expect(deps.signWrite).not.toHaveBeenCalled()
    })
})

describe('send: the mail to the printer', () => {
    it('mails the printer a short link of ours and copies the owner', async () => {
        const { handlers, sent, logged, deps } = setup()
        const out = await handlers.send({ objectPath: PATH, summary: SUMMARY }, { by: OWNER })
        expect(out).toMatchObject({ ok: true, to: 'shay@top-album.co.il', cc: OWNER, linkDays: LINK_DAYS, link: 'https://app.test/api/print-download/abcdef0123456789abcdef01' })
        expect(sent).toHaveLength(1)
        expect(sent[0]).toMatchObject({ to: 'shay@top-album.co.il', cc: OWNER, replyTo: OWNER })
        // no storage address in the mail: it is short, and it is on our domain
        expect(sent[0].text).toContain('https://app.test/api/print-download/abcdef0123456789abcdef01')
        expect(sent[0].text).not.toContain('storage.test')
        // the window can offer the same finished text to copy
        expect(out.text).toBe(sent[0].text)
        expect(out.subject).toBe(sent[0].subject)
        expect(deps.signRead).not.toHaveBeenCalled()
        expect(logged).toEqual([expect.objectContaining({ id: 'abcdef0123456789abcdef01', weddingId: 'evt12345', to: 'shay@top-album.co.il', supplier: 'top-print', by: OWNER, bytes: 90 * 1024 * 1024, downloads: 0, expiresAt: new Date(NOW + LINK_DAYS * 86400000).toISOString() })])
    })

    it('only ever writes to the printer, whatever the request holds', async () => {
        const { handlers, sent } = setup()
        await handlers.send({ objectPath: PATH, summary: SUMMARY, to: 'someone@else.test', cc: 'x@y.test' }, {})
        expect(sent[0].to).toBe('shay@top-album.co.il')
        expect(sent[0].cc).toBe(OWNER)
    })

    it.each([
        ['another folder of the bucket', 'weddings/evt12345/photo.zip'],
        ['a path that climbs', 'print-sends/evt12345/abcdef0123456789abcdef01/../../secret.zip'],
        ['a file that is not a zip', 'print-sends/evt12345/abcdef0123456789abcdef01/a.jpg'],
        ['nothing', ''],
    ])('refuses %s', async (_name, objectPath) => {
        const { handlers, sent } = setup()
        await expect(handlers.send({ objectPath, summary: SUMMARY })).rejects.toMatchObject({ code: 'BAD_OBJECT' })
        expect(sent).toEqual([])
    })

    it('sends nothing when the upload never arrived', async () => {
        const { handlers, sent, logged } = setup({ exists: false })
        await expect(handlers.send({ objectPath: PATH, summary: SUMMARY })).rejects.toMatchObject({ code: 'NOT_UPLOADED' })
        expect(sent).toEqual([])
        expect(logged).toEqual([])
    })

    it('sends nothing for an empty file', async () => {
        const { handlers, sent } = setup({ size: 12 })
        await expect(handlers.send({ objectPath: PATH, summary: SUMMARY })).rejects.toMatchObject({ code: 'EMPTY_FILE' })
        expect(sent).toEqual([])
    })

    it('closes the link again when the mail failed', async () => {
        const { deps, touched, store } = setup()
        deps.sendMail = async () => { throw new Error('smtp down') }
        const failing = createPrintSendHandlers(deps)
        await expect(failing.send({ objectPath: PATH, summary: SUMMARY })).rejects.toThrow('smtp down')
        expect(touched).toEqual([expect.objectContaining({ failed: true })])
        expect(await failing.download('abcdef0123456789abcdef01')).toBeNull()
        expect(store.size).toBe(1)
    })
})

describe('send from the owner\'s own mailbox', () => {
    it('sends nothing, but makes the link and hands back the finished message', async () => {
        const { handlers, sent, logged, deps } = setup()
        const out = await handlers.send({ objectPath: PATH, summary: SUMMARY, mode: 'compose' }, { by: OWNER })
        expect(sent).toEqual([])
        expect(out).toMatchObject({ ok: true, mode: 'compose', to: 'shay@top-album.co.il', owner: OWNER, link: 'https://app.test/api/print-download/abcdef0123456789abcdef01' })
        expect(out.subject).toBe('קבצים להדפסה: ספר הברכות של דליה')
        expect(out.text).toContain(out.link)
        // the link is a real one: recorded, and it opens
        expect(logged).toHaveLength(1)
        expect(await handlers.download('abcdef0123456789abcdef01')).toContain('https://storage.test/get/')
        expect(deps.signRead).toHaveBeenCalledTimes(1)
    })

    it('keeps the same checks: no file, no link', async () => {
        const { handlers, logged } = setup({ exists: false })
        await expect(handlers.send({ objectPath: PATH, summary: SUMMARY, mode: 'compose' })).rejects.toMatchObject({ code: 'NOT_UPLOADED' })
        expect(logged).toEqual([])
    })

    it('treats any other mode as the normal mail', async () => {
        const { handlers, sent } = setup()
        await handlers.send({ objectPath: PATH, summary: SUMMARY, mode: 'whatever' })
        expect(sent).toHaveLength(1)
    })
})

describe('list: packages already uploaded for an event', () => {
    const FILE = 'print-אור_ויובל-flat-20x20-40p-spreads.zip'
    const OBJ = `print-sends/evt12345/abcdef0123456789abcdef01/${FILE}`
    const record = extra => ({ weddingId: 'evt12345', objectPath: OBJ, filename: FILE, bytes: 50 * 1024 * 1024, sentAt: new Date(NOW - 1000).toISOString(), expiresAt: new Date(NOW + 5 * 86400000).toISOString(), downloads: 2, ...extra })

    it('gives each package its short link and the finished message, even without a stored summary', async () => {
        const { handlers, deps, store } = setup()
        store.set('aaaaaaaaaaaaaaaaaaaaaaaa', record())
        const { items, owner, to } = await handlers.list({ weddingId: 'evt12345' })
        expect(owner).toBe(OWNER)
        expect(to).toBe('shay@top-album.co.il')
        expect(items).toHaveLength(1)
        expect(items[0]).toMatchObject({ link: 'https://app.test/api/print-download/aaaaaaaaaaaaaaaaaaaaaaaa', downloads: 2, title: 'ספר הברכות של אור ויובל' })
        expect(items[0].subject).toBe('קבצים להדפסה: ספר הברכות של אור ויובל')
        for (const part of ['שטוח', '20×20 ס"מ', '40', 'כפולות', 'https://app.test/api/print-download/aaaaaaaaaaaaaaaaaaaaaaaa']) expect(items[0].text).toContain(part)
        expect(deps.signRead).not.toHaveBeenCalled()
    })

    it('keeps the newest link per file and skips finished, failed and foreign records', async () => {
        const { handlers, store } = setup()
        store.set('aaaaaaaaaaaaaaaaaaaaaaaa', record({ sentAt: new Date(NOW - 5000).toISOString() }))
        store.set('bbbbbbbbbbbbbbbbbbbbbbbb', record({ sentAt: new Date(NOW - 1000).toISOString() }))
        store.set('cccccccccccccccccccccccc', record({ expiresAt: new Date(NOW - 1).toISOString() }))
        store.set('dddddddddddddddddddddddd', record({ failed: true }))
        store.set('eeeeeeeeeeeeeeeeeeeeeeee', record({ weddingId: 'other-event' }))
        store.set('ffffffffffffffffffffffff', record({ objectPath: 'weddings/evt12345/x.zip' }))
        const { items } = await handlers.list({ weddingId: 'evt12345' })
        expect(items.map(i => i.id)).toEqual(['bbbbbbbbbbbbbbbbbbbbbbbb'])
    })

    it('says when the link stops, from the record', async () => {
        const { handlers, store } = setup()
        store.set('aaaaaaaaaaaaaaaaaaaaaaaa', record({ expiresAt: new Date(Date.UTC(2026, 11, 20, 9)).toISOString() }))
        const { items } = await handlers.list({ weddingId: 'evt12345' })
        expect(items[0].text).toContain('הקישור תקף עד 20.12.2026')
    })

    it('refuses an event id that is not one', async () => {
        const { handlers } = setup()
        await expect(handlers.list({ weddingId: '../x' })).rejects.toMatchObject({ code: 'BAD_EVENT' })
    })

    it('reads a package back from its file name', () => {
        expect(summaryFromFilename(FILE)).toMatchObject({ title: 'אור ויובל', typeLabel: 'שטוח', size: '20×20', pages: 40, unit: 'spreads' })
        expect(summaryFromFilename('weird.zip')).toEqual({})
    })
})

describe('download: the printer opens the link', () => {
    const ID = 'abcdef0123456789abcdef01'

    it('signs a ten-minute storage address and counts the open', async () => {
        const { handlers, deps, touched } = setup()
        await handlers.send({ objectPath: PATH, summary: SUMMARY }, { by: OWNER })
        const url = await handlers.download(ID)
        expect(url).toBe(`https://storage.test/get/${PATH}?exp=${NOW + 10 * 60 * 1000}`)
        expect(deps.signRead).toHaveBeenCalledTimes(1)
        expect(touched).toEqual([expect.objectContaining({ id: ID, downloads: 1 })])
    })

    it('stops working after the link days', async () => {
        const { handlers, deps } = setup()
        await handlers.send({ objectPath: PATH, summary: SUMMARY })
        deps.now = () => NOW + (LINK_DAYS * 24 + 1) * 60 * 60 * 1000
        expect(await handlers.download(ID)).toBeNull()
    })

    it.each([['an unknown id', 'ffffffffffffffffffffffff'], ['a short id', 'abc'], ['a path', '../x'], ['nothing', undefined]])('answers nothing for %s', async (_name, id) => {
        const { handlers, deps } = setup()
        expect(await handlers.download(id)).toBeNull()
        expect(deps.signRead).not.toHaveBeenCalled()
    })

    it('answers nothing when the file has gone from Storage', async () => {
        const { handlers, deps } = setup()
        await handlers.send({ objectPath: PATH, summary: SUMMARY })
        const gone = setup({ exists: false })
        await gone.deps.saveSend(ID, { objectPath: PATH, expiresAt: new Date(NOW + 1e9).toISOString() })
        expect(await createPrintSendHandlers(gone.deps).download(ID)).toBeNull()
        expect(handlers).toBeTruthy()
        expect(deps).toBeTruthy()
    })
})

describe('the mail text', () => {
    const mail = buildPrintMail({ summary: { ...SUMMARY, format: 'pdf' }, link: 'https://storage.test/get/x?a=1&b=2', bytes: 90 * 1024 * 1024, owner: OWNER, now: new Date(NOW) })

    it('says what is in the box, in Hebrew, with the link', () => {
        expect(mail.subject).toBe('קבצים להדפסה: ספר הברכות של דליה')
        for (const part of ['כרומו קשה', '20×20 ס"מ', '64', '10 מ"מ', '90 MB', 'cover.pdf', 'https://storage.test/get/x?a=1&b=2']) {
            expect(mail.text).toContain(part)
        }
        expect(mail.html).toContain('href="https://storage.test/get/x?a=1&amp;b=2"')
    })

    it('names the PDFs for a package made as PDFs', () => {
        expect(mail.text).toContain('קבצי PDF')
        expect(mail.text).not.toContain('cover_wrap.jpg')
    })

    it('keeps the old wording for a package of JPGs made before the PDFs', () => {
        const old = buildPrintMail({ summary: { ...SUMMARY, files: 68 }, link: 'https://storage.test/get/x', bytes: 90 * 1024 * 1024, owner: OWNER, now: new Date(NOW) })
        expect(old.text).toContain('68 קבצים')
        expect(old.text).toContain('cover_wrap.jpg')
        expect(old.text).not.toContain('PDF')
    })

    it('says when the link stops working', () => {
        expect(mail.text).toContain('הקישור תקף עד')
        expect(mail.text).toContain(OWNER)
    })

    it('never lets text from the owner\'s window into the html as markup', () => {
        const evil = buildPrintMail({
            summary: { ...SUMMARY, albumName: '<script>alert(1)</script>"x"' },
            link: 'https://storage.test/get/x', bytes: 5 * 1024 * 1024, owner: OWNER, now: new Date(NOW),
        })
        expect(evil.html).not.toContain('<script>')
        expect(evil.html).toContain('&lt;script&gt;')
    })

    it('copes with a summary that holds nothing', () => {
        const bare = buildPrintMail({ summary: {}, link: 'https://storage.test/get/x', bytes: 2048, owner: OWNER, now: new Date(NOW) })
        expect(bare.subject).toBe('קבצים להדפסה: ספר ברכות')
        expect(bare.text).toContain('https://storage.test/get/x')
    })
})

describe('errors', () => {
    it('carry a code and a status the route can answer with', () => {
        const error = new PrintSendError('TOO_BIG', 413)
        expect(error).toMatchObject({ code: 'TOO_BIG', status: 413 })
    })
})

// ── the book's two PDFs, kept for an order at the print supplier ─────────────
// Not the ZIP: the order screen hands the supplier two links, one per file, and
// the supplier's system fetches them on its own time. Same short link as the
// ZIP (/api/print-download/<id>), so each open signs a fresh address.
describe('order files: the cover and the pages as two PDFs', () => {
    const SET = 'aabbccddeeff00112233aabb'
    const COVER = `print-orders/evt12345/${SET}/cover.pdf`
    const INTERIOR = `print-orders/evt12345/${SET}/interior.pdf`
    const DAY = 24 * 60 * 60 * 1000

    // every record gets its own id, as in the real wiring
    function orderSetup(options) {
        const made = setup(options)
        let n = 0
        made.deps.randomId = () => `${String(++n).padStart(2, '0')}cdef0123456789abcdef`.slice(0, 24).padEnd(24, '0')
        return made
    }
    const finish = (handlers, extra = {}) => handlers.finishOrderFiles({ weddingId: 'evt12345', setId: SET, bookType: 'hard', pages: 40, unit: 'pages', ...extra }, { by: OWNER })

    it('signs one hour of writing for each PDF under its own folder', async () => {
        const { handlers, deps } = orderSetup()
        deps.randomId = () => SET
        const out = await handlers.prepareOrderFiles({ weddingId: 'evt12345' })
        expect(out.setId).toBe(SET)
        expect(out.files.cover.objectPath).toBe(COVER)
        expect(out.files.interior.objectPath).toBe(INTERIOR)
        expect(out.files.cover.uploadUrl.startsWith('https://')).toBe(true)
        expect(deps.signWrite).toHaveBeenCalledTimes(2)
        for (const call of deps.signWrite.mock.calls) expect(call[1]).toEqual({ contentType: 'application/pdf', expires: NOW + 60 * 60 * 1000 })
    })

    it('refuses an event id that is not one, and signs nothing', async () => {
        const { handlers, deps } = orderSetup()
        await expect(handlers.prepareOrderFiles({ weddingId: '../x' })).rejects.toMatchObject({ code: 'BAD_EVENT' })
        expect(deps.signWrite).not.toHaveBeenCalled()
    })

    it('after the upload, keeps one record per PDF and gives each its short link', async () => {
        const { handlers, logged } = orderSetup()
        const out = await finish(handlers)
        expect(out.setId).toBe(SET)
        expect(out.cover.link).toMatch(/^https:\/\/app\.test\/api\/print-download\/[a-f0-9]{24}$/)
        expect(out.interior.link).toMatch(/^https:\/\/app\.test\/api\/print-download\/[a-f0-9]{24}$/)
        expect(out.cover.link).not.toBe(out.interior.link)
        expect(logged).toHaveLength(2)
        expect(logged.map(r => r.objectPath).sort()).toEqual([COVER, INTERIOR])
        expect(logged[0]).toMatchObject({ kind: 'order-file', weddingId: 'evt12345', setId: SET, bookType: 'hard', pages: 40, unit: 'pages', downloads: 0, by: OWNER })
    })

    it('does not accept a path from the request: the folder comes from the event and the set', async () => {
        const { handlers, logged } = orderSetup()
        await finish(handlers, { objectPath: 'print-sends/other/x/y.zip', cover: 'x' })
        expect(logged.every(r => r.objectPath.startsWith(`print-orders/evt12345/${SET}/`))).toBe(true)
    })

    it('refuses when either PDF never arrived, and keeps nothing', async () => {
        const { handlers, deps, logged } = orderSetup()
        deps.fileForPath = path => ({ path, exists: async () => [!path.endsWith('interior.pdf')], getMetadata: async () => [{ size: '5000000' }] })
        await expect(finish(handlers)).rejects.toMatchObject({ code: 'NOT_UPLOADED' })
        expect(logged).toHaveLength(0)
    })

    it('refuses an empty PDF', async () => {
        const { handlers, logged } = orderSetup({ size: 10 })
        await expect(finish(handlers)).rejects.toMatchObject({ code: 'EMPTY_FILE' })
        expect(logged).toHaveLength(0)
    })

    it.each([
        ['a set id that climbs out', { setId: '../x' }, 'BAD_SET'],
        ['a missing set id', { setId: undefined }, 'BAD_SET'],
        ['a book type we do not print', { bookType: 'tin' }, 'BAD_BOOK'],
        ['a page count off the steps of four', { pages: 26 }, 'BAD_BOOK'],
        ['fewer pages than the supplier takes', { pages: 20 }, 'BAD_BOOK'],
        ['a unit that is neither pages nor spreads', { unit: 'rolls' }, 'BAD_BOOK'],
        ['an event id that is not one', { weddingId: '..' }, 'BAD_EVENT'],
    ])('refuses %s', async (_name, extra, code) => {
        const { handlers, logged } = orderSetup()
        await expect(finish(handlers, extra)).rejects.toMatchObject({ code })
        expect(logged).toHaveLength(0)
    })

    it('finds the newest set whose two PDFs are both still linked', async () => {
        const { handlers, deps } = orderSetup()
        await finish(handlers)
        deps.now = () => NOW + DAY
        const second = 'ffeeddccbbaa99887766ffee'
        await finish(handlers, { setId: second, bookType: 'flat', pages: 36, unit: 'spreads' })
        const latest = await handlers.latestOrderFiles({ weddingId: 'evt12345' })
        expect(latest).toMatchObject({ setId: second, bookType: 'flat', pages: 36, unit: 'spreads' })
        expect(latest.cover.link).toMatch(/\/api\/print-download\/[a-f0-9]{24}$/)
        expect(latest.interior.link).toMatch(/\/api\/print-download\/[a-f0-9]{24}$/)
        // how long both links still work, so the order can refuse a nearly dead one
        expect(latest.msLeft).toBeGreaterThan(20 * DAY)
    })

    it('says nothing for a set with one PDF, an expired set, a failed record or an event with only ZIPs', async () => {
        const { handlers, deps, store } = orderSetup()
        await handlers.send({ objectPath: PATH, summary: SUMMARY }, { by: OWNER })
        expect(await handlers.latestOrderFiles({ weddingId: 'evt12345' })).toBeNull()
        await finish(handlers)
        const keys = [...store.keys()].filter(key => store.get(key).kind === 'order-file')
        store.set(keys[0], { ...store.get(keys[0]), failed: true })
        expect(await handlers.latestOrderFiles({ weddingId: 'evt12345' })).toBeNull()
        store.set(keys[0], { ...store.get(keys[0]), failed: false })
        deps.now = () => NOW + 365 * DAY
        expect(await handlers.latestOrderFiles({ weddingId: 'evt12345' })).toBeNull()
    })

    it('refuses an event id that is not one', async () => {
        const { handlers } = orderSetup()
        await expect(handlers.latestOrderFiles({ weddingId: '../x' })).rejects.toMatchObject({ code: 'BAD_EVENT' })
    })

    it('does not show these PDFs among the ZIP packages', async () => {
        const { handlers } = orderSetup()
        await finish(handlers)
        expect((await handlers.list({ weddingId: 'evt12345' })).items).toEqual([])
    })

    it('lets the supplier open a PDF link: a ten-minute address, and the open is counted', async () => {
        const { handlers, deps, touched } = orderSetup()
        const { cover } = await finish(handlers)
        const id = cover.link.split('/').pop()
        const url = await handlers.download(id)
        expect(url).toBe(`https://storage.test/get/${COVER}?exp=${NOW + 10 * 60 * 1000}`)
        expect(deps.signRead).toHaveBeenCalledTimes(1)
        expect(touched).toEqual([expect.objectContaining({ id, downloads: 1 })])
    })

    it('still refuses a record whose path is neither a package ZIP nor an order PDF', async () => {
        const { handlers, deps } = orderSetup()
        const future = new Date(NOW + 1e9).toISOString()
        for (const [id, objectPath] of [
            ['aaaaaaaaaaaaaaaaaaaaaaa1', 'print-orders/evt12345/x/cover.pdf'],
            ['aaaaaaaaaaaaaaaaaaaaaaa2', `print-orders/evt12345/${SET}/../../secret.pdf`],
            ['aaaaaaaaaaaaaaaaaaaaaaa3', `print-orders/evt12345/${SET}/other.pdf`],
            ['aaaaaaaaaaaaaaaaaaaaaaa4', 'weddings/evt12345/photo.jpg'],
        ]) {
            await deps.saveSend(id, { objectPath, expiresAt: future })
            expect(await handlers.download(id)).toBeNull()
        }
        expect(deps.signRead).not.toHaveBeenCalled()
    })
})

describe('order files: finding the newest set among many records', () => {
    const SET_OLD = 'aabbccddeeff00112233aa01'
    const SET_NEW = 'aabbccddeeff00112233aa02'
    const record = (id, setId, part, sentAt) => ({
        id, kind: 'order-file', part, setId, weddingId: 'evt12345', objectPath: `print-orders/evt12345/${setId}/${part}.pdf`,
        bookType: 'hard', pages: 40, unit: 'pages', bytes: 5e6, sentAt, expiresAt: new Date(NOW + 20 * 24 * 60 * 60 * 1000).toISOString(), downloads: 0,
    })

    it('asks for the order files on their own when the wiring can, so ZIP records cannot crowd them out', async () => {
        const { handlers, deps } = setup()
        // a listing of every record of the event that would hide the newest set (it cuts at 40)
        deps.listSends = async () => []
        deps.listOrderFiles = async weddingId => {
            expect(weddingId).toBe('evt12345')
            return [
                record('aaaaaaaaaaaaaaaaaaaaaaa1', SET_OLD, 'cover', '2026-12-01T10:00:00.000Z'),
                record('aaaaaaaaaaaaaaaaaaaaaaa2', SET_OLD, 'interior', '2026-12-01T10:00:00.000Z'),
                record('bbbbbbbbbbbbbbbbbbbbbbb1', SET_NEW, 'cover', '2026-12-05T10:00:00.000Z'),
                record('bbbbbbbbbbbbbbbbbbbbbbb2', SET_NEW, 'interior', '2026-12-05T10:00:00.000Z'),
            ]
        }
        const latest = await handlers.latestOrderFiles({ weddingId: 'evt12345' })
        expect(latest.setId).toBe(SET_NEW)
    })

    it('falls back to the general listing when the wiring has no separate one', async () => {
        const { handlers, deps } = setup()
        deps.listSends = async () => [
            record('aaaaaaaaaaaaaaaaaaaaaaa1', SET_OLD, 'cover', '2026-12-01T10:00:00.000Z'),
            record('aaaaaaaaaaaaaaaaaaaaaaa2', SET_OLD, 'interior', '2026-12-01T10:00:00.000Z'),
        ]
        expect((await handlers.latestOrderFiles({ weddingId: 'evt12345' })).setId).toBe(SET_OLD)
    })
})

// ── what the supplier asked for: the book's size on the order, and the file names ──
// Top Print's own rules (their sheet "הנחיות לשמות קבצים"): the cover is order_<number>_HC.pdf and
// the pages order_<number>_HP.pdf (S for soft, L for flat), <number> being the supplier's own order
// number. That number exists only after the order is created, and the supplier opens the links after
// that, so the name is given when a link is opened, not when the PDF is made.
describe('order files: the book size and the names the supplier asks for', () => {
    const SET = 'aabbccddeeff00112233aabb'
    const NUMBERS = { hard: ['HC', 'HP'], soft: ['SC', 'SP'], flat: ['LC', 'LP'] }

    function orderSetup() {
        const made = setup()
        let n = 0
        made.deps.randomId = () => `${String(++n).padStart(2, '0')}cdef0123456789abcdef`.slice(0, 24).padEnd(24, '0')
        return made
    }
    const finish = (handlers, extra = {}) => handlers.finishOrderFiles({ weddingId: 'evt12345', setId: SET, bookType: 'hard', pages: 40, unit: 'pages', ...extra }, { by: OWNER })

    it('names each file by its kind and the supplier order number, digits only', () => {
        for (const [bookType, [cover, pages]] of Object.entries(NUMBERS)) {
            expect(orderFileName({ bookType, part: 'cover', orderNumber: 'SO-110745' })).toBe(`order_110745_${cover}.pdf`)
            expect(orderFileName({ bookType, part: 'interior', orderNumber: 'SO-110745' })).toBe(`order_110745_${pages}.pdf`)
        }
        expect(orderFileName({ bookType: 'hard', part: 'cover', orderNumber: '110745' })).toBe('order_110745_HC.pdf')
    })

    it.each([[null], [''], ['SO-'], ['abc']])('gives no name for the order number %j', orderNumber => {
        expect(orderFileName({ bookType: 'hard', part: 'cover', orderNumber })).toBeNull()
    })

    it('gives no name for a kind or a part it does not know', () => {
        expect(orderFileName({ bookType: 'spiral', part: 'cover', orderNumber: '1' })).toBeNull()
        expect(orderFileName({ bookType: 'hard', part: 'spine', orderNumber: '1' })).toBeNull()
    })

    it('keeps the book size with the files and gives it back as numbers', async () => {
        const { handlers, logged } = orderSetup()
        await finish(handlers, { size: '20x20' })
        expect(logged[0]).toMatchObject({ size: '20x20' })
        expect((await handlers.latestOrderFiles({ weddingId: 'evt12345' })).size).toEqual({ w: 20, h: 20 })
    })

    it('says no size for files kept without one', async () => {
        const { handlers } = orderSetup()
        await finish(handlers)
        expect((await handlers.latestOrderFiles({ weddingId: 'evt12345' })).size).toBeNull()
    })

    it.each([['99x99'], ['20 x 20'], ['../x'], [20]])('refuses the size %j for a hard cover, and keeps nothing', async size => {
        const { handlers, logged } = orderSetup()
        await expect(finish(handlers, { size })).rejects.toMatchObject({ code: 'BAD_BOOK' })
        expect(logged).toHaveLength(0)
    })

    it('hands the two record ids back, so the order can tag them', async () => {
        const { handlers } = orderSetup()
        await finish(handlers)
        const latest = await handlers.latestOrderFiles({ weddingId: 'evt12345' })
        expect(latest.cover.id).toMatch(/^[a-f0-9]{24}$/)
        expect(latest.interior.id).toMatch(/^[a-f0-9]{24}$/)
        expect(latest.cover.id).not.toBe(latest.interior.id)
        expect(latest.cover.link.endsWith(latest.cover.id)).toBe(true)
    })

    it('tags both files with the supplier order number, digits only', async () => {
        const { handlers, store } = orderSetup()
        await finish(handlers)
        const { cover, interior } = await handlers.latestOrderFiles({ weddingId: 'evt12345' })
        await handlers.tagOrderFiles({ ids: [cover.id, interior.id], orderNumber: 'SO-110745' })
        expect(store.get(cover.id).supplierOrderNumber).toBe('110745')
        expect(store.get(interior.id).supplierOrderNumber).toBe('110745')
    })

    it('tags nothing that is not an order file, and nothing for a number with no digits', async () => {
        const { handlers, store } = orderSetup()
        await handlers.send({ objectPath: PATH, summary: SUMMARY }, { by: OWNER })
        const zipId = [...store.keys()][0]
        await handlers.tagOrderFiles({ ids: [zipId, '../x', 'short'], orderNumber: 'SO-110745' })
        expect(store.get(zipId).supplierOrderNumber).toBeUndefined()
        await finish(handlers)
        const { cover } = await handlers.latestOrderFiles({ weddingId: 'evt12345' })
        await handlers.tagOrderFiles({ ids: [cover.id], orderNumber: 'SO-' })
        expect(store.get(cover.id).supplierOrderNumber).toBeUndefined()
    })

    // The supplier's rule (24.12): the number in the file name is the order number on OUR site, not their SO number.
    describe('our order number', () => {
        const reserve = (handlers, n) => handlers.reserveOrderNumber()

        it('hands out the next number from the counter, as digits', async () => {
            const { handlers, deps } = orderSetup()
            let next = 10001
            deps.nextOrderNumber = async () => next++
            const made = createPrintSendHandlers(deps)
            expect(await made.reserveOrderNumber()).toEqual({ orderNumber: '10001' })
            expect(await made.reserveOrderNumber()).toEqual({ orderNumber: '10002' })
            expect(handlers).toBeTruthy()
        })

        it('says so when there is no counter wired, and hands out nothing', async () => {
            const { handlers } = orderSetup()
            await expect(reserve(handlers)).rejects.toMatchObject({ code: 'NOT_CONFIGURED' })
        })

        it('does not hand out a number that is not plain digits', async () => {
            const { deps } = orderSetup()
            deps.nextOrderNumber = async () => 'SO-5'
            await expect(createPrintSendHandlers(deps).reserveOrderNumber()).rejects.toMatchObject({ code: 'SIGNING_FAILED' })
        })

        it('keeps the number and the copies with both files and gives them back', async () => {
            const { handlers, logged } = orderSetup()
            await finish(handlers, { orderNumber: '12355', copies: 5 })
            expect(logged[0]).toMatchObject({ printOrderNumber: '12355', copies: 5 })
            expect(logged[1]).toMatchObject({ printOrderNumber: '12355', copies: 5 })
            const latest = await handlers.latestOrderFiles({ weddingId: 'evt12345' })
            expect(latest.orderNumber).toBe('12355')
            expect(latest.copies).toBe(5)
        })

        it('says null for files kept before the number existed', async () => {
            const { handlers } = orderSetup()
            await finish(handlers)
            const latest = await handlers.latestOrderFiles({ weddingId: 'evt12345' })
            expect(latest.orderNumber).toBeNull()
            expect(latest.copies).toBeNull()
        })

        it.each([[{ orderNumber: 'SO-110741', copies: 1 }], [{ orderNumber: '0', copies: 1 }], [{ orderNumber: '12355', copies: 0 }], [{ orderNumber: '12355', copies: 100 }], [{ orderNumber: '12355', copies: 1.5 }], [{ orderNumber: '12355' }], [{ copies: 2 }]])('refuses %j and keeps nothing', async extra => {
            const { handlers, logged } = orderSetup()
            await expect(finish(handlers, extra)).rejects.toMatchObject({ code: 'BAD_BOOK' })
            expect(logged).toHaveLength(0)
        })

        it('serves a file under the full mark (30.12: the full number in the file names too)', async () => {
            const { handlers, deps } = orderSetup()
            await finish(handlers, { bookType: 'soft', orderNumber: '12355', copies: 1 })
            const { cover, interior } = await handlers.latestOrderFiles({ weddingId: 'evt12345' })
            await handlers.download(cover.id)
            await handlers.download(interior.id)
            expect(deps.signRead.mock.calls[0][1].filename).toBe('Wd_12355_01_01_01_SC.pdf')
            expect(deps.signRead.mock.calls[1][1].filename).toBe('Wd_12355_01_01_01_SP.pdf')
        })

        describe('an order of several books (30.12, the owner: one order, one line per book)', () => {
            const book = (handlers, item, extra = {}) => finish(handlers, { setId: `aabbccddeeff00112233aa0${item}`, orderNumber: '12355', copies: 1, item, total: 4, ...extra })

            it('keeps each book\'s place and names its files by the full mark', async () => {
                const { handlers, deps, logged } = orderSetup()
                await book(handlers, 2, { bookType: 'flat' })
                expect(logged[0]).toMatchObject({ printOrderNumber: '12355', copies: 1, printItem: 2, printItems: 4 })
                const latest = await handlers.latestOrderFiles({ weddingId: 'evt12345' })
                await handlers.download(latest.items[0].cover.id)
                expect(deps.signRead.mock.calls[0][1].filename).toBe('Wd_12355_02_04_01_LC.pdf')
            })

            it('gathers every book of the order, and says it is not complete until all are there', async () => {
                const { handlers } = orderSetup()
                await book(handlers, 1)
                await book(handlers, 2, { bookType: 'flat' })
                let latest = await handlers.latestOrderFiles({ weddingId: 'evt12345' })
                expect(latest.total).toBe(4)
                expect(latest.complete).toBe(false)
                expect(latest.items.map(i => i.item)).toEqual([1, 2])
                await book(handlers, 3)
                await book(handlers, 4, { bookType: 'flat' })
                latest = await handlers.latestOrderFiles({ weddingId: 'evt12345' })
                expect(latest.complete).toBe(true)
                expect(latest.items.map(i => [i.item, i.bookType])).toEqual([[1, 'hard'], [2, 'flat'], [3, 'hard'], [4, 'flat']])
            })

            it('gives book 2 the number of book 1, and refuses when there is no book 1', async () => {
                const { handlers } = orderSetup()
                await expect(handlers.continueOrderNumber({ weddingId: 'evt12345', item: 2, total: 4 })).rejects.toMatchObject({ code: 'NO_ORDER_START' })
                await book(handlers, 1)
                expect(await handlers.continueOrderNumber({ weddingId: 'evt12345', item: 2, total: 4 })).toEqual({ orderNumber: '12355', item: 2, total: 4 })
                await expect(handlers.continueOrderNumber({ weddingId: 'evt12345', item: 3, total: 4 })).rejects.toMatchObject({ code: 'NO_ORDER_START' })
                await expect(handlers.continueOrderNumber({ weddingId: 'evt12345', item: 1, total: 4 })).rejects.toMatchObject({ code: 'BAD_BOOK' })
            })

            it.each([[{ item: 5, total: 4 }], [{ item: 0, total: 4 }], [{ item: 1 }], [{ item: 2, total: 4, orderNumber: undefined, copies: undefined }]])('refuses %j', async extra => {
                const { handlers, logged } = orderSetup()
                await expect(finish(handlers, { orderNumber: '12355', copies: 1, ...extra })).rejects.toMatchObject({ code: 'BAD_BOOK' })
                expect(logged).toHaveLength(0)
            })
        })

        it('does not name a file after their SO number any more', async () => {
            const { handlers, deps } = orderSetup()
            await finish(handlers)
            const { cover, interior } = await handlers.latestOrderFiles({ weddingId: 'evt12345' })
            await handlers.tagOrderFiles({ ids: [cover.id, interior.id], orderNumber: 'SO-110745' })
            await handlers.download(cover.id)
            expect(deps.signRead.mock.calls[0][1].filename).toBeUndefined()
        })
    })

    it('never names a ZIP of the older package', async () => {
        const { handlers, deps, store } = orderSetup()
        await handlers.send({ objectPath: PATH, summary: SUMMARY }, { by: OWNER })
        const zipId = [...store.keys()][0]
        store.set(zipId, { ...store.get(zipId), supplierOrderNumber: '110745' })
        await handlers.download(zipId)
        expect(deps.signRead.mock.calls[0][1].filename).toBeUndefined()
    })
})
