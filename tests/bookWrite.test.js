import { describe, expect, it } from 'vitest'
import { BOOK_VARIANT, charactersLeft, countState, filledParts, isBookVariant, newEventVariant, nextToFill, previewEntry, sendState, sendTap, stepAfter, thanksLookParam } from '@/lib/bookWrite'
import { keepSent, sentPage } from '@/lib/justSent'
import he from '@/i18n/messages/he.json'
import en from '@/i18n/messages/en.json'
import es from '@/i18n/messages/es.json'
import it_ from '@/i18n/messages/it.json'

describe('writing straight onto the page of the book', () => {
    it('is the one guest page of every event, whatever look it saved before (30.12)', () => {
        expect(isBookVariant('bar_mitzvah', BOOK_VARIANT)).toBe(true)
        expect(isBookVariant('wedding', 'book')).toBe(true)
        for (const variant of ['', undefined, null, 'night', 'dawn', 'romantic']) expect(isBookVariant('wedding', variant)).toBe(true)
        for (const type of ['birthday', 'bat_mitzvah', 'twins_bar_mitzvah', '']) expect(isBookVariant(type)).toBe(true)
    })

    it('never takes over a poker table, which has its own felt', () => {
        expect(isBookVariant('poker', 'book')).toBe(false)
    })

    it('knows which parts of the page are filled', () => {
        expect(filledParts({ text: '  ', name: '', photoUrl: '' })).toEqual({ text: false, photo: false, name: false })
        expect(filledParts({ text: 'מזל טוב', name: ' דנה ', photoUrl: 'blob:x' })).toEqual({ text: true, photo: true, name: true })
    })

    it('opens the first empty part when the page itself is tapped', () => {
        expect(nextToFill({ text: false, photo: false, name: false })).toBe('text')
        expect(nextToFill({ text: true, photo: false, name: false })).toBe('photo')
        expect(nextToFill({ text: true, photo: true, name: false })).toBe('name')
        expect(nextToFill({ text: true, photo: true, name: true })).toBe('text')
    })

    it('leads on to what is still missing, so a guest who starts with the photo is not walked in a circle', () => {
        expect(stepAfter('photo', { text: false, photo: true, name: false })).toBe('text')
        expect(stepAfter('photo', { text: false, photo: false, name: false })).toBe('text')
        expect(stepAfter('text', { text: true, photo: true, name: false })).toBe('name')
        expect(stepAfter('text', { text: true, photo: false, name: false })).toBe('photo')
        expect(stepAfter('photo', { text: true, photo: true, name: false })).toBe('name')
        for (const messages of [he, en, es, it_]) expect(messages.photo.bookNowWrite).toBeTruthy()
    })

    it('asks for words before it offers to send', () => {
        expect(sendState({ text: ' ', submitting: false })).toEqual({ disabled: true, label: 'bookSendWrite' })
        expect(sendState({ text: 'מזל טוב', submitting: false })).toEqual({ disabled: false, label: 'bookSend' })
        expect(sendState({ text: 'מזל טוב', submitting: true })).toEqual({ disabled: true, label: 'submitting' })
    })

    it('counts what is left and never goes below nothing', () => {
        expect(charactersLeft('abc', 210)).toBe(207)
        expect(charactersLeft('a'.repeat(300), 210)).toBe(0)
    })

    it('hands the book renderer the page exactly as it will be saved', () => {
        expect(previewEntry({ name: '  דנה ', text: 'שורה\nשנייה', photoUrl: 'blob:x' }))
            .toEqual({ id: 'live-preview', name: 'דנה', text: 'שורה\nשנייה', imageUrl: 'blob:x' })
        expect(previewEntry({ name: '', text: '', photoUrl: '' }).imageUrl).toBe(null)
    })

    it('tells the thank-you screen which look to open with', () => {
        expect(thanksLookParam(true)).toBe('&dv=book')
        expect(thanksLookParam(false)).toBe('')
    })

    it('has every word of the page in all four languages', () => {
        const keys = ['bookTitle', 'bookTitleFor', 'bookHint', 'bookToolText', 'bookToolPhoto', 'bookToolName', 'bookAsk', 'bookAskFor', 'bookPhotoHeading', 'bookNameHeading',
            'bookDone', 'bookClose', 'bookSend', 'bookSendWrite', 'bookCharsLeft', 'bookEmptyPage', 'bookTextPlaceholder', 'bookNamePlaceholder', 'bookStarters',
            'bookNext', 'bookNextPhoto', 'bookSkipPhoto', 'bookCropHint', 'bookPhotoIn']
        for (const [lang, messages] of Object.entries({ he, en, es, it: it_ })) {
            for (const key of keys) expect(messages.photo[key], `${lang} ${key}`).toBeTruthy()
            expect(messages.photo.bookStarters.split('|').length, lang).toBeGreaterThanOrEqual(3)
        }
    })
})

describe('the live count under the blessing', () => {
    it('counts up to the limit and warns near it', () => {
        expect(countState('', 1500)).toEqual({ used: 0, left: 1500, level: 'ok' })
        expect(countState('a'.repeat(1349), 1500).level).toBe('ok')
        expect(countState('a'.repeat(1350), 1500)).toEqual({ used: 1350, left: 150, level: 'near' })
        expect(countState('a'.repeat(1500), 1500)).toEqual({ used: 1500, left: 0, level: 'full' })
        expect(countState('a'.repeat(1700), 1500)).toEqual({ used: 1500, left: 0, level: 'full' })
        expect(countState(undefined, 1500).used).toBe(0)
    })

    it('has the words of the one-screen page in all four languages', () => {
        const keys = ['easyTitle', 'easyTitleFor', 'easyLead', 'easyName', 'easyNamePlaceholder', 'easyTextPlaceholder', 'easyFull', 'easyNeedText',
            'easyPhoto', 'easyOptional', 'easyRequired', 'easyFlip', 'easyRemovePhoto', 'easySend', 'easyPreview', 'easyPreviewClose']
        for (const [lang, messages] of Object.entries({ he, en, es, it: it_ })) {
            for (const key of keys) expect(messages.photo[key], `${lang} ${key}`).toBeTruthy()
            expect(messages.photo.easyTitleFor, lang).toContain('{name}')
        }
    })
})

describe('a tap on the send button', () => {
    it('sends only a written blessing that has its required photo', () => {
        expect(sendTap({ text: '  ', missingPhoto: false })).toBe('text')
        expect(sendTap({ text: 'מזל טוב', missingPhoto: true })).toBe('photo')
        expect(sendTap({ text: 'מזל טוב', missingPhoto: false })).toBe('send')
    })
})

describe('the guest page of a new event', () => {
    it.each(['wedding', 'bar_mitzvah', 'bat_mitzvah', 'birthday', 'twins_bar_mitzvah', 'brit', undefined])('is the page of the book (%s)', eventType => {
        expect(newEventVariant(eventType)).toEqual({ designVariant: BOOK_VARIANT })
    })

    it('stays the felt table for poker', () => {
        expect(newEventVariant('poker')).toEqual({})
    })
})

describe('the thank-you screen of the book page', () => {
    const keys = ['glassArrived', 'glassSending', 'glassSendingBody', 'glassPageFor', 'glassPage', 'glassKept', 'glassInvite', 'glassCount', 'glassOwn', 'glassBookTitle', 'glassPeek', 'glassShut']

    it('has its words in all four languages', () => {
        for (const messages of [he, en, es, it_]) for (const key of keys) expect(messages.thanks[key], key).toBeTruthy()
    })

    // Hebrew offers a free book at /start (tests/startDone.test.js); these go to the sales page
    it('asks the price the sales page asks, 90 now and 600 on approval', () => {
        for (const messages of [en, es, it_]) {
            expect(messages.thanks.pitchPrice).toContain('90 ₪')
            expect(messages.thanks.pitchPrice).toContain('600 ₪')
            expect(messages.thanks.pitchPrice).not.toContain('190')
        }
    })

    it('shows the page just sent, and only that one', () => {
        keepSent({ id: 'a1', name: ' דנה ', text: 'מזל טוב' })
        expect(sentPage('a1')).toEqual({ id: 'a1', name: 'דנה', text: 'מזל טוב', imageUrl: null })
        expect(sentPage('other')).toBeNull()
        expect(sentPage('')).toBeNull()
    })
})
