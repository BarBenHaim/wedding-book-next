'use client'

// ThemedCover — the front cover of a page theme (src/lib/pageThemes.js).
//
// Three layers, bottom to top: the owner's cover photo, fitted into the theme's photo zone (a little past
// it, so the soft edge of the painting melts it in); the painted cover, whose photo zone is transparent
// with a feathered edge; and the title: the small line, the name and the occasion, in the theme's colours.
// Everything is placed in percent of the cover, so it holds at any size, in the print export too.
// Solid colours only: the print exports go through html2canvas, which cannot draw gradient-filled lettering.

import { frankRuhl, heebo } from '@/app/fonts'
import { windowPhotoBox, coverText, coverNameLines } from '@/lib/pageThemes'
import { nameLines, nameSize } from '@/lib/namedCover'

const PREFIX_PERCENT = 3.1 // % of the cover's width
const LINE_PERCENT = 2.9
const NAME_MAX_PERCENT = 13

export default function ThemedCover({ theme, names, styleSettings, scaledWidth, scaledHeight }) {
    const { cover } = theme
    const zone = windowPhotoBox(cover.photoZone, 2.5)
    const t = coverText({ theme, names, coverTitle: styleSettings.coverTitle, coverSubtitle: styleSettings.coverSubtitle })
    const tz = cover.titleZone
    const zoneW = tz.x1 - tz.x0
    const side = cover.layout === 'side'
    const px = pct => (pct / 100) * scaledWidth
    const accent = theme.colors.accent

    // a narrow side column sets a two-word name on two lines, each as large as the column allows
    const lines = coverNameLines(t.name, cover.layout)
    const longest = lines.reduce((a, b) => (Array.from(b).length > Array.from(a).length ? b : a), '')
    const namePercent = longest ? nameSize(longest, 'classic', NAME_MAX_PERCENT, zoneW * 0.94) : 0
    const oneLine = lines.length > 1 || nameLines(t.name) === 1
    const imgX = styleSettings.coverImageX || 50
    const imgY = styleSettings.coverImageY || 50

    return (
        <div
            data-themed-cover={theme.id}
            style={{ position: 'relative', width: scaledWidth, height: scaledHeight, overflow: 'hidden', backgroundColor: theme.paper }}
        >
            {styleSettings.coverImage && (
                <img
                    src={styleSettings.coverImage}
                    alt='cover'
                    crossOrigin='anonymous'
                    style={{
                        position: 'absolute',
                        left: `${zone.left}%`,
                        top: `${zone.top}%`,
                        width: `${zone.width}%`,
                        height: `${zone.height}%`,
                        objectFit: 'cover',
                        objectPosition: `${imgX}% ${imgY}%`,
                        zIndex: 1,
                        pointerEvents: 'none',
                    }}
                />
            )}

            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
                src={theme.files.coverOverlay}
                alt=''
                draggable={false}
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'fill', zIndex: 2, pointerEvents: 'none' }}
            />

            {(t.name || t.line) && (
                <div
                    style={{
                        position: 'absolute',
                        left: `${tz.x0}%`,
                        top: `${tz.y0}%`,
                        width: `${zoneW}%`,
                        height: `${tz.y1 - tz.y0}%`,
                        zIndex: 3,
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        textAlign: 'center',
                        direction: 'rtl',
                        color: theme.colors.text,
                        gap: px(side ? 1.4 : 0.9),
                    }}
                >
                    <div className={heebo.className} style={{ fontSize: px(side ? PREFIX_PERCENT * 0.85 : PREFIX_PERCENT), lineHeight: 1.2 }}>
                        {t.prefix}
                    </div>
                    {t.name && (
                        <h1
                            className={frankRuhl.className}
                            style={{
                                margin: 0,
                                fontWeight: 700,
                                fontSize: px(namePercent),
                                lineHeight: 1.05,
                                ...(oneLine ? { whiteSpace: 'nowrap' } : { maxWidth: '100%' }),
                            }}
                        >
                            {lines.length > 1 ? lines.map(l => <div key={l} style={{ whiteSpace: 'nowrap' }}>{l}</div>) : t.name}
                        </h1>
                    )}
                    {t.line && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: px(1.6), width: '78%' }}>
                            <span style={{ flex: 1, height: Math.max(1, px(0.12)), backgroundColor: accent }} />
                            <span className={heebo.className} style={{ fontSize: px(LINE_PERCENT), lineHeight: 1.2, whiteSpace: 'nowrap' }}>
                                {t.line}
                            </span>
                            <span style={{ flex: 1, height: Math.max(1, px(0.12)), backgroundColor: accent }} />
                        </div>
                    )}
                </div>
            )}
        </div>
    )
}
