// What the print window works out by itself when it opens on an event: which
// album and size to start from (the last ones used), whether the book fits the
// album, and what to tell Bar before he downloads (nothing to print, too long,
// empty blessings, a size that is not the one we sell). Pure, no React.
import { describe, expect, it } from 'vitest'
import {
    PRINT_PREFS_KEY, SOLD_BOOK_CM, bookLengthOf, choosePrintDefaults, loadPrintPrefs, normalizePrefs, printChecks,
    printVerdict, readPrintPrefs, savePrintPrefs,
} from '@/lib/printPlan'
import { picabookLayout } from '@/lib/picabookLayout'
import { PAGE_MIN, PAGE_STEP, maxPagesFor, printSpec } from '@/lib/printSpecs'

const pages = n => Array.from({ length: n }, (_, i) => ({ id: `p${i}` }))
const layoutOf = (n, max = 160) => picabookLayout(pages(n), { min: PAGE_MIN, max, step: PAGE_STEP })
const specOf = (typeId, size, count) => printSpec({ type: typeId, size, pages: count })

describe('normalizePrefs', () => {
    it('starts from a hard 20x20 book as single pages', () => {
        expect(normalizePrefs(null)).toEqual({ typeId: 'hard', sizeKey: '20x20', unit: 'pages', keepLastPage: true })
        expect(normalizePrefs('garbage')).toEqual(normalizePrefs(null))
    })
    it('keeps a valid saved choice', () => {
        const p = normalizePrefs({ typeId: 'flat', sizeKey: '29x29', unit: 'spreads', keepLastPage: false })
        expect(p).toEqual({ typeId: 'flat', sizeKey: '29x29', unit: 'spreads', keepLastPage: false })
    })
    it('drops a size the type does not make, and a unit nobody knows', () => {
        const p = normalizePrefs({ typeId: 'hard', sizeKey: '99x99', unit: 'scroll' })
        expect(p.sizeKey).toBe('20x20')
        expect(p.unit).toBe('pages')
    })
    it('a rectangular size is not offered (the book is square), so it falls back', () => {
        expect(normalizePrefs({ typeId: 'hard', sizeKey: '15x21' }).sizeKey).toBe('20x20')
    })
    it('an unknown type falls back to hard, and the unit follows the type when none is saved', () => {
        expect(normalizePrefs({ typeId: 'leather' }).typeId).toBe('hard')
        expect(normalizePrefs({ typeId: 'flat' }).unit).toBe('spreads')
    })
    it('only a real boolean changes the last-page switch', () => {
        expect(normalizePrefs({ keepLastPage: 0 }).keepLastPage).toBe(true)
        expect(normalizePrefs({ keepLastPage: false }).keepLastPage).toBe(false)
    })
    it('the cover switch is never remembered: every event starts with its cover', () => {
        expect(normalizePrefs({ includeCover: false })).not.toHaveProperty('includeCover')
    })
})

describe('choosePrintDefaults', () => {
    it('uses the saved choice when the book fits it', () => {
        const d = choosePrintDefaults({ saved: { typeId: 'soft', sizeKey: '29x29' }, bookLength: 30 })
        expect(d).toMatchObject({ typeId: 'soft', sizeKey: '29x29', moved: false })
    })
    it('moves off an album that is too short for the book, and says so', () => {
        // flat albums stop at 80 pages
        const d = choosePrintDefaults({ saved: { typeId: 'flat', sizeKey: '20x20', unit: 'spreads' }, bookLength: 100 })
        expect(d.moved).toBe(true)
        expect(d.typeId).toBe('hard')
        expect(d.sizeKey).toBe('20x20')
        expect(d.unit).toBe('pages')
        expect(maxPagesFor(d.typeId)).toBeGreaterThanOrEqual(100)
    })
    it('keeps the size when the new type makes it', () => {
        const d = choosePrintDefaults({ saved: { typeId: 'flat', sizeKey: '29x29' }, bookLength: 100 })
        expect(d.sizeKey).toBe('29x29')
    })
    it('a book longer than every album stays where it is: the window then says it is too long', () => {
        const d = choosePrintDefaults({ saved: { typeId: 'hard' }, bookLength: 400 })
        expect(d.typeId).toBe('hard')
        expect(d.moved).toBe(false)
    })
    it('with nothing saved and a short book it starts from the usual album', () => {
        expect(choosePrintDefaults({ saved: null, bookLength: 12 })).toMatchObject({ typeId: 'hard', sizeKey: '20x20', unit: 'pages', moved: false, remembered: false })
    })
    it('says when the start came from a saved choice, so the window can tell Bar', () => {
        expect(choosePrintDefaults({ saved: { typeId: 'soft' }, bookLength: 12 }).remembered).toBe(true)
        expect(choosePrintDefaults({ saved: 'junk', bookLength: 12 }).remembered).toBe(false)
    })
})

describe('printChecks', () => {
    const base = () => ({
        entries: Array.from({ length: 30 }, (_, i) => ({ id: `e${i}`, name: 'דני', text: 'מזל טוב', imageUrl: 'https://x/y.jpg' })),
        layout: layoutOf(30),
        spec: specOf('hard', '20x20', 32),
        typeId: 'hard',
        sizeKey: '20x20',
    })
    const codes = checks => checks.map(c => c.code)

    it('a good book has only the size note, and is ready', () => {
        const checks = printChecks(base())
        expect(codes(checks)).toEqual(['size-not-sold'])
        expect(printVerdict(checks)).toBe('ready')
    })

    it('says "closest" only when the chosen size really is the closest the album makes', () => {
        const near = printChecks(base()).find(c => c.code === 'size-not-sold')
        expect(near.text).toContain('20×20')
        expect(near.text).toContain('הקרוב ביותר')
        const far = printChecks({ ...base(), sizeKey: '29x29' }).find(c => c.code === 'size-not-sold')
        expect(far.text).not.toContain('הקרוב ביותר')
        expect(far.text).toContain('20×20')
    })

    it('a 22x22 style size note is not raised when the size is the one sold', () => {
        // none of the supplier sizes is 22, so this only proves the rule reads SOLD_BOOK_CM
        expect(SOLD_BOOK_CM).toBe(22)
        const checks = printChecks({ ...base(), sizeKey: '22x22' })
        expect(codes(checks)).not.toContain('size-not-sold')
    })

    it('an event without blessings blocks the download', () => {
        const checks = printChecks({ ...base(), entries: [], layout: layoutOf(0) })
        expect(codes(checks)).toContain('no-blessings')
        expect(printVerdict(checks)).toBe('blocked')
    })

    it('a book that is too long for the album blocks the download and names the limit', () => {
        const long = layoutOf(170)
        const checks = printChecks({ ...base(), layout: long, spec: specOf('hard', '20x20', long.count) })
        const hit = checks.find(c => c.code === 'too-long')
        expect(hit.level).toBe('block')
        expect(hit.text).toContain('160')
        expect(printVerdict(checks)).toBe('blocked')
    })

    it('a page count with no spine in the sheet blocks (the cover cannot be sized)', () => {
        const checks = printChecks({ ...base(), spec: { ...base().spec, spineMm: null } })
        expect(codes(checks)).toContain('no-spine')
        expect(printVerdict(checks)).toBe('blocked')
    })

    it('empty blessings (no name, no text, no photo) are counted; a name alone is drawn on the page, a blank page is on purpose', () => {
        const entries = base().entries
        entries[3] = { id: 'x1', name: '', text: null, imageUrl: null }
        entries[4] = { id: 'x2', name: '  ', text: '   ', imageUrl: null }
        entries[5] = { id: 'x3', kind: 'blank', text: '', imageUrl: null }
        entries[6] = { id: 'x4', name: 'רק שם', text: '', imageUrl: null }
        const hit = printChecks({ ...base(), entries }).find(c => c.code === 'empty-blessings')
        expect(hit.level).toBe('warn')
        expect(hit.text).toContain('2')
    })

    it('a photo replacement counts as a photo', () => {
        const entries = base().entries
        entries[0] = { id: 'r', text: '', imageUrl: null, imageUrlOverride: 'https://x/new.jpg' }
        expect(codes(printChecks({ ...base(), entries }))).not.toContain('empty-blessings')
    })

    it('many decorative pages are flagged, a few are not', () => {
        const few = layoutOf(30)               // 30 -> 32: 2 added
        expect(codes(printChecks({ ...base(), layout: few }))).not.toContain('many-decorative')
        const many = layoutOf(2)               // 2 -> 24: 22 added
        const hit = printChecks({ ...base(), entries: base().entries.slice(0, 2), layout: many, spec: specOf('hard', '20x20', many.count) }).find(c => c.code === 'many-decorative')
        expect(hit.level).toBe('warn')
        expect(hit.text).toContain('22')
    })

    it('checks come blockers first, then warnings, then notes', () => {
        const entries = [{ id: 'x', text: '', imageUrl: null }]
        const checks = printChecks({ ...base(), entries, layout: layoutOf(1) })
        const order = checks.map(c => c.level)
        const rank = { block: 0, warn: 1, info: 2 }
        expect([...order].sort((a, b) => rank[a] - rank[b])).toEqual(order)
    })
})

describe('printVerdict', () => {
    it('ready when nothing is raised, or only a note', () => {
        expect(printVerdict([])).toBe('ready')
        expect(printVerdict([{ level: 'info' }])).toBe('ready')
    })
    it('review when there is a warning', () => {
        expect(printVerdict([{ level: 'warn' }, { level: 'info' }])).toBe('review')
    })
    it('blocked when any check blocks', () => {
        expect(printVerdict([{ level: 'warn' }, { level: 'block' }])).toBe('blocked')
    })
})

describe('remembering the last choice', () => {
    const memory = () => {
        const data = new Map()
        return { getItem: k => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), data }
    }
    it('writes what was chosen and reads it back', () => {
        const s = memory()
        savePrintPrefs(s, { typeId: 'soft', sizeKey: '29x29', unit: 'spreads', keepLastPage: true })
        expect(s.data.has(PRINT_PREFS_KEY)).toBe(true)
        expect(loadPrintPrefs(s)).toEqual({ typeId: 'soft', sizeKey: '29x29', unit: 'spreads', keepLastPage: true })
        expect(readPrintPrefs(s)).toMatchObject({ typeId: 'soft' })
    })
    it('nothing saved, broken JSON or no storage all give the starting choice', () => {
        const start = normalizePrefs(null)
        expect(loadPrintPrefs(memory())).toEqual(start)
        const bad = memory(); bad.setItem(PRINT_PREFS_KEY, '{nope')
        expect(loadPrintPrefs(bad)).toEqual(start)
        expect(loadPrintPrefs(null)).toEqual(start)
    })
    it('a storage that throws (private mode, quota) never breaks the window', () => {
        const boom = { getItem() { throw new Error('denied') }, setItem() { throw new Error('denied') } }
        expect(() => savePrintPrefs(boom, normalizePrefs(null))).not.toThrow()
        expect(loadPrintPrefs(boom)).toEqual(normalizePrefs(null))
    })
    it('reads nothing when nothing, or something broken, was saved', () => {
        expect(readPrintPrefs(memory())).toBeNull()
        expect(readPrintPrefs(null)).toBeNull()
        const bad = memory(); bad.setItem(PRINT_PREFS_KEY, '[1,2]')
        expect(readPrintPrefs(bad)).toBeNull()
    })
    it('saves only the four choices, never anything about the event or the cover', () => {
        const s = memory()
        savePrintPrefs(s, { ...normalizePrefs(null), includeCover: false, weddingId: 'abc', title: 'x' })
        expect(Object.keys(JSON.parse(s.data.get(PRINT_PREFS_KEY))).sort()).toEqual(['keepLastPage', 'sizeKey', 'typeId', 'unit'])
    })
})

describe('bookLengthOf', () => {
    it('counts the pages without the decorative leaves at the end', () => {
        const list = [...pages(80), { id: '__d', _divider: true }]
        expect(bookLengthOf(list)).toBe(80)
    })
    it('keeps decorative leaves that sit inside the book', () => {
        const list = [...pages(10), { id: '__d', _divider: true }, ...pages(10)]
        expect(bookLengthOf(list)).toBe(21)
    })
    it('an empty or missing list is zero', () => {
        expect(bookLengthOf([])).toBe(0)
        expect(bookLengthOf(null)).toBe(0)
    })
    it('a flat album keeps a book of exactly 80 real pages and moves off 84', () => {
        const saved = { typeId: 'flat', sizeKey: '20x20' }
        expect(choosePrintDefaults({ saved, bookLength: bookLengthOf([...pages(80), { _divider: true }]) }).moved).toBe(false)
        expect(choosePrintDefaults({ saved, bookLength: bookLengthOf(pages(81)) }).moved).toBe(true)
    })
})
