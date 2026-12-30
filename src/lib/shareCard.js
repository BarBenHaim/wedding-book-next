// Server-only: draws the 1200×630 picture a chat app shows under a shared link. The glass look of
// /start: evening sky, Jerusalem wall, the name in giant letters and the event's own cover
// standing on the wall.
//
// Text is turned into SVG outlines with opentype.js and rasterised by sharp, so no font system is
// involved: satori bends Hebrew, and librsvg on Vercel ignores @font-face. Path data must keep a
// space between every number and close every subpath, or Linux fills only half of the word.
//
// The files read here from /public are listed in next.config.mjs (outputFileTracingIncludes).

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { parse as parseFont } from 'opentype.js'
import sharp from 'sharp'
import { ISLAND, islandBaseline, lookNamePlace, nameLines, nameRoom, nameSize } from '@/lib/namedCover'
import { allowedImage, visualOrder } from '@/lib/shareCardPlan'

const W = 1200
const H = 630
const BOOK = 306 // the cover's side on the card
const BOOK_TOP = 196
const DRAW = BOOK * 2 // the cover is drawn at twice the size and scaled down

// Each file is named in full: a path put together at run time makes the build copy all of /public
// into the function.
const FONT_PATHS = {
    black: path.join(process.cwd(), 'public', 'fonts', 'Heebo-Black.ttf'),
    bold: path.join(process.cwd(), 'public', 'fonts', 'Heebo-Bold.ttf'),
    classic: path.join(process.cwd(), 'public', 'fonts', 'FrankRuhlLibre-Bold.ttf'),
    island: path.join(process.cwd(), 'public', 'fonts', 'SuezOne-Regular.otf'),
}
const BACKDROP = path.join(process.cwd(), 'public', 'start-assets', 'glass', 'wide.webp')

const fonts = {}
function font(name) {
    if (!fonts[name]) {
        const b = readFileSync(FONT_PATHS[name])
        fonts[name] = parseFont(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))
    }
    return fonts[name]
}

function pathData(commands) {
    const n = v => v.toFixed(2)
    let out = ''
    let open = false
    for (const c of commands) {
        if (c.type === 'M') {
            out += `${open ? 'Z ' : ''}M ${n(c.x)} ${n(c.y)} `
            open = true
        } else if (c.type === 'L') out += `L ${n(c.x)} ${n(c.y)} `
        else if (c.type === 'Q') out += `Q ${n(c.x1)} ${n(c.y1)} ${n(c.x)} ${n(c.y)} `
        else if (c.type === 'C') out += `C ${n(c.x1)} ${n(c.y1)} ${n(c.x2)} ${n(c.y2)} ${n(c.x)} ${n(c.y)} `
        else if (c.type === 'Z') {
            out += 'Z '
            open = false
        }
    }
    return `${out}${open ? 'Z' : ''}`.trim()
}

// Glyph by glyph, not f.getPath(text): opentype.js runs the font's substitution tables on a whole
// string and throws on the ones these fonts carry. A letter the font does not have (an emoji in
// a name) is dropped rather than drawn as a box.
const glyphsOf = (f, text) =>
    Array.from(visualOrder(text).trim()).map(c => f.charToGlyph(c)).filter(g => g.index > 0)

/** A line of text centred on cx, shrunk until it is no wider than `room`. */
function setLine({ face, text, size, room }) {
    const f = font(face)
    const glyphs = glyphsOf(f, text)
    const units = glyphs.reduce((sum, g) => sum + g.advanceWidth, 0)
    const width = (units / f.unitsPerEm) * size
    const fitted = width > room ? (size * room) / width : size
    const scale = fitted / f.unitsPerEm
    return {
        size: fitted,
        width: units * scale,
        path: (cx, baseline) => {
            let x = cx - (units * scale) / 2
            return glyphs
                .map(g => {
                    const d = pathData(g.getPath(x, baseline, fitted).commands)
                    x += g.advanceWidth * scale
                    return d
                })
                .join(' ')
                .trim()
        },
    }
}

const svg = (w, h, body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`)

// A soft shadow: the shape in the shadow's colour, blurred on a layer of its own.
const shadow = (w, h, body, blur) => sharp(svg(w, h, body)).blur(blur).png().toBuffer()

/** Lays `input` on a w×h sheet at (left, top), trimming whatever falls outside it. */
async function placed(input, w, h, left, top) {
    const meta = await sharp(input).metadata()
    const x = Math.max(0, left)
    const y = Math.max(0, top)
    const width = Math.min(w, left + meta.width) - x
    const height = Math.min(h, top + meta.height) - y
    if (width <= 0 || height <= 0) return null
    const part = await sharp(input).extract({ left: x - left, top: y - top, width, height }).png().toBuffer()
    return { input: part, left: x, top: y }
}

function nameLayers(name, frontTop) {
    const { style, text } = name
    let percent = nameSize(text, style, name.max, name.room) * name.zoom
    const place = name.look ? lookNamePlace({ look: name.look, name: text, size: percent, y: name.y, frontTop }) : null
    if (place) percent = place.size
    const size = (percent / 100) * DRAW
    const face = style === 'island' ? 'island' : style === 'bold' ? 'black' : 'classic'
    const f = font(face)
    const lines = nameLines(text) === 2 ? splitInTwo(text) : [text]
    const room = lines.length === 1 ? DRAW * 0.96 : (nameRoom(style, name.room) / 100) * DRAW
    // the middle of the block of lines, where the book's own template puts it
    const middle = style === 'island'
        ? ((islandBaseline(text) + 0.22 * percent) / 100) * DRAW - (size * lines.length) / 2
        : ((place?.y ?? name.y) / 100) * DRAW
    const lift = ((f.ascender + f.descender) / 2 / f.unitsPerEm) * size
    const paths = lines.map((line, i) => {
        const set = setLine({ face, text: line, size, room })
        const baseline = place?.baseline !== undefined
            ? (place.baseline / 100) * DRAW - (lines.length - 1 - i) * size
            : middle + (i - (lines.length - 1) / 2) * size + lift
        return set.path(DRAW / 2, baseline)
    })
    const draw = (fill, dy) => paths.map(d => `<path d="${d}" fill="${fill}" transform="translate(0 ${dy})"/>`).join('')
    return { size, draw }
}

function splitInTwo(text) {
    const words = text.trim().split(/\s+/)
    let best = 1
    const gap = i => Math.abs(words.slice(0, i).join(' ').length - words.slice(i).join(' ').length)
    for (let i = 2; i < words.length; i++) if (gap(i) < gap(best)) best = i
    return [words.slice(0, best).join(' '), words.slice(best).join(' ')]
}

/** The front of the book, DRAW×DRAW, from a coverPlan. `load` returns a picture's bytes. */
export async function drawCover(cover, load) {
    const picture = async url => {
        if (!allowedImage(url)) throw new Error('picture not allowed')
        return load(url)
    }
    const layers = []

    if (cover.background) {
        layers.push({ input: await sharp(await picture(cover.background)).resize(DRAW, DRAW, { fit: 'cover' }).png().toBuffer() })
    }
    if (cover.photo) {
        const side = Math.round(DRAW * 0.8 * cover.photo.scale)
        const photo = await sharp(await picture(cover.photo.url)).rotate().resize(side, side, { fit: 'inside' }).png().toBuffer()
        const { width, height } = await sharp(photo).metadata()
        const at = await placed(photo, DRAW, DRAW,
            Math.round((cover.photo.x / 100) * DRAW - width / 2),
            Math.round((cover.photo.y / 100) * DRAW - height / 2))
        if (at) layers.push(at)
    }
    if (cover.frame) {
        const clear = { r: 0, g: 0, b: 0, alpha: 0 }
        layers.push({ input: await sharp(await picture(cover.frame)).resize(DRAW, DRAW, { fit: 'contain', background: clear }).png().toBuffer() })
    }
    if (cover.name) {
        const { size, draw } = nameLayers(cover.name, cover.front ? cover.front.y * 100 : null)
        if (cover.name.style === 'island') {
            layers.push({ input: await shadow(DRAW, DRAW, draw('rgba(10,30,45,0.45)', size * 0.04), Math.max(0.3, size * 0.07)) })
            layers.push({ input: svg(DRAW, DRAW, draw(cover.name.color, 0)) })
        } else {
            // the classic cover lights its letters from below; the looks' letters are plain
            const lit = cover.name.style === 'bold' || cover.name.style === 'gold' ? '' : draw('rgba(255,250,235,0.9)', size * 0.02)
            layers.push({ input: svg(DRAW, DRAW, lit + draw(cover.name.color, 0)) })
        }
        if (cover.name.style === 'island' && cover.background === ISLAND.texture && !cover.photo) {
            layers.push({ input: await sharp(await picture(ISLAND.front)).resize(DRAW, DRAW, { fit: 'cover' }).png().toBuffer() })
        }
    }
    if (cover.front) {
        const { src, x, y, w, h } = cover.front
        layers.push({
            input: await sharp(await picture(src)).resize(Math.round(w * DRAW), Math.round(h * DRAW), { fit: 'fill' }).png().toBuffer(),
            left: Math.round(x * DRAW),
            top: Math.round(y * DRAW),
        })
    }

    return sharp({ create: { width: DRAW, height: DRAW, channels: 4, background: cover.color } })
        .composite(layers)
        .png()
        .toBuffer()
}

/** The cover as a standing book: page edges on the left and below (the spine of a Hebrew book is right). */
async function book(face, side) {
    const pad = 40
    const box = side + pad * 2
    const front = await sharp(face)
        .resize(side, side)
        .composite([
            {
                input: svg(side, side, `<defs><linearGradient id="s" x1="1" x2="0" y1="0" y2="0">
                    <stop offset="0" stop-color="#3c2305" stop-opacity="0.34"/><stop offset="0.065" stop-color="#3c2305" stop-opacity="0"/>
                </linearGradient></defs><rect width="${side}" height="${side}" fill="url(#s)"/>
                <rect x="0.5" y="0.5" width="${side - 1}" height="${side - 1}" rx="5" fill="none" stroke="#5a3c14" stroke-opacity="0.28"/>`),
            },
            { input: svg(side, side, `<rect width="${side}" height="${side}" rx="5" fill="#fff"/>`), blend: 'dest-in' },
        ])
        .png()
        .toBuffer()
    const sheet = (d, fill, edge) =>
        `<rect x="${pad - d}" y="${pad + d}" width="${side}" height="${side}" rx="5" fill="${fill}" stroke="${edge}"/>`
    return {
        pad,
        input: await sharp({ create: { width: box, height: box, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
            .composite([
                { input: await shadow(box, box, `<rect x="${pad - 6}" y="${pad + 20}" width="${side}" height="${side}" rx="8" fill="rgba(35,18,0,0.6)"/>`, 13) },
                { input: svg(box, box, sheet(8, '#e8d9b3', '#bfa468') + sheet(4, '#f6ecd5', '#cdb582')) },
                { input: front, left: pad, top: pad },
            ])
            .png()
            .toBuffer(),
    }
}

/** Sky and wall, with a touch of evening at the top so white letters read. */
async function stage() {
    const wide = 1385 // the wall of wide.webp lands 490px from the top
    const back = await sharp(readFileSync(BACKDROP))
        .resize(wide)
        .extract({ left: Math.round((wide - W) / 2), top: 0, width: W, height: H })
        .png()
        .toBuffer()
    const evening = svg(W, H, `<defs><linearGradient id="e" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stop-color="#0a1636" stop-opacity="0.78"/>
        <stop offset="0.45" stop-color="#16295a" stop-opacity="0.42"/>
        <stop offset="0.75" stop-color="#16295a" stop-opacity="0"/>
    </linearGradient></defs><rect width="${W}" height="${H}" fill="url(#e)"/>`)
    return sharp(back).composite([{ input: evening }]).png().toBuffer()
}

/** The frosted pill on the wall. */
async function pill(under, text) {
    const set = setLine({ face: 'bold', text, size: 30, room: 520 })
    const width = Math.round(set.width + 84)
    const height = 62
    const left = Math.round((W - width) / 2)
    const top = 540
    const round = `<rect width="${width}" height="${height}" rx="${height / 2}" fill="#fff"/>`
    const frost = await sharp(under)
        .extract({ left, top, width, height })
        .blur(14)
        .composite([
            { input: svg(width, height, `<rect width="${width}" height="${height}" fill="#fff" fill-opacity="0.66"/>`) },
            { input: svg(width, height, round), blend: 'dest-in' },
        ])
        .ensureAlpha()
        .png()
        .toBuffer()
    return [
        { input: await shadow(W, H, `<rect x="${left}" y="${top + 8}" width="${width}" height="${height}" rx="${height / 2}" fill="rgba(40,22,0,0.4)"/>`, 11) },
        { input: frost, left, top },
        {
            input: svg(W, H, `<rect x="${left + 0.75}" y="${top + 0.75}" width="${width - 1.5}" height="${height - 1.5}" rx="${height / 2}"
                fill="none" stroke="#fff" stroke-opacity="0.9" stroke-width="1.5"/>
                <path d="${set.path(W / 2, top + height / 2 + set.size * 0.35)}" fill="#14213f"/>`),
        },
    ]
}

/** The words behind whatever stands on the wall. */
async function title({ over, word, standing }) {
    const big = setLine({ face: 'black', text: word, size: standing ? 200 : 250, room: 1100 })
    // with a book on the wall the letters' feet tuck a little behind its top
    const baseline = standing ? BOOK_TOP + big.size * 0.035 : 428
    const d = big.path(W / 2, baseline)
    const layers = [
        { input: await shadow(W, H, `<path d="${d}" fill="rgba(8,18,45,0.5)" transform="translate(0 6)"/>`, 12) },
        { input: svg(W, H, `<path d="${d}" fill="#fff"/>`) },
    ]
    if (over) {
        const small = setLine({ face: 'bold', text: over, size: 34, room: 900 })
        const at = Math.max(44, baseline - big.size * 0.72 - 20)
        layers.push({ input: svg(W, H, `<path d="${small.path(W / 2, at)}" fill="#fff" fill-opacity="0.94"/>`) })
    }
    return layers
}

async function finish(layers, pillText) {
    const scene = await sharp(await stage()).composite(layers).png().toBuffer()
    const all = pillText ? await sharp(scene).composite(await pill(scene, pillText)).png().toBuffer() : scene
    return sharp(all).jpeg({ quality: 86, mozjpeg: true }).toBuffer()
}

/** The card of one event. A cover that cannot be loaded leaves the card with the name alone. */
export async function renderShareCard({ over, word, pill: pillText, cover }, load) {
    let front = null
    if (cover) {
        try {
            front = await book(await drawCover(cover, load), BOOK)
        } catch {
            front = null
        }
    }
    const layers = await title({ over, word, standing: Boolean(front) })
    if (front) layers.push({ input: front.input, left: (W - BOOK) / 2 - front.pad, top: BOOK_TOP - front.pad })
    return finish(layers, pillText)
}

/** The app's own card: three covers fanned out, as the thank-you screen shows them. */
export async function renderFanCard({ word, pill: pillText, covers }, load) {
    const layers = await title({ word, standing: true })
    const [first, last, middle] = covers
    const clear = { r: 0, g: 0, b: 0, alpha: 0 }
    for (const { cover, tilt, shift } of [
        { cover: first, tilt: 8, shift: 268 },
        { cover: last, tilt: -8, shift: -268 },
        { cover: middle, tilt: 0, shift: 0 },
    ]) {
        const side = tilt ? 256 : BOOK
        const drawn = await book(await drawCover(cover, load), side)
        const turned = await sharp(drawn.input).rotate(tilt, { background: clear }).png().toBuffer()
        const { width, height } = await sharp(turned).metadata()
        const cy = (tilt ? BOOK_TOP + BOOK - side / 2 - 8 : BOOK_TOP + side / 2)
        const at = await placed(turned, W, H, Math.round(W / 2 + shift - width / 2), Math.round(cy - height / 2))
        if (at) layers.push(at)
    }
    return finish(layers, pillText)
}

/**
 * The book alone, standing on the e-mail's parchment (#FDF1DA), for the e-mails that show the owner their
 * own cover. Throws when the cover cannot be drawn: the e-mail then shows the name alone.
 */
export async function renderCoverOnPaper(cover, load, { side = 520, paper = '#FDF1DA' } = {}) {
    const front = await book(await drawCover(cover, load), side)
    const box = side + front.pad * 2
    return sharp({ create: { width: box, height: box, channels: 3, background: paper } })
        .composite([{ input: front.input, left: 0, top: 0 }])
        .jpeg({ quality: 88, mozjpeg: true })
        .toBuffer()
}
