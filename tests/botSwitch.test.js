// The bot's on/off switch as the release and the customers screen read it. The settings go through the REAL
// normalisation (resolveSalesSettings), so an opening that names an uploaded image shows the 25.11 failure:
// read without the media library's keys, the whole read throws.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ doc: null, listMedia: vi.fn() }))

vi.mock('@/lib/firebaseAdmin', () => ({
    adminDb: { collection: () => ({ doc: () => ({ get: async () => ({ exists: mocks.doc != null, data: () => mocks.doc }) }) }) },
}))
vi.mock('firebase-admin/firestore', () => ({ FieldValue: { serverTimestamp: () => 'SERVER_TIME' } }))
vi.mock('@/lib/salesAgent/leads', () => ({ listMedia: mocks.listMedia }))

import { readBotEnabled } from '@/lib/salesAgent/botSwitch'
import { readSalesSettings } from '@/lib/salesAgent/settingsStore'

// A running journey whose opening sends an uploaded price image (not one of the built-in media).
const variant = (id, mediaKey) => ({
    id, label: id, enabled: true, weight: 100, revision: 4,
    blocks: [{ id: `${id}-media`, type: 'media', mediaKey }, { id: `${id}-stop`, type: 'stop' }],
})
const stored = (extra = {}) => ({
    revision: 33, mode: 'full_sales', provider: 'openai', model: 'gpt-4.1-mini', enabled: true,
    openingText: 'הפתיחה שלנו', openingExperiment: { enabled: true, minSamplePerVariant: 30, variants: [variant('A', 'uploaded_price_image')] }, ...extra,
})

beforeEach(() => {
    mocks.listMedia.mockReset().mockResolvedValue([{ key: 'uploaded_price_image', url: 'https://example.test/price.png', caption: 'מחיר' }])
})

describe('readBotEnabled', () => {
    it('reads an enabled bot whose opening names an uploaded image', async () => {
        mocks.doc = stored()
        await expect(readBotEnabled()).resolves.toBe(true)
    })

    it('reads a bot that is switched off as off', async () => {
        mocks.doc = stored({ enabled: false })
        await expect(readBotEnabled()).resolves.toBe(false)
    })

    it('is why the bare read must not be used: it throws on that same opening', async () => {
        mocks.doc = stored()
        await expect(readSalesSettings()).rejects.toThrow('INVALID_OPENING_MEDIA')
    })

    it('still throws when the image really is missing from the library, so the caller can mark the switch unread', async () => {
        mocks.doc = stored()
        mocks.listMedia.mockResolvedValue([])
        await expect(readBotEnabled()).rejects.toThrow('INVALID_OPENING_MEDIA')
    })
})
