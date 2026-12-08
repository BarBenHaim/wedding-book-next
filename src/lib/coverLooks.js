// The cover looks. Each is a picture (colour or painting, the owner's photo, its frame) made once by
// lib/coverBake.js and saved as the cover's background; the name stays live text on top of it, so it
// sizes itself on every shape of page, prints sharp and can be corrected later. A look with a
// `front` also has a second picture that stands in front of the letters. No look carries any words
// of its own: the name is the only writing on the cover.

export const TONES = Object.freeze({
    night: { label: 'כחול לילה', base: '#1b2f6b', glow: '#3d63b8', deep: '#0a1236', ink: '#f1f3fc' },
    wine: { label: 'יין', base: '#6b2138', glow: '#a04560', deep: '#2a0813', ink: '#fcedef' },
    emerald: { label: 'אזמרגד', base: '#1e5a45', glow: '#348862', deep: '#0a2a1f', ink: '#eaf7f0' },
    clay: { label: 'חמרה', base: '#8a3f28', glow: '#bd6943', deep: '#39150b', ink: '#fcefe6' },
    blush: { label: 'ורוד עדין', base: '#f0d5d9', glow: '#fcf0f2', deep: '#e2b9c1', ink: '#561e2c', light: true },
    cream: { label: 'שמנת', base: '#efe4cd', glow: '#fcf8ee', deep: '#ddcba6', ink: '#473212', light: true },
})

export const DEFAULT_TONE = Object.freeze({ wedding: 'emerald', bar_mitzvah: 'night', bat_mitzvah: 'blush', birthday: 'clay' })

export const goldOn = tone => (TONES[tone]?.light ? '#8c6516' : '#f0d28a')

// the house paintings of /public/covers/painted: the name stands where a title would.
// `disc` = the round window of the photo (middle from the top and radius, shares of the cover).
const painting = (label, more) => ({
    label, painting: true, photo: 'may', name: 'classic', color: '#865a10',
    y: 61, yAlone: 43, max: 15, maxAlone: 29, room: 68, disc: { y: 0.31, r: 0.2 }, ...more,
})

// photo: 'need' = only with a photo, 'may' = with or without, 'no' = never.
// y = middle of the name (percent from the top), max = its tallest size and room = its widest
// (percent of the cover's width). `box` = where the front picture stands, as shares of the cover.
export const LOOKS = Object.freeze({
    depth: { label: 'השם מאחורי התמונה', photo: 'need', name: 'bold', y: 22, max: 31, room: 90, box: { x: 0.14, y: 0.3, w: 0.72, h: 0.6 } },
    arch: { label: 'קשת', photo: 'need', name: 'bold', y: 86, max: 21, room: 84 },
    bleed: { label: 'תמונה מלאה', photo: 'need', name: 'bold', y: 85, max: 24, room: 86 },
    gold: { label: 'זהב', photo: 'may', name: 'gold', y: 77, yAlone: 49.5, max: 18, maxAlone: 27, room: 74 },
    letters: { label: 'אותיות', photo: 'no', name: 'bold', y: 50, max: 34, room: 86 },
    jerusalem: painting('ירושלים'),
    kotel: painting('הכותל'),
    bloom: painting('פריחה', { room: 72 }),
    // the canopy starts just under the middle, so photo and name stand higher
    sea: painting('שקיעה', { room: 72, y: 48.5, max: 13, disc: { y: 0.24, r: 0.17 } }),
    balloons: painting('בלונים', { room: 60 }),
    olive: painting('עלי זית', { room: 72 }),
})

/** The coloured looks to offer, in order. /start offers the classic cover (lib/namedCover) beside them. */
export const looksFor = hasPhoto =>
    Object.keys(LOOKS).filter(k => !LOOKS[k].painting && (hasPhoto ? LOOKS[k].photo !== 'no' : LOOKS[k].photo !== 'need'))

const PAINTINGS = {
    wedding: ['sea', 'olive', 'bloom'],
    bar_mitzvah: ['jerusalem', 'kotel', 'olive'],
    twins_bar_mitzvah: ['jerusalem', 'kotel', 'olive'],
    bat_mitzvah: ['bloom', 'olive'],
    birthday: ['balloons', 'olive', 'bloom'],
}
export const paintingsFor = eventType => (Object.hasOwn(PAINTINGS, eventType) ? PAINTINGS[eventType] : ['olive', 'jerusalem'])

/** Everything the design screen offers for an event, in order. */
export const choicesFor = (eventType, hasPhoto) => (hasPhoto
    ? ['depth', 'arch', 'bleed', ...paintingsFor(eventType), 'gold']
    : [...paintingsFor(eventType), 'gold', 'letters'])

/** The ready-made picture of a look that has no photo. */
export const plainArt = (look, tone) => (LOOKS[look]?.painting ? `/covers/painted/${look}.jpg` : `/covers/looks/${look}-${tone}.jpg`)

/**
 * The cover fields of a book wearing a look. `art` and `front` are the addresses of its pictures;
 * `withPhoto` says the owner's photo is in them.
 */
export function lookCover({ look, tone, name, art, front, withPhoto }) {
    const l = LOOKS[look]
    if (!l || !TONES[tone] || !art) return null
    const alone = !withPhoto && l.photo === 'may'
    return {
        coverLook: look,
        coverTone: tone,
        coverTitle: name || '',
        coverSubtitle: '',
        coverNameStyle: l.name,
        coverTextPosition: 'name',
        coverTextY: alone ? l.yAlone : l.y,
        coverTextColor: l.color || (l.name === 'gold' ? goldOn(tone) : TONES[tone].ink),
        coverNameMax: alone ? l.maxAlone : l.max,
        coverNameRoom: l.room,
        coverFontSizePercent: 3,
        coverTexture: art,
        // `over` ties the front picture to its background: another background picked later drops it
        coverFront: l.box && front ? { src: front, over: art, ...l.box } : null,
        coverImage: '',
        coverFrame: 'none',
        coverOverlay: 'none',
    }
}

// Every field a cover can carry. Saves merge into the book's record, where a field that is left out
// stays as it was, so choosing another cover spells all of them out.
const BARE = Object.freeze({
    coverLook: null, coverTone: null, coverNameStyle: null, coverNameMax: null, coverNameRoom: null,
    coverTitle: '', coverSubtitle: '', coverTextPosition: null, coverTextY: null, coverTextColor: null,
    coverTextBg: null, coverTextAlign: null, coverFontSizePercent: 3, coverTexture: null, coverFront: null,
    coverImage: '', coverImageX: 50, coverImageY: 50, coverImageScale: 100, coverImageFit: null,
    coverFrame: 'none', coverOverlay: 'none', coverAuto: null,
})

/** The design with this cover on it and nothing left of the one before. */
export const wearCover = (design, fields) => ({ ...design, ...BARE, ...fields })

/** The design that puts an earlier cover back. */
export function coverBack(before) {
    const out = { ...before }
    for (const key of Object.keys(BARE)) {
        // no frame at all and a frame field left out look the same; null would borrow the pages' frame
        if (out[key] === undefined) out[key] = key === 'coverFrame' ? 'none' : null
    }
    return out
}

/** The front picture of a cover, or null once the background under it was changed. */
export const frontOf = s => (s?.coverFront?.src && s.coverFront.over === s.coverTexture ? s.coverFront : null)
