// 23.12.2026: a book opened free at /start gets the one link too: in the answer and in the first e-mail.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'

const LINK = `https://app.weddingtales.co.il/manage/${'T'.repeat(43)}`
const made = vi.hoisted(() => ({ mails: [], link: vi.fn(), doc: null }))

vi.mock('nodemailer', () => ({ default: { createTransport: () => ({ sendMail: async mail => { made.mails.push(mail) } }) } }))
vi.mock('@/lib/server/ownerLink', () => ({ ownerManageLink: made.link }))
vi.mock('@/lib/firebaseAdmin', () => {
    const ref = { id: 'w1', set: async d => { made.doc = d }, collection: () => ({ add: async () => {} }) }
    const weddings = { doc: () => ref, where: () => ({ get: async () => ({ docs: [], size: 0 }), limit: () => ({ get: async () => ({ empty: true }) }) }) }
    return {
        adminDb: { collection: name => (name === 'weddings' ? weddings : { doc: () => ({ get: async () => ({ exists: false }), set: async () => {} }) }) },
        adminAuth: { verifyIdToken: async () => ({ uid: 'u1', email: 'owner@example.test' }) },
        adminStorage: {},
    }
})

async function open() {
    const { POST } = await import('@/app/api/onboarding/create-event/route')
    const res = await POST(new Request('http://x/api/onboarding/create-event', {
        method: 'POST',
        headers: { authorization: 'Bearer t', 'content-type': 'application/json' },
        body: JSON.stringify({ eventType: 'bar_mitzvah', celebrantName: 'נועם' }),
    }))
    return { status: res.status, body: await res.json() }
}
const mailTo = to => made.mails.find(mail => mail.to === to)
let said

beforeEach(() => {
    made.mails.length = 0
    made.link.mockReset().mockResolvedValue(LINK)
    process.env.MAIL_USER = 'shop@example.test'
    process.env.MAIL_PASS = 'x'
    said = ['log', 'warn', 'error'].map(level => vi.spyOn(console, level).mockImplementation(() => {}))
})

describe('a book opened at /start', () => {
    it('answers with the one link, made for this book', async () => {
        const { status, body } = await open()
        expect(status).toBe(200)
        expect(body.links.manage).toBe(LINK)
        expect(body.links.guest).toContain('/w/')
        expect(made.link).toHaveBeenCalledWith('w1', expect.objectContaining({ by: 'start' }))
        expect(JSON.stringify(made.doc)).not.toContain('/manage/')
        // the owner's e-mail is not on the book, which anyone can read
        expect(made.doc).not.toHaveProperty('ownerEmail')
    })

    it('sends one e-mail with one link of the book, and the app tip', async () => {
        const { body } = await open()
        const mail = mailTo('owner@example.test')
        for (const part of [mail.html, mail.text]) {
            expect(part).toContain(LINK)
            expect(part).toContain('/app')
            for (const other of [body.links.guest, body.links.book, body.links.portal]) expect(part).not.toContain(other)
        }
        expect(mail.text).toContain('ספר הברכות של נועם נפתח')
        expect(mail.html).not.toContain('ההזמנה התקבלה')
    })

    it('keeps the link out of the notice to the business and out of the log', async () => {
        await open()
        expect(JSON.stringify(mailTo('shop@example.test'))).not.toContain('/manage/')
        expect(JSON.stringify(said.map(spy => spy.mock.calls))).not.toContain('/manage/')
    })

    it('opens the book and sends today\'s e-mail when the link cannot be made', async () => {
        made.link.mockRejectedValue(new Error('down'))
        const { status, body } = await open()
        expect(status).toBe(200)
        expect(body.links).not.toHaveProperty('manage')
        const mail = mailTo('owner@example.test')
        for (const link of [body.links.guest, body.links.book, body.links.portal]) expect(mail.html).toContain(link)
    })
})

describe('the last screen of /start', () => {
    const wizard = readFileSync('src/app/start/StartWizard.jsx', 'utf8')

    it('leaves for the one link with a full page load, because Clarity and the pixel are loaded here', () => {
        expect(wizard).toContain('window.location.assign(created.links.manage)')
        expect(readFileSync('src/app/start/StartDone.jsx', 'utf8')).not.toContain('links.manage')
    })
})
