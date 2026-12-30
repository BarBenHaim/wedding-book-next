// The first blessing is asked for while the book is being opened: a book that is born with only
// our own welcome page tends to stay that way.
import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'fs'
import { BLESSING_MAX, blessingAsk, firstBlessingEntry, sendBlessing } from '@/lib/firstBlessing'

const entry = () => firstBlessingEntry({ weddingId: 'w1', name: '  אמא ואבא ', text: '  מזל טוב! ' })
const never = () => new Promise(() => {})

describe('the entry that is written', () => {
    it('is shaped like a guest blessing with no photo', () => {
        const e = entry()
        expect(e).toMatchObject({ weddingId: 'w1', name: 'אמא ואבא', text: 'מזל טוב!', image: null })
        expect(e.id).toBeTruthy()
        expect(e.editToken).toBeTruthy()
    })

    it('stops at the length a guest has', () => {
        expect(BLESSING_MAX).toBe(1500)
        expect(firstBlessingEntry({ weddingId: 'w1', name: '', text: 'א'.repeat(2000) }).text).toHaveLength(1500)
    })

    it('is not made out of nothing', () => {
        expect(firstBlessingEntry({ weddingId: 'w1', name: 'אמא', text: '   ' })).toBeNull()
    })
})

describe('sending it', () => {
    it('goes the way a guest blessing goes: kept on the phone, then uploaded', async () => {
        const order = []
        const result = await sendBlessing(entry(), {
            keep: async () => { order.push('keep') },
            upload: async () => { order.push('upload') },
        })
        expect(result).toBe('saved')
        expect(order).toEqual(['keep', 'upload'])
    })

    it('is still uploaded when the phone refuses to keep it', async () => {
        const upload = vi.fn(async () => true)
        const result = await sendBlessing(entry(), { keep: async () => { throw new Error('no IndexedDB') }, upload })
        expect(result).toBe('saved')
        expect(upload).toHaveBeenCalledOnce()
    })

    it('says so when it is refused', async () => {
        const result = await sendBlessing(entry(), { keep: async () => {}, upload: async () => { throw new Error('permission-denied') } })
        expect(result).toBe('failed')
    })

    it('never holds the screen back on a bad line', async () => {
        expect(await sendBlessing(entry(), { keep: async () => {}, upload: never, budgetMs: 20 })).toBe('pending')
    })

    it('never holds the screen back when the phone itself hangs', async () => {
        expect(await sendBlessing(entry(), { keep: never, upload: never, budgetMs: 20 })).toBe('pending')
    })
})

describe('the words that ask for it', () => {
    it('names the person being celebrated', () => {
        expect(blessingAsk('bar_mitzvah', 'נועם').title).toBe('מה אתם מאחלים לנועם?')
        expect(blessingAsk('birthday', 'Noa').title).toBe('מה אתם מאחלים ל-Noa?')
    })

    it('speaks to a couple as the ones writing', () => {
        expect(blessingAsk('wedding', 'שקד & דור').title).toBe('מה אתם מאחלים לעצמכם?')
    })
})

describe('/start asks for it', () => {
    const wizard = readFileSync('src/app/start/StartWizard.jsx', 'utf8')

    it('after the book exists and is counted, and not inside the mobile app', () => {
        const counted = wizard.indexOf('trackBookOpened(window, json.weddingId)')
        const asked = wizard.indexOf('setStep(inApp ? 4 : 2)')
        expect(counted).toBeGreaterThan(-1)
        expect(asked).toBeGreaterThan(counted)
    })

    it('says the blessing is in only when that was confirmed', () => {
        expect(readFileSync('src/app/start/StartDone.jsx', 'utf8')).toContain("blessed === 'saved' ? 'הברכה שלכם בפנים")
    })

    it('can be skipped', () => {
        expect(readFileSync('src/app/start/StartBless.jsx', 'utf8')).toContain("onDone('skipped')")
    })
})
