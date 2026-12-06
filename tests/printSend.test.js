// "Send to the printer": the ZIP goes to Storage by a signed address and the
// printer gets a download link by e-mail. These tests run the handlers with
// fake Storage and a fake mailbox: nothing is uploaded and nothing is sent.
import { describe, expect, it, vi } from 'vitest'
import { SUPPLIER } from '@/lib/printSpecs'
import { LINK_DAYS, PrintSendError, buildPrintMail, createPrintSendHandlers } from '@/lib/printSend'

const NOW = Date.UTC(2026, 11, 6, 9, 0, 0)
const OWNER = 'owner@example.test'

function setup({ exists = true, size = 90 * 1024 * 1024 } = {}) {
    const sent = []
    const logged = []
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
        logSend: async record => { logged.push(record) },
        randomId: () => 'abcdef0123456789abcdef01',
        now: () => NOW,
        mailFrom: '"Wedding Tales" <mail@example.test>',
        owner: OWNER,
    }
    return { handlers: createPrintSendHandlers(deps), deps, sent, logged }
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
    it('mails the printer a 7-day link and copies the owner', async () => {
        const { handlers, sent, logged, deps } = setup()
        const out = await handlers.send({ objectPath: PATH, summary: SUMMARY }, { by: OWNER })
        expect(out).toMatchObject({ ok: true, to: 'shay@top-album.co.il', cc: OWNER, linkDays: LINK_DAYS })
        expect(sent).toHaveLength(1)
        expect(sent[0]).toMatchObject({ to: 'shay@top-album.co.il', cc: OWNER, replyTo: OWNER })
        expect(sent[0].text).toContain(`https://storage.test/get/${PATH}`)
        // the link must not outlive Google's 7-day ceiling
        expect(deps.signRead.mock.calls[0][1].expires).toBeLessThan(NOW + 7 * 24 * 60 * 60 * 1000)
        expect(logged).toEqual([expect.objectContaining({ weddingId: 'evt12345', to: 'shay@top-album.co.il', supplier: 'top-print', by: OWNER, bytes: 90 * 1024 * 1024 })])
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

    it('does not log a send whose mail failed', async () => {
        const { handlers, deps, logged } = setup()
        deps.sendMail = async () => { throw new Error('smtp down') }
        const failing = createPrintSendHandlers(deps)
        await expect(failing.send({ objectPath: PATH, summary: SUMMARY })).rejects.toThrow('smtp down')
        expect(logged).toEqual([])
        expect(handlers).toBeTruthy()
    })
})

describe('the mail text', () => {
    const mail = buildPrintMail({ summary: SUMMARY, link: 'https://storage.test/get/x?a=1&b=2', bytes: 90 * 1024 * 1024, owner: OWNER, now: new Date(NOW) })

    it('says what is in the box, in Hebrew, with the link', () => {
        expect(mail.subject).toBe('קבצים להדפסה: ספר הברכות של דליה')
        for (const part of ['כרומו קשה', '20×20 ס"מ', '64', '10 מ"מ', '90 MB', 'cover_wrap.jpg', 'https://storage.test/get/x?a=1&b=2']) {
            expect(mail.text).toContain(part)
        }
        expect(mail.html).toContain('href="https://storage.test/get/x?a=1&amp;b=2"')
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
