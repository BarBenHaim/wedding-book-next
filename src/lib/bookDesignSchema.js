// src/lib/bookDesignSchema.js
//
// THE single source of truth for what a book design object contains.
//
// The bug this kills: presets used to be applied by MERGING their
// values over whatever styleSettings the wedding had accumulated —
// previous presets, manual tweaks (font size, bold, alignment), or
// legacy fields. Any key the new preset didn't define survived from
// the past, so the SAME preset rendered differently per wedding /
// per user ("the text stayed right-aligned from the previous preset",
// "the photo sits lower here", "margins don't match").
//
// The rule now: applying a preset is a FULL RESET. The design that
// gets rendered and persisted is always
//
//     { ...CANONICAL_STYLE_DEFAULTS, ...presetValues }
//
// so every key the page templates read is explicitly present, and
// nothing from a previous design can haunt the new one.
//
// CANONICAL_STYLE_DEFAULTS mirrors BookPageTemplate's own `??`
// fallbacks 1:1 (null means "let the template chain to its runtime
// fallback", e.g. nameColor → fontColor). A design equal to the
// defaults renders pixel-identical to a virgin book — so this is a
// correctness change, not a visual redesign.
//
// Pure JS, no imports — usable from client components, server routes
// (Admin SDK paths) and unit tests alike.

// ── Preset architecture — the four layers every preset is built from ─
//
//   1. COMPOSITION  — how entries become pages: `template` (page
//      renderer), `blessingTemplate` (separate renderer for text-only
//      pages), `autoSplit`/`splitThreshold` (long blessing → 2 pages),
//      `entriesPerPage` (1 = classic, 2 = duo: two blessings share one
//      elegantly divided page; duo ignores autoSplit).
//   2. SURFACE      — the page itself: `backgroundColor`,
//      `backgroundUrl` (unified gallery), `texture`, `frame` (page
//      overlay).
//   3. TYPOGRAPHY   — fonts, sizes (as % of page edge), weights,
//      colors, alignment for the body and the guest name.
//   4. PHOTO        — the photo slot: `imageStyle` (width % + radius),
//      margins, `photoFrame` (built-in code-drawn frame), and
//      `photoFrameUrl`/`photoFrameInset` (uploaded overlay artwork).
//
// A preset = canonical defaults + any overrides. Rendering and
// persisting always go through applyPresetClean(), so every layer is
// fully specified and deterministic.
export const CANONICAL_STYLE_DEFAULTS = {
    // ── Layout / behavior (composition) ──────────────────────────────
    template: 'classic',
    blessingTemplate: null, // null/'inherit' → main template everywhere
    autoSplit: false,
    splitThreshold: 240,
    entriesPerPage: 1, // 1 = page per blessing; 2 = duo page

    // ── Page surface ─────────────────────────────────────────────────
    backgroundColor: '#ffffff',
    backgroundUrl: null, // unified background (spring 2026); wins over texture
    backgroundPosition: 'center', // where a cover background anchors: top | center | bottom (pageStyle.surfacePosition)
    texture: null,
    frame: null,

    // ── Typography ───────────────────────────────────────────────────
    fontClass: null, // next/font className; null → template's font stack
    fontClassLatin: null, // separate face for English blessings
    nameFontClass: null, // null → fontClass
    fontColor: '#000000',
    nameColor: null, // null → fontColor
    fontSizePercent: 3, // % of page height
    nameFontSizePercent: null, // null → fontSizePercent * 0.7
    fontWeight: null, // null → the font file's natural weight
    nameFontWeight: null, // null → fontWeight

    // ── Alignment ────────────────────────────────────────────────────
    textAlign: 'center', // 'auto' | 'right' | 'center' | 'left'
    nameAlign: 'center',
    imageAlign: 'center', // 'left' | 'center' | 'right'

    // ── Name block ───────────────────────────────────────────────────
    // nameMarginTop 1 (was 2): the name hugs the top of the page —
    // user feedback was that pages "start too low". pagePadding still
    // provides the base 4% breathing room; authors who want more air
    // have the studio slider.
    nameMarginTop: 1, // % of page height
    nameMarginBottom: 1,
    nameMaxWidth: 60, // % of page width

    // ── Photo block (4:3-locked slot) ────────────────────────────────
    imageStyle: { width: 80, borderRadius: '12px' },
    // 'cover' (default) crops into the uniform 4:3 slot; 'contain' NEVER
    // crops — the photo-album mode (books of photos, no blessings).
    photoFit: 'cover',
    // 'uniform' (default) = one page per photo, as-is. 'smart' = the album
    // composition engine: pages arranged by each photo's measured aspect
    // (landscape full-width, portrait pairs side-by-side, nothing cropped).
    photoLayout: 'uniform',
    imageMarginTop: 2,
    imageMarginBottom: 2,
    // ── Album-mode photo overrides ───────────────────────────────────
    // A SECOND set of photo-block values, used ONLY while the page
    // renders uncropped (photoFit === 'contain'). null = album mode
    // inherits the values above, which is exactly how every existing
    // preset behaves — so this key is invisible until someone opens
    // the studio and tunes the album mode on purpose.
    //
    // Why it exists: a 4:3 crop and a whole photo need different air.
    // The crop is always the same shape, so one pair of margins centres
    // every page. An uncropped portrait is ~1.8× taller than the same
    // photo cropped, so margins tuned for the crop push it off-centre
    // and a width tuned for the crop makes it tower over the blessing.
    // Tuning one mode used to break the other; now each holds its own.
    //
    // Shape (all keys optional — a missing key falls back to the
    // cover-mode value): { imageMarginTop, imageMarginBottom,
    // imageStyle: { width, height } }.
    albumPhoto: null,
    photoFrame: null, // built-in frame id from PHOTO_FRAMES (null = none)
    photoFrameUrl: null, // uploaded overlay PNG/SVG (wins over photoFrame)
    // Shaped full-bleed page ('window' template). The overlay MUST have
    // a transparent opening — unlike the nine-sliced frames, this one is
    // drawn OVER the photo and the picture shows through the hole.
    windowOverlayUrl: null,
    windowShowName: false,
    // Where the photo is drawn under the overlay's opening, { x0, y0, x1, y1 } in % of the page.
    // null = the photo fills the whole page (every window design made before page themes).
    windowRect: null,
    // A page theme's cover (src/lib/pageThemes.js): the id of the theme whose painted cover is drawn, null = none.
    coverTheme: null,
    windowNameBottom: 6, // % of page height
    windowNameColor: null,
    photoFrameSlice: null, // % of the uploaded artwork that is border
    photoFrameInset: 6, // % of slot width the photo insets under an overlay
    // Stickers are placed on ONE page from the page editor (src/lib/stickers.js),
    // so no book design ever sets them. The key exists so the per-page whitelist
    // and the schema keep agreeing.
    stickers: null,

    // ── Text block ───────────────────────────────────────────────────
    textMaxWidth: 85, // % of page width
    textMarginTop: 0,
    textLineHeight: 1.5,

    // ── Page box ─────────────────────────────────────────────────────
    // The words page's own margins { top, right, bottom, left } in % of the page edge, for a background
    // that leaves a calm area which is not centred (page themes). null = pagePadding on every side.
    textBox: null,
    // the writer's name under the blessing (with an optional short rule above it), and no one-word last line
    nameBelow: false,
    nameRuleColor: null,
    keepLastWords: false,
    pagePadding: 4, // % of page height
    borderRadius: 0, // % of page width

    // ── Long-blessing font fitting (null = template's smart default) ─
    fontFitTarget: null,
    fontMinFactor: null,
}

function isPlainObject(v) {
    return v != null && typeof v === 'object' && !Array.isArray(v)
}

// ── Album-mode photo overrides ──────────────────────────────────────
// The photo-block keys that can hold a separate album-mode value. Kept
// deliberately SHORT: only the properties whose right value genuinely
// depends on whether the photo is cropped. Corner radius, frame,
// alignment and the rest stay shared — a preset should still read as
// one design in both modes.
export const ALBUM_PHOTO_MARGIN_KEYS = ['imageMarginTop', 'imageMarginBottom']
export const ALBUM_PHOTO_IMAGE_STYLE_KEYS = ['width', 'height']

// Normalise whatever is stored in `albumPhoto` down to the supported
// shape, dropping unknown keys and non-numeric values. Returns null
// when nothing usable survives, so "no override" has exactly ONE
// representation ({} and null can't both mean inherit — the studio's
// dirty-check compares designs by JSON).
export function cleanAlbumPhoto(value) {
    if (!isPlainObject(value)) return null
    const out = {}
    for (const key of ALBUM_PHOTO_MARGIN_KEYS) {
        const n = Number(value[key])
        if (Number.isFinite(n)) out[key] = n
    }
    if (isPlainObject(value.imageStyle)) {
        const style = {}
        for (const key of ALBUM_PHOTO_IMAGE_STYLE_KEYS) {
            const n = Number(value.imageStyle[key])
            if (Number.isFinite(n)) style[key] = n
        }
        if (Object.keys(style).length > 0) out.imageStyle = style
    }
    return Object.keys(out).length > 0 ? out : null
}

// THE render chokepoint for album-mode overrides.
//
// Call this on the styleSettings a page is about to render with. When
// the page is cropping (photoFit 'cover') or the design carries no
// album override, the SAME object comes back — identity preserved, so
// nothing re-renders and existing books are byte-identical.
//
// Note the ordering contract: this must run AFTER withNoCropOverride
// (the per-wedding "don't crop photos" switch), because it branches on
// the FINAL photoFit. A wedding flipped to album mode by the operator
// therefore picks up the preset's album margins too — which is the
// point: the operator flips one switch and the pages are composed for
// whole photos, not just uncropped in a layout built for crops.
export function resolvePhotoStyle(styleSettings) {
    if (!isPlainObject(styleSettings)) return styleSettings
    if ((styleSettings.photoFit ?? 'cover') !== 'contain') return styleSettings
    const album = cleanAlbumPhoto(styleSettings.albumPhoto)
    if (!album) return styleSettings
    const out = { ...styleSettings, ...album }
    if (album.imageStyle) {
        // Merge one level deep — the album override only ever carries
        // width/height, so borderRadius & friends survive from the base.
        out.imageStyle = {
            ...(isPlainObject(styleSettings.imageStyle) ? styleSettings.imageStyle : {}),
            ...album.imageStyle,
        }
    }
    return out
}

// Apply a preset (or fill a stored design) over the canonical schema.
// Always returns a NEW, JSON-safe object (no undefined values — the
// Firestore client SDK rejects them) where every canonical key exists.
// `imageStyle` merges one level deep so a preset that only sets width
// still gets the canonical borderRadius, and vice-versa.
export function applyPresetClean(values) {
    const v = isPlainObject(values) ? values : {}
    // Drop explicit `undefined` values BEFORE merging — a spread would
    // copy them over the canonical default, and the JSON round-trip
    // below would then erase the key entirely, breaking the "every
    // canonical key always exists" guarantee.
    const defined = {}
    for (const [key, val] of Object.entries(v)) {
        if (val !== undefined) defined[key] = val
    }
    const out = { ...CANONICAL_STYLE_DEFAULTS, ...defined }
    out.imageStyle = {
        ...CANONICAL_STYLE_DEFAULTS.imageStyle,
        ...(isPlainObject(defined.imageStyle) ? defined.imageStyle : {}),
    }
    // albumPhoto is NOT filled from the canonical defaults — null means
    // "inherit the cover-mode values", and that has to survive as null
    // or every preset would freeze today's numbers into an override.
    // Sanitised so a malformed payload can never reach the renderer.
    out.albumPhoto = cleanAlbumPhoto(defined.albumPhoto)
    // JSON round-trip: strips any remaining `undefined` (Firestore-safe)
    // and detaches every nested reference from the caller's object.
    return JSON.parse(JSON.stringify(out))
}
