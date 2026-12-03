// Picabook's hard cover is one wraparound picture. Its editor draws it on a
// 919 x 454 canvas where only two dashed faces show (x 38-450 and 470-882,
// y 20-435); everything around them folds over the board. Each cover picture
// sits exactly on its face, the band around it is the picture mirrored and
// softened, and the spine blends from one side to the other.
//
// Works on plain RGBA arrays ({ width, height, data }), so the same code runs
// on a browser canvas and in the tests. A Hebrew book opens from the right:
// the front cover is the LEFT face.

const UNITS = { width: 919, height: 454, leftX: 38, split: 450, rightX: 470, faceWidth: 412, top: 20, bottom: 435 }

export function coverWrapGeometry(height) {
    const u = v => Math.round((v * height) / UNITS.height)
    return {
        width: u(UNITS.width),
        height,
        leftX: u(UNITS.leftX),
        rightX: u(UNITS.rightX),
        spine: { x: u(UNITS.split), width: u(UNITS.rightX) - u(UNITS.split) },
        // both faces are one size, so a single resize fits either picture
        face: { width: u(UNITS.split) - u(UNITS.leftX), height: u(UNITS.bottom) - u(UNITS.top), top: u(UNITS.top) },
    }
}

// the position inside 0..size-1 that a mirrored position folds back to
function mirror(i, size) {
    const period = size * 2
    const m = ((i % period) + period) % period
    return m < size ? m : period - 1 - m
}

// Paints one half of the wrap (x0 <= x < x1): the picture mirrored around its face.
function paintHalf(out, picture, faceX, faceTop, x0, x1) {
    const columns = new Int32Array(x1 - x0)
    for (let x = x0; x < x1; x++) columns[x - x0] = mirror(x - faceX, picture.width) * 4
    for (let y = 0; y < out.height; y++) {
        const row = mirror(y - faceTop, picture.height) * picture.width * 4
        let to = (y * out.width + x0) * 4
        for (let x = 0; x < columns.length; x++, to += 4) {
            const from = row + columns[x]
            out.data[to] = picture.data[from]
            out.data[to + 1] = picture.data[from + 1]
            out.data[to + 2] = picture.data[from + 2]
            out.data[to + 3] = 255
        }
    }
}

// Box blur of one line of one channel, edges repeated.
function blurLine(src, dst, length, radius) {
    const clamp = i => (i < 0 ? 0 : i >= length ? length - 1 : i)
    const span = radius * 2 + 1
    let sum = 0
    for (let i = -radius; i <= radius; i++) sum += src[clamp(i)]
    for (let i = 0; i < length; i++) {
        dst[i] = sum / span
        sum += src[clamp(i + radius + 1)] - src[clamp(i - radius)]
    }
}

// Three box passes in each direction, which looks like a gaussian blur.
function soften(image, x0, x1, radius) {
    if (radius < 1) return
    const { width, height, data } = image
    const pass = (lines, length, offset) => {
        let a = new Float32Array(length), b = new Float32Array(length)
        for (let line = 0; line < lines; line++) {
            for (let c = 0; c < 3; c++) {
                for (let i = 0; i < length; i++) a[i] = data[offset(line, i) + c]
                for (let n = 0; n < 3; n++) { blurLine(a, b, length, radius); const t = a; a = b; b = t }
                for (let i = 0; i < length; i++) data[offset(line, i) + c] = a[i]
            }
        }
    }
    pass(height, x1 - x0, (y, i) => (y * width + x0 + i) * 4)
    pass(x1 - x0, height, (x, i) => (i * width + x0 + x) * 4)
}

function paintFace(out, picture, faceX, faceTop) {
    for (let y = 0; y < picture.height; y++) {
        const from = y * picture.width * 4
        out.data.set(picture.data.subarray(from, from + picture.width * 4), ((faceTop + y) * out.width + faceX) * 4)
    }
}

// The colour of each row just inside one side of the spine, smoothed downwards.
function edgeColumn(out, x0, columns, radius) {
    const channels = [0, 1, 2].map(c => {
        let a = new Float32Array(out.height), b = new Float32Array(out.height)
        for (let y = 0; y < out.height; y++) {
            let sum = 0
            for (let x = x0; x < x0 + columns; x++) sum += out.data[(y * out.width + x) * 4 + c]
            a[y] = sum / columns
        }
        for (let n = 0; n < 3; n++) { blurLine(a, b, out.height, radius); const t = a; a = b; b = t }
        return a
    })
    return channels
}

/**
 * @param {{width:number,height:number,data:Uint8ClampedArray}} left  picture for the left face, already face sized
 * @param {{width:number,height:number,data:Uint8ClampedArray}} right picture for the right face, already face sized
 * @param {number} height pixel height of the wrap
 * @param {object} [geometry] another printer's wrap, shaped like coverWrapGeometry (plus an optional `scale`
 *   for the softening, 1 when the face is about 2200 px high, and an optional `soften` blur radius in px for
 *   the band around the faces); Picabook's own when omitted
 */
export function buildCoverWrap(left, right, height, geometry) {
    const g = geometry || coverWrapGeometry(height)
    const scale = g.scale ?? height / 2410
    for (const picture of [left, right]) {
        if (picture.width !== g.face.width || picture.height !== g.face.height) {
            throw new Error(`a cover picture must be face sized: ${g.face.width}x${g.face.height}`)
        }
    }
    const out = { width: g.width, height, data: new Uint8ClampedArray(g.width * height * 4) }
    const spineEnd = g.spine.x + g.spine.width
    const halves = [[left, g.leftX, 0, g.spine.x], [right, g.rightX, spineEnd, g.width]]
    const radius = g.soften ?? Math.round(scale * 9)
    for (const [picture, faceX, x0, x1] of halves) {
        paintHalf(out, picture, faceX, g.face.top, x0, x1)
        soften(out, x0, x1, radius)
        paintFace(out, picture, faceX, g.face.top)
    }
    const columns = Math.max(1, Math.round(scale * 24))
    const smooth = Math.round(scale * 40)
    const a = edgeColumn(out, g.spine.x - columns, columns, smooth)
    const b = edgeColumn(out, spineEnd, columns, smooth)
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < g.spine.width; x++) {
            const t = g.spine.width > 1 ? x / (g.spine.width - 1) : 0
            const to = (y * g.width + g.spine.x + x) * 4
            for (let c = 0; c < 3; c++) out.data[to + c] = a[c][y] * (1 - t) + b[c][y] * t
            out.data[to + 3] = 255
        }
    }
    return out
}
