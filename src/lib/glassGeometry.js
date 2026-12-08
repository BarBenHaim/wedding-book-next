// Where the layers of the glass look stand (components/GlassStage). Pure, so it is testable.

// `ledge` is where the top of the wall sits in the picture, as a share of the picture's height.
export const BACKDROPS = {
    tall: { src: '/start-assets/glass/tall.webp', w: 941, h: 1672, ledge: 0.622 },
    wide: { src: '/start-assets/glass/wide.webp', w: 1536, h: 1024, ledge: 0.5305 },
}

// The picture is scaled to cover the screen with its wall exactly at `ledge` pixels from the top.
export function backdropPlacement({ width, height, ledge }) {
    const p = width / height < 0.8 ? BACKDROPS.tall : BACKDROPS.wide
    const k = Math.max(width / p.w, ledge / (p.ledge * p.h), (height - ledge) / ((1 - p.ledge) * p.h))
    return { src: p.src, width: p.w * k, height: p.h * k, x: (width - p.w * k) / 2, y: ledge - p.ledge * p.h * k }
}

// The giant name stands behind the page (`stands` pixels high, its foot on the wall) and has to
// stay readable above it, under the header (`head`). With no room it steps aside: null.
export function wordPlacement({ width, ledge, stands, head, natural, size }) {
    const pageTop = ledge - stands
    const scale = Math.min((width * 0.94) / natural, (stands * 0.9) / size, (pageTop - head) / (0.56 * size))
    const font = scale * size
    if (!(font >= 52)) return null
    return { scale, top: pageTop - font * 0.74 }
}

// The guest page: the book's page stands on the wall, just above the glass sheet. `sheet` is the
// sheet's height, `head` the foot of the header. With the keyboard up the screen is short
// (compact) and every pixel goes to the page.
export function pageStands({ width, height, sheet, head }) {
    const compact = height < 600
    const ledge = height - sheet - (compact ? 18 : 30)
    const top = compact ? 8 : head + 6
    const sky = compact ? 0 : height < 740 ? 16 : 44 // room left over the page for the giant name
    const side = Math.max(96, Math.floor(Math.min(width * 0.87, ledge - top - sky, 440)))
    return { compact, ledge: Math.max(ledge, top + side), side }
}

// The giant word of an event: the couple, the twins or the one celebrated, in the language of
// the book. '' when the event names nobody; the owner's own name is never a stand-in.
export function stageWord(w, locale = 'he') {
    if (!w) return ''
    const he = String(locale || 'he').startsWith('he')
    const name = key => (he ? [w[`${key}He`], w[key]] : [w[key], w[`${key}He`]])
        .map(v => (typeof v === 'string' ? v.trim() : '')).find(Boolean) || ''
    const both = (a, b) => [a, b].filter(Boolean).join(he ? ' ו' : ' & ')
    const twins = w.eventType === 'twins_bar_mitzvah' ? both(name('celebrantName'), w.celebrantName2He?.trim() && he ? w.celebrantName2He.trim() : (w.celebrantName2 || '').trim()) : ''
    if (twins) return twins
    const couple = both(name('brideName'), name('groomName'))
    if (w.eventType === 'wedding') return couple
    return name('celebrantName') || couple
}
