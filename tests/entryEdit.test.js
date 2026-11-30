import { describe, it, expect } from 'vitest'
import { validateEntryUpdate } from '@/lib/entryEdit'
import { MAX_NAME_LENGTH, MAX_TEXT_LENGTH } from '@/lib/manageLinks'

const url = (wid, file = 'photo-1.jpg') =>
    `https://firebasestorage.googleapis.com/v0/b/dummy.appspot.com/o/${encodeURIComponent(`weddings/${wid}/${file}`)}?alt=media&token=t`
const check = patch => validateEntryUpdate('event-a', patch)

describe('validateEntryUpdate: what a manage-page edit may write', () => {
    it('takes each field the manage page edits', () => {
        expect(check({ name: 'דנה', text: 'שורה\nשורה', preserveLineBreaks: true })).toEqual({
            ok: true,
            fields: { name: 'דנה', text: 'שורה\nשורה', preserveLineBreaks: true },
        })
        expect(check({ forceSplit: false })).toEqual({ ok: true, fields: { forceSplit: false } })
        expect(check({ photoPosition: '0% 100%', photoRotation: 270 })).toEqual({
            ok: true,
            fields: { photoPosition: '0% 100%', photoRotation: 270 },
        })
    })

    it('keeps the words exactly as typed, empty ones too', () => {
        expect(check({ name: '', text: '  רווחים  ' }).fields).toEqual({ name: '', text: '  רווחים  ' })
    })

    it('writes a new photo beside the guest photo, never over it', () => {
        expect(check({ photo: { url: url('event-a'), aspect: 0.75 } })).toEqual({
            ok: true,
            fields: { imageUrlOverride: url('event-a'), imgAspectOverride: 0.75 },
        })
    })

    it.each([0, -1, 25, NaN, 'wide', null, undefined])('stores no shape for a nonsense one: %s', aspect => {
        expect(check({ photo: { url: url('event-a'), aspect } }).fields.imgAspectOverride).toBeNull()
    })

    it('drops every field outside the list', () => {
        const patch = {
            name: 'דנה',
            orderIndex: 0,
            ownerId: 'x',
            guestEditTokenHash: 'y',
            imageUrl: url('event-a'),
            imageUrlOverride: url('event-a'),
            imgAspect: 2,
            kind: 'blank',
            pageStyle: {},
            timestamp: 1,
        }
        expect(check(patch)).toEqual({ ok: true, fields: { name: 'דנה' } })
    })

    it.each([
        [undefined],
        [null],
        ['text'],
        [[]],
    ])('refuses a patch that is not an object: %j', patch => {
        expect(check(patch)).toEqual({ ok: false, error: 'bad-patch' })
    })

    it('says so when nothing is left to write', () => {
        expect(check({})).toEqual({ ok: false, error: 'nothing-to-change' })
        expect(check({ orderIndex: 3 })).toEqual({ ok: false, error: 'nothing-to-change' })
    })

    it('accepts text at the limit and refuses one past it, never cutting it', () => {
        expect(check({ name: 'א'.repeat(MAX_NAME_LENGTH) }).ok).toBe(true)
        expect(check({ name: 'א'.repeat(MAX_NAME_LENGTH + 1) })).toEqual({ ok: false, error: 'name-too-long' })
        expect(check({ text: 'א'.repeat(MAX_TEXT_LENGTH) }).ok).toBe(true)
        expect(check({ text: 'א'.repeat(MAX_TEXT_LENGTH + 1) })).toEqual({ ok: false, error: 'text-too-long' })
    })

    it.each([
        [{ name: 5 }, 'bad-name'],
        [{ name: null }, 'bad-name'],
        [{ text: { a: 1 } }, 'bad-text'],
        [{ preserveLineBreaks: 'yes' }, 'bad-preserve-line-breaks'],
        [{ forceSplit: 1 }, 'bad-force-split'],
        [{ photoPosition: 'center' }, 'bad-photo-position'],
        [{ photoPosition: '101% 50%' }, 'bad-photo-position'],
        [{ photoPosition: '50% 50%; color: red' }, 'bad-photo-position'],
        [{ photoPosition: 50 }, 'bad-photo-position'],
        [{ photoRotation: 45 }, 'bad-photo-rotation'],
        [{ photoRotation: 360 }, 'bad-photo-rotation'],
        [{ photoRotation: '90' }, 'bad-photo-rotation'],
        [{ photo: null }, 'photo-url-not-allowed'],
        [{ photo: { url: 'https://evil.example/x.jpg' } }, 'photo-url-not-allowed'],
        [{ photo: { url: url('event-b') } }, 'photo-url-not-allowed'],
        [{ photo: { url: `${url('event-a')}&x=${'a'.repeat(2000)}` } }, 'photo-url-not-allowed'],
    ])('refuses %j', (patch, error) => {
        expect(check(patch)).toEqual({ ok: false, error })
    })

    it('refuses the whole patch when one field is bad', () => {
        expect(check({ name: 'דנה', photoRotation: 45 })).toEqual({ ok: false, error: 'bad-photo-rotation' })
    })
})
