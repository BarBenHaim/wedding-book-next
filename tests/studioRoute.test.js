// The studio is the design library every customer's book draws from. Until 7.12.2026
// any signed-in person could rewrite or delete it through this route: these pin the lock.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ email: 'barbenbh@gmail.com', changes: [] }))

vi.mock('@/lib/superAdmin', () => ({ isSuperAdmin: email => email === 'barbenbh@gmail.com' }))
vi.mock('firebase-admin/firestore', () => ({ FieldValue: { arrayUnion: id => ({ union: id }) } }))
vi.mock('@/lib/firebaseAdmin', () => ({
    adminAuth: {
        verifyIdToken: async token => {
            if (token !== 'good') throw new Error('bad')
            return { uid: 'u1', email: mocks.email }
        },
    },
    adminDb: {
        collection: name => ({
            doc: id => ({
                get: async () => ({ exists: false }),
                set: async () => { mocks.changes.push(`set ${name}/${id}`) },
                delete: async () => { mocks.changes.push(`delete ${name}/${id}`) },
            }),
        }),
    },
    adminStorage: { bucket: () => ({ file: path => ({ delete: async () => { mocks.changes.push(`file ${path}`) } }) }) },
}))

import { POST } from '@/app/api/studio/route'

const post = async (body, token = 'good') => {
    const res = await POST(new Request('http://localhost/api/studio', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(body),
    }))
    return res.status
}

const OPS = [
    { op: 'savePreset', preset: { id: 'studio_house_wd-silk', values: {} } },
    { op: 'deletePreset', id: 'studio_house_wd-silk', alsoHide: true },
    { op: 'hideBackground', id: 'wd-silk' },
    { op: 'hidePreset', id: 'studio_house_wd-silk' },
    { op: 'clearVisibility' },
    { op: 'deleteUploadedBackground', id: 'bg1', storagePath: 'studio/backgrounds/bg1.jpg' },
    { op: 'deleteUploadedPhotoFrame', id: 'f1', storagePath: 'studio/photo-frames/f1.png' },
]

beforeEach(() => {
    mocks.email = 'barbenbh@gmail.com'
    mocks.changes.length = 0
})

describe('POST /api/studio', () => {
    it.each(OPS)('refuses $op from a signed-in customer and changes nothing', async body => {
        mocks.email = 'customer@example.com'
        expect(await post(body)).toBe(403)
        expect(mocks.changes).toEqual([])
    })

    it.each(OPS)('still lets the owner of the business run $op', async body => {
        expect(await post(body)).toBe(200)
        expect(mocks.changes.length).toBeGreaterThan(0)
    })

    it('refuses a visitor who is not signed in', async () => {
        expect(await post(OPS[0], '')).toBe(401)
        expect(mocks.changes).toEqual([])
    })
})
