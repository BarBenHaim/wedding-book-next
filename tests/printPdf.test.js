import { describe, expect, it } from 'vitest'
import { buildPdf, cmToPt, measureJpeg } from '../src/lib/printPdf'

// a tiny real JPEG, 8x6 colour
const COLOR_JPEG = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAAGAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD0iiiiv5yP1U//2Q==', 'base64')

const join = parts => Buffer.concat(parts.map(p => Buffer.from(p)))
const asText = parts => join(parts).toString('latin1')

describe('measureJpeg', () => {
    it('reads the real pixel size from bytes or from a Blob', async () => {
        expect(await measureJpeg(new Uint8Array(COLOR_JPEG))).toEqual({ widthPx: 8, heightPx: 6 })
        expect(await measureJpeg(new Blob([COLOR_JPEG], { type: 'image/jpeg' }))).toEqual({ widthPx: 8, heightPx: 6 })
    })

    it('refuses bytes that are not a JPEG', async () => {
        await expect(measureJpeg(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]))).rejects.toThrow()
        await expect(measureJpeg(new Blob(['hello']))).rejects.toThrow()
    })
})

describe('cmToPt', () => {
    it('turns the printer\'s cm into PDF points (72 per inch)', () => {
        expect(cmToPt(2.54)).toBe(72)
        expect(cmToPt(20.5)).toBeCloseTo(581.1, 1)
        expect(cmToPt(46)).toBeCloseTo(1303.94, 1)
    })
})

describe('buildPdf', () => {
    const page = (data, extra = {}) => ({ data: new Uint8Array(data), widthPx: 8, heightPx: 6, widthCm: 20.5, heightCm: 20.5, ...extra })

    it('writes one PDF page per picture, as large as the printed piece', () => {
        const { parts } = buildPdf([page(COLOR_JPEG), page(COLOR_JPEG, { widthCm: 41, heightCm: 20.5 })], { title: 'test' })
        const text = asText(parts)
        expect(text.startsWith('%PDF-1.4')).toBe(true)
        expect(text.trimEnd().endsWith('%%EOF')).toBe(true)
        expect(text).toContain('/Type /Pages /Count 2')
        expect(text).toContain('/MediaBox [0 0 581.1 581.1]')
        expect(text).toContain('/MediaBox [0 0 1162.2 581.1]')
    })

    it('puts each JPEG in untouched, with its own pixel size', () => {
        const { parts } = buildPdf([page(COLOR_JPEG, { widthPx: 8, heightPx: 6 })])
        const file = join(parts)
        expect(file.includes(COLOR_JPEG)).toBe(true)
        const text = file.toString('latin1')
        expect(text).toContain('/Width 8 /Height 6 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode')
        expect(text).toContain(`/Length ${COLOR_JPEG.length}`)
    })

    it('draws the picture over the whole page', () => {
        const text = asText(buildPdf([page(COLOR_JPEG)]).parts)
        expect(text).toContain('q 581.1 0 0 581.1 0 0 cm /Im0 Do Q')
    })

    it('has a cross-reference table whose offsets land on the objects', () => {
        const { parts, bytes } = buildPdf([page(COLOR_JPEG), page(COLOR_JPEG), page(COLOR_JPEG)], { title: 'ספר' })
        const file = join(parts)
        expect(file.length).toBe(bytes)
        const text = file.toString('latin1')
        const startxref = Number(/startxref\n(\d+)\n%%EOF/.exec(text)[1])
        expect(text.slice(startxref, startxref + 4)).toBe('xref')
        const rows = text.slice(startxref).split('\n')
        const size = Number(rows[1].split(' ')[1])
        expect(size).toBe(1 + 3 + 3 * 3)
        for (let id = 1; id < size; id++) {
            const offset = Number(rows[2 + id].slice(0, 10))
            expect(text.slice(offset, offset + `${id} 0 obj`.length)).toBe(`${id} 0 obj`)
        }
    })

    it('keeps a Hebrew title as Unicode in the info dictionary', () => {
        const text = asText(buildPdf([page(COLOR_JPEG)], { title: 'שלום' }).parts)
        expect(text).toContain('/Title <FEFF05E905DC05D505DD>')
    })

    it('takes a Blob as a picture and counts it by size', () => {
        const blob = new Blob([COLOR_JPEG], { type: 'image/jpeg' })
        const { parts, bytes } = buildPdf([{ data: blob, widthPx: 8, heightPx: 6, widthCm: 10, heightCm: 10 }])
        expect(parts.includes(blob)).toBe(true)
        expect(bytes).toBeGreaterThan(COLOR_JPEG.length)
    })

    it('refuses an empty list', () => {
        expect(() => buildPdf([])).toThrow()
    })
})
