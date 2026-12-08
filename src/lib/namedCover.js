// The cover that carries the person's name. Pure: the start page, the server and BookCoverTemplate
// read the same numbers, so what is shown while typing is what the book gets.
//
// Every field written to coverDesign starts with "cover", so switching the book's design later keeps
// it (presetFilters.adoptSurfaceKeepCover). The art is in /public/covers/named: today's covers with
// the generic lines under the title removed, and cover 23 (the floating island) without its word.

export const COVER_STYLES = Object.freeze(['classic', 'island'])

// y = the middle of the name, max = its tallest size and room = its widest (percent of the cover's
// width), photo = where a photo sits under it. Measured on each picture.
const CLASSIC = Object.freeze({
    wedding: { y: 52.5, max: 10, room: 58, photo: { y: 80, scale: 42 } },
    bar_mitzvah: { y: 57.5, max: 15, photo: { y: 82, scale: 40 } },
    bat_mitzvah: { y: 57.5, max: 15, photo: { y: 82, scale: 40 } },
    birthday: { y: 63.5, max: 15, photo: { y: 85, scale: 34 } },
})

// `front` is the island alone, laid over the name so the tree stands in front of the letters.
export const ISLAND = Object.freeze({
    texture: '/covers/named/island.webp',
    front: '/covers/named/island-front.webp',
    max: 28,
})

const clean = v => (typeof v === 'string' ? v.trim() : '')
const isHebrew = v => /[֐-׿]/.test(v)

/** The name as it is printed: "נועם", "שקד ודור", "Dana & Tom". */
export function coverName(value) {
    if (value?.eventType !== 'wedding') return clean(value?.celebrantName)
    const a = clean(value.brideName)
    const b = clean(value.groomName)
    if (a && b) return isHebrew(b) ? `${a} ו${b}` : `${a} & ${b}`
    return a || b
}

const letterCount = name => Math.max(1, Array.from(name || '').length)

/** A long name with a space in it goes on two lines rather than shrinking to a thread. */
export const nameLines = name => (letterCount(name) > 22 && /\S\s+\S/.test(name) ? 2 : 1)

/** The widest the name may be, percent of the cover's width. */
export const nameRoom = (style, room) => room || (style === 'island' ? 86 : 70)

/** Size of the name, percent of the cover's width: as big as allowed, smaller as it gets longer. */
export function nameSize(name, style, max, room) {
    const [perLetter, tallest] = style === 'island' ? [0.6, ISLAND.max] : [0.52, 15]
    // two lines never break exactly in the middle, hence the slack
    const letters = nameLines(name) === 2 ? letterCount(name) * 0.6 : letterCount(name)
    return Math.max(4, Math.min(max || tallest, nameRoom(style, room) / (letters * perLetter)))
}

/** Where the island cover's letters stand, percent from the top. Letters with a tail stay clear of the tree. */
export const islandBaseline = name => (/[ךןףץק]/.test(name || '') ? 37 : 39)

/**
 * The cover fields of a new book with its name on it, or null for an event type with no art for it.
 * A photo goes on the classic cover only: the island has no free spot for one.
 */
export function namedCover({ eventType, style, name, photoUrl }) {
    const classic = CLASSIC[eventType]
    if (!classic) return null
    const shared = {
        coverTitle: name || '',
        coverSubtitle: '',
        coverTextPosition: 'name',
        coverFrame: 'none',
        coverOverlay: 'none',
        coverFontSizePercent: 3, // the designer's slider scales the name from here
    }
    if (style === 'island' && !photoUrl) {
        return {
            ...shared,
            coverNameStyle: 'island',
            coverTexture: ISLAND.texture,
            coverImage: '',
            coverTextColor: '#fff6df',
            coverNameMax: ISLAND.max,
        }
    }
    return {
        ...shared,
        coverNameStyle: 'classic',
        coverTexture: `/covers/named/${eventType}.webp`,
        coverTextColor: '#8a5c12',
        coverTextY: classic.y,
        coverNameMax: classic.max,
        ...(classic.room ? { coverNameRoom: classic.room } : {}),
        coverImage: photoUrl || '',
        ...(photoUrl
            ? { coverImageX: 50, coverImageY: classic.photo.y, coverImageScale: classic.photo.scale, coverImageFit: 'inset' }
            : {}),
    }
}

/**
 * What the start page's choice does to a new book's cover, or null to leave the cover as it was: a client
 * that sends its own design, or no coverStyle (the app today). It replaces the studio default cover, whose
 * art has its own lines where the name goes.
 */
export function startCover(cover, { coverStyle, value, photoUrl, ownDesign = false }) {
    if (ownDesign || !COVER_STYLES.includes(coverStyle)) return null
    const named = namedCover({ eventType: value?.eventType, style: coverStyle, name: coverName(value), photoUrl })
    return named && { ...(cover || {}), ...named }
}
