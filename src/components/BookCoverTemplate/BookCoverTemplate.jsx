'use client'

import { useStorageBlocked, useViaOurDomain } from '@/lib/storageReach'
import { resolveTextureUrl } from '@/lib/resolveAsset'
import { buildTitle, normalizeEventType } from '@/lib/eventTypes'
import { normalizeLocale } from '@/i18n/locales'
import { fallbackCoverTexture } from '@/lib/defaultCovers'
import { ISLAND, islandBaseline, lookNamePlace, nameLines, nameRoom, nameSize } from '@/lib/namedCover'
import { frontOf } from '@/lib/coverLooks'
import { frankRuhl, heeboDisplay, suezOne } from '@/app/fonts'
import { themeById } from '@/lib/pageThemes'
import ThemedCover from './ThemedCover'

// A cover that carries the person's name (lib/namedCover.js). Solid colours only: the print
// exports go through html2canvas, which cannot draw lettering filled with a gradient.
const NAME_LOOKS = {
    classic: { font: frankRuhl, weight: 700, shadow: em => `0 ${em * 0.02}px 0 rgba(255,250,235,0.9)` },
    island: { font: suezOne, weight: 400, shadow: em => `0 ${em * 0.04}px ${em * 0.14}px rgba(10,30,45,0.45)` },
    // the looks of lib/coverLooks
    bold: { font: heeboDisplay, weight: 900, shadow: () => 'none' },
    gold: { font: frankRuhl, weight: 700, shadow: em => `0 ${em * 0.02}px ${em * 0.05}px rgba(30,15,0,0.28)` },
}

// Default cover content when the user hasn't uploaded an image and
// hasn't typed coverTitle/coverSubtitle. Prevents the "blank cream
// page" first impression on a fresh book — pulls the couple's (or
// celebrant's) name from the wedding doc plus a per-event-type
// "ספר הברכות של" / "אלבום המשחק של" prefix from the same source
// of truth as the public guest page.
function buildDefaultCoverContent(wedding) {
    if (!wedding) return null
    const type = normalizeEventType(wedding.eventType) || 'wedding'
    // Use the EVENT's language (was hardcoded 'he', which left English
    // events with a Hebrew cover). The prefix + name idiom both follow it.
    const locale = normalizeLocale(wedding.locale) || 'he'
    const title = buildTitle(wedding, locale)
    if (!title || title.kind === 'empty') return null

    const namesLabel =
        title.kind === 'names'
            ? [title.left, title.right].filter(Boolean).join(locale === 'he' ? ' ו' : ' & ')
            : title.text

    // Localised cover prefix. Hebrew keeps the original wording; the other
    // languages mirror the platform's "greeting"-based copy.
    const PREFIX = {
        he: { poker: 'אלבום המשחק', travel: 'ספר המסע של', _: 'ספר הברכות של' },
        en: { poker: 'Game album', travel: 'Travel book of', _: 'Greetings for' },
        es: { poker: 'Álbum del juego', travel: 'Libro de viaje de', _: 'Saludos para' },
        it: { poker: 'Album del gioco', travel: 'Libro di viaggio di', _: 'Auguri per' },
    }
    const table = PREFIX[locale] || PREFIX.he
    const prefix = table[type] || table._

    return { coverTitle: prefix, coverSubtitle: namesLabel }
}

// ─── Cover text position presets ─────────────────────────────────────────────
// One of 9 anchors on the cover. Falls back to the original centered layout
// when the field is missing on legacy docs (backward-compat).
//
//   ┌─────────┬─────────┬─────────┐
//   │  tl     │   tc    │   tr    │
//   ├─────────┼─────────┼─────────┤
//   │  cl     │ center  │   cr    │
//   ├─────────┼─────────┼─────────┤
//   │  bl     │   bc    │   br    │
//   └─────────┴─────────┴─────────┘
//
// `edge` = distance from the cover edge, expressed as a % of the cover height
// so the spacing scales naturally with the preview/PDF render.
const EDGE = '6%'

function getTextPositionStyle(position) {
    switch (position) {
        case 'tl':
            return { position: 'absolute', top: EDGE, left: EDGE }
        case 'tc':
            return { position: 'absolute', top: EDGE, left: '50%', transform: 'translateX(-50%)' }
        case 'tr':
            return { position: 'absolute', top: EDGE, right: EDGE }
        case 'cl':
            return { position: 'absolute', top: '50%', left: EDGE, transform: 'translateY(-50%)' }
        case 'cr':
            return { position: 'absolute', top: '50%', right: EDGE, transform: 'translateY(-50%)' }
        case 'bl':
            return { position: 'absolute', bottom: EDGE, left: EDGE }
        case 'bc':
            return { position: 'absolute', bottom: EDGE, left: '50%', transform: 'translateX(-50%)' }
        case 'br':
            return { position: 'absolute', bottom: EDGE, right: EDGE }
        case 'center':
        default:
            // Keep the original centered-in-flex behavior so untouched covers
            // render byte-identically to before this feature shipped.
            return { position: 'relative' }
    }
}

// When the user hasn't explicitly set a text-internal alignment, infer a
// sensible one from the chosen position (right-side anchors → right-aligned,
// etc.). Explicit `coverTextAlign` still wins.
function inferAlignItems(position, explicitAlign) {
    if (explicitAlign === 'right') return 'flex-end'
    if (explicitAlign === 'left') return 'flex-start'
    if (explicitAlign === 'center') return 'center'
    switch (position) {
        case 'tl':
        case 'cl':
        case 'bl':
            return 'flex-start'
        case 'tr':
        case 'cr':
        case 'br':
            return 'flex-end'
        default:
            return 'center'
    }
}

export default function BookCoverTemplate({ wedding, styleSettings: savedStyle, scaledWidth, scaledHeight, fillImage = false }) {
    // Blocked storage host → the cover's pictures come through our own
    // domain (src/lib/storageReach.js). Otherwise the same object back.
    const storageBlocked = useStorageBlocked(savedStyle)
    const styleSettings = useViaOurDomain(savedStyle, storageBlocked)
    // fillImage: render the cover photo edge-to-edge (objectFit: cover) instead
    // of the default inset (maxWidth 80% / contain). Used by the PRINT exports
    // so a full-bleed cover artwork fills the whole panel — matching what the
    // owner sees after zooming the image in the cover designer (the inset+scale
    // model leaves a background gap on non-square print panels, which looked
    // like "the zoom wasn't applied").
    // Default content fallback — only kicks in when the user has put
    // NOTHING on the cover yet (no image, no title, no subtitle). Once
    // they add any of the three, the fallback disappears entirely so
    // the user's own content owns the cover.
    // NO default text on the front cover — ever (owner decision, 2026-07).
    // The event-type default cover art carries the cover by itself; text
    // renders ONLY if the owner explicitly typed a title/subtitle in the
    // cover designer. buildDefaultCoverContent stays for reference/reuse.
    // A page theme dresses the whole cover: the painted cover, the photo melting into it and the title.
    // Nothing else on this template reads a hook below this line, so returning here is safe.
    const coverTheme = themeById(styleSettings.coverTheme)
    if (coverTheme?.cover) {
        return (
            <ThemedCover
                theme={coverTheme}
                names={buildDefaultCoverContent(wedding)?.coverSubtitle || ''}
                styleSettings={styleSettings}
                scaledWidth={scaledWidth}
                scaledHeight={scaledHeight}
            />
        )
    }
    const effectiveTitle = styleSettings.coverTitle || ''
    const effectiveSubtitle = styleSettings.coverSubtitle || ''

    const coverFontSize = ((styleSettings.coverFontSizePercent || 3) / 100) * scaledWidth
    const imgX = styleSettings.coverImageX || 50
    const imgY = styleSettings.coverImageY || 50
    const imgScale = (styleSettings.coverImageScale || 100) / 100
    const textPosition = styleSettings.coverTextPosition || 'center'
    const textPositionStyle = getTextPositionStyle(textPosition)
    const alignItems = inferAlignItems(textPosition, styleSettings.coverTextAlign)

    // The name sizes itself by its length, so a name edited in the designer still fits. Its own
    // place ('name') holds until the owner picks one of the nine anchors.
    const nameStyle = effectiveTitle && NAME_LOOKS[styleSettings.coverNameStyle] ? styleSettings.coverNameStyle : null
    const look = nameStyle ? NAME_LOOKS[nameStyle] : null
    let namePercent = nameStyle
        ? nameSize(effectiveTitle, nameStyle, styleSettings.coverNameMax, styleSettings.coverNameRoom) * ((styleSettings.coverFontSizePercent || 3) / 3)
        : 0
    // a look's front picture, placed on the square background the way `cover` sizing shows it
    const front = frontOf(styleSettings)
    const art = Math.max(scaledWidth, scaledHeight)
    const placed = nameStyle && styleSettings.coverLook && textPosition === 'name'
        ? lookNamePlace({
            look: styleSettings.coverLook,
            name: effectiveTitle,
            size: namePercent,
            y: styleSettings.coverTextY || 55,
            frontTop: front ? (((scaledHeight - art) / 2 + front.y * art) / scaledHeight) * 100 : null,
            ratio: scaledWidth / scaledHeight,
        })
        : null
    if (placed) namePercent = placed.size
    const titleSize = nameStyle ? (namePercent / 100) * scaledWidth : coverFontSize
    let namePlace = null
    if (placed?.baseline !== undefined) {
        // the line box ends 0.19 of the size under the baseline (Heebo)
        namePlace = { position: 'absolute', left: 0, right: 0, bottom: `${100 - placed.baseline - 0.1865 * namePercent * (scaledWidth / scaledHeight)}%` }
    } else if (nameStyle && textPosition === 'name') {
        namePlace = nameStyle === 'island'
            // the box ends a descender below the baseline, so the baseline lands where the tree starts
            ? { position: 'absolute', left: 0, right: 0, bottom: `${100 - islandBaseline(effectiveTitle) - 0.22 * namePercent * (scaledWidth / scaledHeight)}%` }
            : { position: 'absolute', left: 0, right: 0, top: `${placed?.y ?? styleSettings.coverTextY ?? 55}%`, transform: 'translateY(-50%)' }
    }
    const islandInFront = nameStyle === 'island' && styleSettings.coverTexture === ISLAND.texture && !styleSettings.coverImage

    // 🧩 רקע / טקסטורה
    // Resolve legacy /_next/static/media/tex*.<hash>.png URLs to the stable
    // /textures/*.png paths so covers saved before the stable-URL refactor
    // still render.
    const resolvedCoverTexture = resolveTextureUrl(styleSettings.coverTexture)
    const resolvedTexture = resolveTextureUrl(styleSettings.texture)
    // A book never comes out with a blank cover: when nothing has dressed it (no photo, no cover
    // background, no texture, no typed text) the finished cover of its event type is painted
    // (src/lib/defaultCovers.js). Anything the owner or a preset set is left exactly as it was.
    const defaultTexture = fallbackCoverTexture(styleSettings, wedding?.eventType)
    const backgroundImage = defaultTexture
        ? `url(${defaultTexture})`
        : resolvedCoverTexture === 'none'
            ? 'none'
            : resolvedCoverTexture === null || resolvedCoverTexture === undefined
            ? resolvedTexture
                ? `url(${resolvedTexture})`
                : 'none'
            : resolvedCoverTexture
            ? `url(${resolvedCoverTexture})`
            : resolvedTexture
            ? `url(${resolvedTexture})`
            : 'none'

    // 🧩 מסגרת
    const frameSrc = defaultTexture
        ? null // the default cover has its own border; a book-wide frame would be drawn over it
        : styleSettings.coverFrame === 'none'
            ? null
            : styleSettings.coverFrame === null
            ? styleSettings.frame
            : styleSettings.coverFrame

    return (
        <div
            className='relative flex flex-col items-center justify-center text-center overflow-hidden'
            style={{
                width: scaledWidth,
                height: scaledHeight,
                backgroundColor: styleSettings.backgroundColor || '#ffffff',
                backgroundImage,
                backgroundSize: 'cover',
                backgroundPosition: 'center',
                backgroundRepeat: 'no-repeat',
            }}
        >
            {/* תמונת כריכה */}
            {styleSettings.coverImage && (
                <img
                    src={styleSettings.coverImage}
                    alt='cover'
                    // CORS-enable so html2canvas can capture the (Firebase-hosted)
                    // cover photo when this template is rendered for a downloadable
                    // page-image / albume export. Without it the canvas taints and
                    // the cover photo drops out of the export (the back cover needed
                    // the exact same fix). Harmless for normal on-screen rendering.
                    crossOrigin='anonymous'
                    className='absolute'
                    style={
                        // a photo placed under a printed name stays there in print too
                        fillImage && !(nameStyle && styleSettings.coverImageFit === 'inset')
                            ? {
                                  // Full-bleed: fill the whole cover, positioned by the
                                  // owner's focal point. objectFit:cover already fills,
                                  // so we don't re-apply the inset-relative scale.
                                  top: 0,
                                  left: 0,
                                  width: '100%',
                                  height: '100%',
                                  objectFit: 'cover',
                                  objectPosition: `${imgX}% ${imgY}%`,
                                  zIndex: 3,
                                  pointerEvents: 'none',
                              }
                            : {
                                  top: `${imgY}%`,
                                  left: `${imgX}%`,
                                  transform: `translate(-50%, -50%) scale(${imgScale})`,
                                  width: 'auto',
                                  height: 'auto',
                                  maxWidth: '80%',
                                  maxHeight: '80%',
                                  objectFit: 'contain',
                                  zIndex: 3,
                                  pointerEvents: 'none',
                              }
                    }
                />
            )}

            {/* מסגרת */}
            {frameSrc && (
                <img
                    src={frameSrc}
                    alt='frame'
                    crossOrigin='anonymous'
                    className='absolute inset-0 w-full h-full object-contain pointer-events-none'
                    style={{ zIndex: 5 }}
                />
            )}

            {/* טקסטים — מציג טקסטים שהמשתמש הזין, או ברירת מחדל
                ("ספר הברכות של {names}") אם לא הזין כלום */}
            {(effectiveTitle || effectiveSubtitle) && (
                <div
                    style={{
                        ...(namePlace || textPositionStyle),
                        zIndex: 10,
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems,
                        background: styleSettings.coverTextBg || 'transparent',
                        padding: styleSettings.coverTextBg ? '0.5em 1em' : 0,
                        borderRadius: styleSettings.coverTextBg ? '8px' : 0,
                        maxWidth: nameStyle ? scaledWidth : ((styleSettings.textMaxWidth || 80) / 100) * scaledWidth,
                    }}
                >
                    {effectiveTitle && (
                        <h1
                            className={look ? look.font.className : styleSettings.fontClass}
                            style={{
                                color: styleSettings.coverTextColor || styleSettings.fontColor || '#000',
                                fontSize: `${titleSize}px`,
                                margin: 0,
                                textShadow: look
                                    ? look.shadow(titleSize)
                                    : styleSettings.coverTextBg || styleSettings.backgroundColor !== '#ffffff'
                                        ? 'none'
                                        : '0 0 8px rgba(0,0,0,0.3)',
                                ...(look && {
                                    fontWeight: look.weight,
                                    lineHeight: 1,
                                    textAlign: 'center',
                                    ...(nameLines(effectiveTitle) === 1
                                        ? { whiteSpace: 'nowrap' }
                                        : { maxWidth: (nameRoom(nameStyle, styleSettings.coverNameRoom) / 100) * scaledWidth }),
                                }),
                            }}
                        >
                            {effectiveTitle}
                        </h1>
                    )}
                    {effectiveSubtitle && (
                        <h2
                            className={styleSettings.fontClass}
                            style={{
                                color: styleSettings.coverTextColor || styleSettings.fontColor || '#000',
                                fontSize: `${coverFontSize * 0.7}px`,
                                margin: 0,
                                marginTop: '0.5em',
                                textShadow:
                                    styleSettings.coverTextBg || styleSettings.backgroundColor !== '#ffffff'
                                        ? 'none'
                                        : '0 0 6px rgba(0,0,0,0.3)',
                            }}
                        >
                            {effectiveSubtitle}
                        </h2>
                    )}
                </div>
            )}

            {/* the island again, over the name. Painted the way the background is, so the two line
                up on a page of any shape; html2canvas ignores object-fit and would stretch an <img>. */}
            {islandInFront && (
                <div
                    data-island-front
                    className='absolute inset-0 pointer-events-none'
                    style={{ zIndex: 11, backgroundImage: `url(${ISLAND.front})`, backgroundSize: 'cover', backgroundPosition: 'center' }}
                />
            )}

            {front && (
                <div
                    data-cover-front
                    className='absolute pointer-events-none'
                    style={{
                        zIndex: 11,
                        left: (scaledWidth - art) / 2 + front.x * art,
                        top: (scaledHeight - art) / 2 + front.y * art,
                        width: front.w * art,
                        height: front.h * art,
                        backgroundImage: `url(${front.src})`,
                        backgroundSize: '100% 100%',
                    }}
                />
            )}

            {/* שכבת overlay אם בעתיד תוסיף אפקט נוסף */}
            {styleSettings.coverOverlay && styleSettings.coverOverlay !== 'none' && (
                <div
                    className='absolute inset-0 pointer-events-none opacity-40'
                    style={{
                        backgroundImage: `url(${styleSettings.coverOverlay})`,
                        backgroundSize: 'cover',
                        backgroundPosition: 'center',
                        zIndex: 4,
                    }}
                />
            )}
        </div>
    )
}
