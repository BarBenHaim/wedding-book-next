// PDF files for the printer. The window renders every page as a JPEG at the
// supplier's size (300 dpi); this puts those JPEGs into PDFs, one PDF page per
// picture, the page being exactly as large as the printed piece in cm.
//
// Why a small writer here instead of a PDF library: a 64-page book is about
// 100 MB of JPEG. Libraries turn every picture into a base64 string first;
// this one copies each JPEG into the file as it is (PDF can hold a JPEG
// untouched, DCTDecode), so nothing is re-compressed and nothing is held as a
// giant string. The result is a list of parts for `new Blob(parts)`.
//
// Pure: no React, no browser. A part is a Uint8Array, or the picture's own
// Blob in the browser, passed through as it came. Pictures are RGB JPEGs, which
// is what a canvas makes.

const PT_PER_CM = 72 / 2.54

export const cmToPt = cm => Math.round(cm * PT_PER_CM * 100) / 100

const encoder = new TextEncoder()

// A text string for the info dictionary: UTF-16 with a byte-order mark in hex,
// which PDF reads as Unicode (the title can be Hebrew).
function pdfText(value) {
    const text = String(value ?? '')
    let hex = 'FEFF'
    for (let i = 0; i < text.length; i++) hex += text.charCodeAt(i).toString(16).padStart(4, '0').toUpperCase()
    return `<${hex}>`
}

const lengthOf = data => (typeof data.byteLength === 'number' ? data.byteLength : data.size)

// A JPEG's own pixel size, read from its start-of-frame marker (the first few
// KB of a canvas JPEG). The PDF states this size for the picture, so it has to
// be the real one, whatever the canvas was asked for. data: Uint8Array or Blob.
export async function measureJpeg(data) {
    const head = data instanceof Uint8Array ? data.subarray(0, 65536) : new Uint8Array(await data.slice(0, 65536).arrayBuffer())
    if (head.length < 4 || head[0] !== 0xff || head[1] !== 0xd8) throw new Error('התמונה אינה JPG')
    let i = 2
    while (i + 9 < head.length) {
        if (head[i] !== 0xff) { i++; continue }
        const marker = head[i + 1]
        if (marker === 0xff) { i++; continue }
        if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) { i += 2; continue }
        // start of frame: baseline, extended or progressive (not the 0xc4, 0xc8 and 0xcc markers)
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
            return { heightPx: (head[i + 5] << 8) | head[i + 6], widthPx: (head[i + 7] << 8) | head[i + 8] }
        }
        i += 2 + ((head[i + 2] << 8) | head[i + 3])
    }
    throw new Error('לא נמצא גודל ב-JPG')
}

/**
 * @param {Array<{data: Uint8Array|Blob, widthPx: number, heightPx: number, widthCm: number, heightCm: number}>} pages
 *   one picture per PDF page; the picture fills the page
 * @param {{title?: string}} [options]
 * @returns {{parts: Array<Uint8Array|Blob>, bytes: number}}
 */
export function buildPdf(pages, { title = '' } = {}) {
    if (!Array.isArray(pages) || !pages.length) throw new Error('no pages')

    const parts = []
    let offset = 0
    const offsets = []
    const push = part => {
        parts.push(part)
        offset += lengthOf(part)
    }
    const text = value => push(encoder.encode(value))
    const begin = id => {
        offsets[id] = offset
        text(`${id} 0 obj\n`)
    }

    // object numbers: 1 catalog, 2 page tree, 3 info, then three per page (page, content, picture)
    const pageId = n => 4 + n * 3
    const contentId = n => 5 + n * 3
    const imageId = n => 6 + n * 3
    const objectCount = 3 + pages.length * 3

    // the header's second line holds high bytes, so tools treat the file as binary
    push(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]))

    begin(1)
    text('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n')

    begin(2)
    text(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, n) => `${pageId(n)} 0 R`).join(' ')}] >>\nendobj\n`)

    begin(3)
    text(`<< /Title ${pdfText(title)} /Producer ${pdfText('Wedding Tales')} >>\nendobj\n`)

    pages.forEach((page, n) => {
        const w = cmToPt(page.widthCm)
        const h = cmToPt(page.heightCm)
        const content = encoder.encode(`q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q\n`)

        begin(pageId(n))
        text(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${imageId(n)} 0 R >> >> /Contents ${contentId(n)} 0 R >>\nendobj\n`)

        begin(contentId(n))
        text(`<< /Length ${content.length} >>\nstream\n`)
        push(content)
        text('endstream\nendobj\n')

        begin(imageId(n))
        text(`<< /Type /XObject /Subtype /Image /Width ${page.widthPx} /Height ${page.heightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${lengthOf(page.data)} >>\nstream\n`)
        push(page.data)
        text('\nendstream\nendobj\n')
    })

    const xrefAt = offset
    let xref = `xref\n0 ${objectCount + 1}\n0000000000 65535 f \n`
    for (let id = 1; id <= objectCount; id++) xref += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`
    xref += `trailer\n<< /Size ${objectCount + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`
    text(xref)

    return { parts, bytes: offset }
}
