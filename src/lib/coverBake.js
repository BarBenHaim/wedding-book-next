// Paints the pictures of a cover look (lib/coverLooks.js) on a canvas. Browser only. Nothing is
// written here: the cover template writes the name, over the background and under the front picture.

import { LOOKS, TONES, goldOn, plainArt } from './coverLooks'

const sheet = (w, h = w) => Object.assign(document.createElement('canvas'), { width: Math.round(w), height: Math.round(h) })

const rgba = (hex, a) => {
    const n = parseInt(hex.slice(1), 16)
    return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${a})`
}

function backdrop(x, S, t) {
    x.fillStyle = t.base
    x.fillRect(0, 0, S, S)
    const g = x.createRadialGradient(S / 2, S * 0.36, 0, S / 2, S * 0.36, S * 0.82)
    g.addColorStop(0, rgba(t.glow, 0.95))
    g.addColorStop(0.55, rgba(t.base, 0.2))
    g.addColorStop(1, rgba(t.deep, t.light ? 0.65 : 0.9))
    x.fillStyle = g
    x.fillRect(0, 0, S, S)
}

/**
 * Cover-fit the photo into a box. focal x, y = percent of the spare width / height that is cut on the
 * near side; z = closer than fitting, so that a photo the shape of the box has room to move too.
 */
function fill(x, img, bx, by, bw, bh, focal) {
    const w = img.naturalWidth || img.width
    const h = img.naturalHeight || img.height
    const k = Math.max(bw / w, bh / h) * (focal.z || 1)
    x.save()
    x.beginPath()
    x.rect(bx, by, bw, bh)
    x.clip()
    x.drawImage(img, bx - ((w * k - bw) * focal.x) / 100, by - ((h * k - bh) * focal.y) / 100, w * k, h * k)
    x.restore()
}

/** A soft run from clear to `colour` between two heights, solid below. */
function melt(x, S, from, to, colour, upTo) {
    const g = x.createLinearGradient(0, from, 0, to)
    for (let i = 0; i <= 10; i++) {
        const t = i / 10
        g.addColorStop(t, rgba(colour, +(upTo * t * t * (3 - 2 * t)).toFixed(3)))
    }
    x.fillStyle = g
    x.fillRect(0, from, S, to - from)
    x.fillStyle = rgba(colour, upTo)
    x.fillRect(0, to, S, S - to)
}

/** The photo in a round window with two gold rings. */
function medallion(x, S, gold, photo, focal, cy, r) {
    const cx = S / 2
    const pane = sheet(S)
    const p = pane.getContext('2d')
    p.beginPath()
    p.arc(cx, cy, r, 0, Math.PI * 2)
    p.clip()
    fill(p, photo, cx - r, cy - r, r * 2, r * 2, focal)
    x.drawImage(pane, 0, 0)
    x.strokeStyle = gold
    for (const [grow, width] of [[0.004, 0.007], [0.022, 0.0018]]) {
        x.lineWidth = S * width
        x.beginPath()
        x.arc(cx, cy, r + S * grow, 0, Math.PI * 2)
        x.stroke()
    }
}

const PAINT = {
    depth({ x, S, t, photo, focal }) {
        backdrop(x, S, t)
        const b = LOOKS.depth.box
        x.save()
        x.shadowColor = t.light ? 'rgba(80, 35, 25, 0.3)' : 'rgba(0, 0, 0, 0.5)'
        x.shadowBlur = S * 0.05
        x.shadowOffsetY = S * 0.018
        x.fillStyle = '#fffaf1'
        x.fillRect(b.x * S, b.y * S, b.w * S, b.h * S)
        x.restore()

        // the print itself, with its white border: this one stands in front of the name
        const front = sheet(b.w * S, b.h * S)
        const p = front.getContext('2d')
        const edge = S * 0.016
        p.fillStyle = '#fffaf1'
        p.fillRect(0, 0, front.width, front.height)
        fill(p, photo, edge, edge, front.width - edge * 2, front.height - edge * 2, focal)
        // the same print in the background too, for anything that shows the background alone
        x.drawImage(front, b.x * S, b.y * S)
        return front
    },

    arch({ x, S, t, photo, focal }) {
        backdrop(x, S, t)
        const bx = S * 0.135, bw = S * 0.73, by = S * 0.065, bh = S * 0.75, r = bw / 2
        const arch = (grow = 0) => {
            const p = new Path2D()
            p.moveTo(bx - grow, by + bh)
            p.lineTo(bx - grow, by + r)
            p.arc(bx + r, by + r, r + grow, Math.PI, 0)
            p.lineTo(bx + bw + grow, by + bh)
            return p
        }
        const pane = sheet(S)
        const p = pane.getContext('2d')
        p.save()
        p.clip(arch())
        fill(p, photo, bx, by, bw, bh, focal)
        p.restore()
        // the foot of the window melts away, so the name sits on colour and not on a face
        p.globalCompositeOperation = 'destination-out'
        const g = p.createLinearGradient(0, by + bh * 0.72, 0, by + bh)
        g.addColorStop(0, 'rgba(0,0,0,0)')
        g.addColorStop(1, 'rgba(0,0,0,1)')
        p.fillStyle = g
        p.fillRect(0, by + bh * 0.72, S, bh * 0.3)
        x.save()
        x.shadowColor = t.light ? 'rgba(80, 35, 25, 0.22)' : 'rgba(0, 0, 0, 0.35)'
        x.shadowBlur = S * 0.04
        x.shadowOffsetY = S * 0.012
        x.drawImage(pane, 0, 0)
        x.restore()
        const line = x.createLinearGradient(0, by, 0, by + bh)
        line.addColorStop(0, rgba(t.ink, 0.75))
        line.addColorStop(0.8, rgba(t.ink, 0))
        x.strokeStyle = line
        x.lineWidth = S * 0.002
        x.stroke(arch(S * 0.018))
    },

    bleed({ x, S, t, photo, focal }) {
        fill(x, photo, 0, 0, S, S, focal)
        melt(x, S, S * 0.54, S * 0.88, t.light ? t.base : t.deep, 0.97)
    },

    gold({ x, S, t, tone, photo, focal }) {
        backdrop(x, S, t)
        const gold = goldOn(tone)
        x.strokeStyle = gold
        for (const [inset, width] of [[0.045, 0.004], [0.062, 0.0013]]) {
            x.lineWidth = S * width
            // wide of the edge by enough to survive the trim of a printed panel
            x.strokeRect(S * (inset + 0.035), S * inset, S * (1 - 2 * (inset + 0.035)), S * (1 - 2 * inset))
        }
        if (!photo) {
            x.fillStyle = gold
            for (const y of [0.315, 0.665]) x.fillRect(S * 0.42, S * y, S * 0.16, S * 0.0022)
            return
        }
        medallion(x, S, gold, photo, focal, S * 0.375, S * 0.25)
    },

    letters({ x, S, t }) {
        backdrop(x, S, t)
    },
}

/** A house painting with the photo on it. Without a photo the painting itself is the cover. */
async function onPainting(x, S, look, photo, focal) {
    const painting = new Image()
    painting.src = plainArt(look)
    await painting.decode()
    x.drawImage(painting, 0, 0, S, S)
    const { disc } = LOOKS[look]
    if (photo) medallion(x, S, '#a97c22', photo, focal, S * disc.y, S * disc.r)
}

/** The pictures of one look: { art, front } as canvases (front is null for most). */
export async function bakeLook({ look, tone, photo = null, focal = { x: 50, y: 14 }, size = 2000 }) {
    const art = sheet(size)
    const x = art.getContext('2d')
    if (LOOKS[look].painting) {
        await onPainting(x, size, look, photo, focal)
        return { art, front: null }
    }
    const front = PAINT[look]({ x, S: size, t: TONES[tone], tone, photo, focal }) || null
    return { art, front }
}

export const jpeg = (canvas, quality = 0.86) => canvas.toDataURL('image/jpeg', quality)

/** The uploaded file as a picture no longer than `edge` on its long side: enough for print, light to send. */
export async function readPhoto(file, edge = 2000) {
    const url = URL.createObjectURL(file)
    try {
        const img = new Image()
        img.src = url
        await img.decode()
        const k = Math.min(1, edge / Math.max(img.naturalWidth, img.naturalHeight))
        const c = sheet(img.naturalWidth * k, img.naturalHeight * k)
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
        return c
    } finally {
        URL.revokeObjectURL(url)
    }
}
