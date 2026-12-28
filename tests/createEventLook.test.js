import { beforeEach, describe, expect, it, vi } from 'vitest'

// the route against a made-up database and storage: nothing leaves the machine
const made = { files: [], doc: null, failOn: null }

vi.mock('@/lib/firebaseAdmin', () => {
    const ref = { id: 'w1', set: async d => { made.doc = d }, collection: () => ({ add: async () => {} }) }
    const weddings = {
        doc: () => ref,
        where: () => ({ get: async () => ({ docs: [], size: 0 }), limit: () => ({ get: async () => ({ empty: true }) }) }),
    }
    return {
        adminDb: {
            collection: name => (name === 'weddings' ? weddings : { doc: () => ({ get: async () => ({ exists: false }), set: async () => {} }) }),
        },
        adminAuth: { verifyIdToken: async () => ({ uid: 'u1', email: 'look@example.com' }) },
        adminStorage: {
            bucket: () => ({
                name: 'b',
                file: path => ({
                    save: async () => {
                        if (made.failOn && path.endsWith(made.failOn)) throw new Error('storage down')
                        made.files.push(path)
                    },
                }),
            }),
        },
    }
})

const jpeg = 'data:image/jpeg;base64,' + Buffer.from('a picture').toString('base64')
const png = 'data:image/png;base64,' + Buffer.from('a photo').toString('base64')

async function open(extra) {
    const { POST } = await import('@/app/api/onboarding/create-event/route')
    const res = await POST(new Request('http://x/api/onboarding/create-event', {
        method: 'POST',
        headers: { authorization: 'Bearer t', 'content-type': 'application/json' },
        body: JSON.stringify({ eventType: 'bar_mitzvah', celebrantName: 'נועם', ...extra }),
    }))
    return res.status
}

beforeEach(() => {
    made.files = []
    made.doc = null
    made.failOn = null
    delete process.env.MAIL_USER
})

describe('opening a book with a cover look', () => {
    it('stores the pictures and dresses the cover with them', async () => {
        expect(await open({ coverStyle: 'depth', coverTone: 'wine', coverPhoto: png, coverArt: jpeg, coverFront: jpeg })).toBe(200)
        expect(made.files).toEqual(['weddings/w1/cover-wizard.png', 'weddings/w1/cover-look.jpg', 'weddings/w1/cover-front.jpg'])
        const cover = made.doc.coverDesign
        expect(cover).toMatchObject({ coverLook: 'depth', coverTone: 'wine', coverTitle: 'נועם', coverImage: '' })
        expect(cover.coverTexture).toContain('cover-look.jpg')
        expect(cover.coverFront.src).toContain('cover-front.jpg')
        expect(cover.coverFront.over).toBe(cover.coverTexture)
    })

    it('gives the classic with the photo when the picture cannot be stored', async () => {
        made.failOn = 'cover-look.jpg'
        expect(await open({ coverStyle: 'arch', coverPhoto: png, coverArt: jpeg })).toBe(200)
        expect(made.doc.coverDesign).toMatchObject({ coverNameStyle: 'classic', coverTitle: 'נועם' })
        expect(made.doc.coverDesign.coverImage).toContain('cover-wizard.png')
    })

    it('needs no upload for a look without a photo', async () => {
        expect(await open({ coverStyle: 'letters', coverTone: 'clay' })).toBe(200)
        expect(made.files).toEqual([])
        expect(made.doc.coverDesign.coverTexture).toBe('/covers/looks/letters-clay.jpg')
    })

    it('refuses a picture that is not a jpeg', async () => {
        expect(await open({ coverStyle: 'depth', coverArt: 'data:image/svg+xml;base64,AAAA' })).toBe(400)
        expect(made.doc).toBeNull()
    })
})
