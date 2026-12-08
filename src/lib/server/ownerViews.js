// Explicit response shapes: never return an entire wedding/entry document
// from a server route when the portal needs only a handful of fields.
function pick(data, keys) {
    return Object.fromEntries(keys.filter(key => data?.[key] !== undefined).map(key => [key, data[key]]))
}

const COVER_FIELDS = ['coverImage', 'coverTexture', 'texture']
// what the look studio needs to know about the cover: whether one of ours is on it, and what was on it before
// where the picture sits is part of that: undoing a picked look puts back what is listed here
const LOOK_COVER_FIELDS = [...COVER_FIELDS, 'coverFrame', 'coverTitle', 'coverSubtitle', 'coverAuto', 'coverImageX', 'coverImageY', 'coverImageScale']
// what it takes to draw a cover that carries the name (lib/namedCover)
const NAMED_COVER_FIELDS = ['coverNameStyle', 'coverNameMax', 'coverNameRoom', 'coverTextY', 'coverTextPosition', 'coverTextColor', 'coverFontSizePercent', 'coverImageFit', 'coverOverlay', 'coverLook', 'coverTone', 'coverFront']

export function ownerWeddingView(wedding) {
    return {
        ...pick(wedding, ['customTitle', 'brideNameHe', 'brideName', 'groomNameHe', 'groomName', 'celebrantNameHe', 'celebrantName', 'slug',
            // what the portal needs to show the right look and the right next step:
            // the kind of event, and where the order stands (deposit paid, balance due)
            'eventType', 'locale', 'paymentStage', 'balanceDue', 'plan',
            // the sign and the look studio (names for twins, the date, the chosen sign artwork, how many images were asked for, the cover to go back to)
            'celebrantName2', 'celebrantName2He', 'weddingDate', 'ownerName', 'ownerNameHe', 'posterArt', 'posterLook', 'coverDesignBefore', 'lookRenders']),
        // An owner-only response, never the public guest metadata endpoint.
        digitalTokens: typeof wedding.digitalTokens?.[0] === 'string' ? [wedding.digitalTokens[0]] : [],
        coverDesign: pick(wedding.coverDesign, [...LOOK_COVER_FIELDS, ...NAMED_COVER_FIELDS]),
        book: { designSettings: pick(wedding.book?.designSettings, COVER_FIELDS) },
    }
}

export function ownerEntryView(id, entry) {
    return {
        id,
        ...pick(entry, ['name', 'text', 'type', 'content', 'user', 'imageUrl', 'photoUrl', 'imageUrlOverride', 'imgAspect', 'imgAspectOverride', 'photoPosition', 'photoRotation', 'orderIndex', 'kind', 'forceSplit', 'preserveLineBreaks', 'pageStyle']),
        timestamp: typeof entry.timestamp?.seconds === 'number'
            ? { seconds: entry.timestamp.seconds, nanoseconds: entry.timestamp.nanoseconds || 0 }
            : (typeof entry.timestamp === 'number' ? { seconds: Math.floor(entry.timestamp / 1000), nanoseconds: 0 } : null),
    }
}
