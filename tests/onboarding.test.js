import { describe, it, expect } from 'vitest'
import {
    validateNewEvent,
    buildWeddingDoc,
    eventDisplayTitle,
    cleanName,
    PUBLIC_EVENT_TYPES,
    FREE_EVENT_LIMIT,
    MAX_EVENTS_PER_USER,
    isFreePlan,
    throwawayPassword,
    PRINT_PRICE,
    PRINT_LAUNCH_ENDS_MS,
    printPrice,
    printRequestLink,
    isPrintRequest,
    coverWithPhoto,
    COVER_PHOTO,
} from '../src/lib/onboarding'
import { PACKAGES } from '../src/lib/salesAgent/catalog'
import { taliOffer, TALI_LAUNCH_ENDS_MS } from '../src/lib/salesAgent/tali'
import { autoBookDesign } from '../src/lib/autoDesign'
import { signatureDesign } from '../src/lib/guestSignature'

describe('cleanName', () => {
    it('trims, collapses whitespace, strips control chars, caps length', () => {
        expect(cleanName('  דור   ושקד  ')).toBe('דור ושקד')
        expect(cleanName('a' + String.fromCharCode(0) + 'b' + String.fromCharCode(31) + 'c')).toBe('abc')
        expect(cleanName('x'.repeat(80))).toHaveLength(40)
        expect(cleanName(null)).toBe('')
        expect(cleanName(123)).toBe('')
    })

    it('keeps hyphens and Hebrew intact', () => {
        expect(cleanName('בת-אל')).toBe('בת-אל')
    })
})

describe('validateNewEvent', () => {
    it('wedding requires both names', () => {
        const r = validateNewEvent({ eventType: 'wedding', brideName: 'שקד', groomName: '' })
        expect(r.ok).toBe(false)
        expect(r.errors.groomName).toBeTruthy()
        expect(r.errors.brideName).toBeUndefined()
    })

    it('valid wedding normalizes and defaults theme to gold', () => {
        const r = validateNewEvent({ eventType: 'wedding', brideName: ' שקד ', groomName: 'דור' })
        expect(r.ok).toBe(true)
        expect(r.value).toMatchObject({ eventType: 'wedding', brideName: 'שקד', groomName: 'דור', themeColor: 'gold' })
    })

    it('celebrant events require celebrantName; bar mitzvah defaults blue', () => {
        expect(validateNewEvent({ eventType: 'bar_mitzvah' }).ok).toBe(false)
        const r = validateNewEvent({ eventType: 'bar_mitzvah', celebrantName: 'נועם' })
        expect(r.ok).toBe(true)
        expect(r.value.themeColor).toBe('blue')
    })

    it('birthday: age optional but validated when present', () => {
        expect(validateNewEvent({ eventType: 'birthday', celebrantName: 'ג׳רי' }).ok).toBe(true)
        expect(validateNewEvent({ eventType: 'birthday', celebrantName: 'ג׳רי', age: 90 }).value.age).toBe(90)
        expect(validateNewEvent({ eventType: 'birthday', celebrantName: 'ג׳רי', age: 0 }).ok).toBe(false)
        expect(validateNewEvent({ eventType: 'birthday', celebrantName: 'ג׳רי', age: 'abc' }).ok).toBe(false)
    })

    it('rejects unknown/admin-only event types', () => {
        expect(validateNewEvent({ eventType: 'poker', celebrantName: 'x' }).ok).toBe(false)
        expect(validateNewEvent({ eventType: 'hack' }).ok).toBe(false)
        expect(validateNewEvent(null).ok).toBe(false)
    })

    it('date is optional; malformed or absurd dates rejected', () => {
        const base = { eventType: 'wedding', brideName: 'א', groomName: 'ב' }
        expect(validateNewEvent(base).ok).toBe(true)
        expect(validateNewEvent({ ...base, weddingDate: '2026-08-14' }).value.weddingDate).toBe('2026-08-14')
        expect(validateNewEvent({ ...base, weddingDate: '14/08/2026' }).ok).toBe(false)
        expect(validateNewEvent({ ...base, weddingDate: '1901-01-01' }).ok).toBe(false)
    })

    it('theme color respected when valid, defaulted when not', () => {
        const base = { eventType: 'wedding', brideName: 'א', groomName: 'ב' }
        expect(validateNewEvent({ ...base, themeColor: 'pink' }).value.themeColor).toBe('pink')
        expect(validateNewEvent({ ...base, themeColor: 'neon' }).value.themeColor).toBe('gold')
    })
})

describe('buildWeddingDoc', () => {
    it('shapes a wedding doc with owner + plan fields, no stray undefineds', () => {
        const { value } = validateNewEvent({ eventType: 'wedding', brideName: 'שקד', groomName: 'דור', weddingDate: '2026-08-14' })
        const doc = buildWeddingDoc(value, { uid: 'u1', email: 'a@b.c', name: 'דור לוי' })
        expect(doc).toMatchObject({
            ownerId: 'u1', ownerEmail: 'a@b.c', ownerName: 'דור לוי',
            createdVia: 'self_serve', plan: 'free', locale: 'he',
            eventType: 'wedding', brideName: 'שקד', groomName: 'דור', weddingDate: '2026-08-14',
        })
        expect(Object.values(doc).some(v => v === undefined)).toBe(false)
        expect(doc.celebrantName).toBeUndefined()
    })

    it('celebrant doc omits couple fields, includes age only when set', () => {
        const { value } = validateNewEvent({ eventType: 'birthday', celebrantName: 'ג׳רי', age: 90 })
        const doc = buildWeddingDoc(value, { uid: 'u2' })
        expect(doc.celebrantName).toBe('ג׳רי')
        expect(doc.age).toBe(90)
        expect(doc.brideName).toBeUndefined()
        const noAge = buildWeddingDoc(validateNewEvent({ eventType: 'bar_mitzvah', celebrantName: 'נועם' }).value, {})
        expect('age' in noAge).toBe(false)
    })
})

describe('a free book is born looking finished', () => {
    // The start page no longer asks for a design, so the book gets the same look a paid one does.
    it.each(PUBLIC_EVENT_TYPES)('%s: dressed pages, the house guest page, whole photos', eventType => {
        const doc = buildWeddingDoc({ eventType, celebrantName: 'נועם', brideName: 'א', groomName: 'ב', themeColor: 'gold' }, { uid: 'u' })
        expect(doc.bookDesign).toEqual(autoBookDesign(eventType))
        expect(doc.guestDesign).toEqual(signatureDesign(eventType))
        expect(doc.noPhotoCrop).toBe(true)
        expect(doc.coverDesign).toBeUndefined() // the finished default cover stays
        expect(doc.designVariant).toBe('book') // every new event writes straight into the book
    })
})

describe('throwawayPassword', () => {
    // Nobody types or sees it: signing in later is by the e-mailed link.
    it('is long, different every time, and accepted by Firebase', () => {
        const many = new Set(Array.from({ length: 50 }, () => throwawayPassword()))
        expect(many.size).toBe(50)
        for (const p of many) expect(p).toMatch(/^[A-Za-z0-9_-]{32,}$/)
    })
})

describe('the price a free book is offered in print', () => {
    // The owner, 8.12.2026: the book is free, the printed one is what is sold.
    it('is the price the bot quotes', () => {
        expect(PRINT_PRICE).toBe(690)
        expect(PRINT_PRICE).toBe(PACKAGES.find(p => p.id === 'printed').price)
    })
})

describe('the price a free book pays to print, by date', () => {
    // The owner, 24.12.2026: 792 ₪ until the end of 31.1.2027 (Israel time), 990 ₪ from 1.2.2027.
    const at = iso => Date.parse(iso)

    it('is the launch price until the last minute of 31.1.2027, then the list price', () => {
        expect(printPrice(at('2026-12-24T12:00:00+02:00'))).toBe(792)
        expect(printPrice(at('2027-01-31T23:59:59+02:00'))).toBe(792)
        expect(printPrice(at('2027-02-01T00:00:00+02:00'))).toBe(990)
        expect(printPrice(at('2027-06-01T10:00:00+03:00'))).toBe(990)
    })

    it('turns over at the same moment, to the same figures, as the sales assistant', () => {
        expect(PRINT_LAUNCH_ENDS_MS).toBe(TALI_LAUNCH_ENDS_MS)
        for (const iso of ['2026-12-24T12:00:00+02:00', '2027-01-31T23:59:59+02:00', '2027-02-01T00:00:00+02:00', '2027-03-01T00:00:00+02:00']) {
            expect(printPrice(at(iso))).toBe(taliOffer(at(iso)).price)
        }
    })
})

describe('asking to print a book that was opened on the site', () => {
    it('opens WhatsApp to the business with a line the bot knows, naming the book', () => {
        const url = new URL(printRequestLink('רות'))
        expect(url.origin + url.pathname).toBe('https://wa.me/972515350253')
        const text = url.searchParams.get('text')
        expect(text).toContain('הספר של רות')
        expect(isPrintRequest(text)).toBe(true)
    })

    it('does not mistake an ordinary first message for it', () => {
        expect(isPrintRequest('היי אשמח לשמוע פרטים נוספים על ספר הברכות בשביל')).toBe(false)
        expect(isPrintRequest('אפשר להדפיס ספר?')).toBe(false)
        expect(isPrintRequest(undefined)).toBe(false)
    })
})

describe('eventDisplayTitle', () => {
    it('joins couple names, falls back gracefully', () => {
        expect(eventDisplayTitle({ eventType: 'wedding', brideName: 'שקד', groomName: 'דור' })).toBe('שקד & דור')
        expect(eventDisplayTitle({ eventType: 'bar_mitzvah', celebrantName: 'נועם' })).toBe('נועם')
        expect(eventDisplayTitle(null)).toBe('הספר שלכם')
    })
})

describe('plan model', () => {
    it('public types are the four mainstream ones; free opens one event, paid up to three', () => {
        expect(PUBLIC_EVENT_TYPES).toEqual(['wedding', 'bar_mitzvah', 'bat_mitzvah', 'birthday'])
        expect(FREE_EVENT_LIMIT).toBe(1)
        expect(MAX_EVENTS_PER_USER).toBe(3)
    })

    it('isFreePlan: only explicit plan:free is free — legacy paying docs have no plan field', () => {
        expect(isFreePlan({ plan: 'free' })).toBe(true)
        expect(isFreePlan({})).toBe(false)
        expect(isFreePlan({ plan: 'basic' })).toBe(false)
        expect(isFreePlan(null)).toBe(false)
    })
})

describe('coverWithPhoto', () => {
    const photoUrl = 'https://example.com/p.png'
    it('keeps the event type cover art behind the photo', () => {
        const cover = coverWithPhoto(undefined, { eventType: 'birthday', photoUrl })
        expect(cover.coverTexture).toBe('/covers/birthday.webp')
        expect(cover.coverImage).toBe(photoUrl)
        expect(cover).toMatchObject(COVER_PHOTO)
    })
    it('does not replace the studio cover or a design the client sent', () => {
        expect(coverWithPhoto({ coverTexture: 'studio.jpg' }, { eventType: 'wedding', photoUrl }).coverTexture).toBe('studio.jpg')
        expect(coverWithPhoto({ texture: 't.png' }, { eventType: 'wedding', photoUrl, ownDesign: true }).coverTexture).toBeUndefined()
    })
    it('never leaves an undefined value for Firestore', () => {
        expect(Object.values(coverWithPhoto({}, { eventType: 'bar_mitzvah', photoUrl, ownDesign: true }))).not.toContain(undefined)
    })
})
