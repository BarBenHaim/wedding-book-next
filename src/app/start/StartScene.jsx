'use client'

// The picture behind /start, in layers: an evening sky, the name in giant letters, a Jerusalem
// stone wall in front of them, and the book standing on the wall. Everything moves by transform
// only, so going from step to step is one continuous move.
//
// The book shows the cover this event will really get; when it opens, the page design too.

import { useCallback, useEffect, useRef, useState } from 'react'
import BookCoverTemplate from '@/components/BookCoverTemplate/BookCoverTemplate'
import { allLoaded } from '@/lib/preloadImage'
import { coverPictures } from '@/lib/namedCover'
import CoverMorph from './CoverMorph'

const PHOTOS = {
    // ledge = where the top of the wall sits in the picture, as a share of its height
    wide: { src: '/start-assets/glass/wide.webp', w: 1536, h: 1024, ledge: 0.5305 },
    tall: { src: '/start-assets/glass/tall.webp', w: 941, h: 1672, ledge: 0.622 },
}
const SAMPLE_PAGES = [1, 2, 3].map(n => `/start-assets/glass/ariel-${n}.webp`)
const BOOK = 400 // the book is built at this size and scaled down
const WORD = 200 // the same for the giant word's font
export const WIDE_FROM = 900

// Where everything stands, for one screen size and one moment of the flow.
export function sceneGeometry({ vw, vh, mode, typing }) {
    const wide = vw >= WIDE_FROM
    const panel = wide && mode !== 'choose' ? 452 : 0 // the form docks on the right
    const area = vw - panel
    const cx = area / 2
    let ledge, side, maxFont, headRoom, spread = null

    if (wide) {
        headRoom = 88
        ledge = Math.round(vh * (mode === 'choose' ? 0.625 : 0.7))
        side = mode === 'choose'
            ? Math.min(vh * 0.34, ledge - 190)
            : Math.min(vh * (mode === 'open' ? 0.34 : 0.38), area * 0.36, ledge - 230)
        maxFont = vh * 0.42
        if (mode === 'choose') {
            const roomH = vh - ledge - 40
            // the choice card stands on the right; with a headline on the left the pages sit between them
            const centred = vw >= 1200
            const w = Math.min(600, roomH * 2, centred ? vw - 820 : vw - 456)
            if (w >= 220) spread = { w, cx: centred ? vw / 2 : (vw - 408) / 2, top: ledge + 18 }
        }
    } else if (typing) {
        headRoom = 62
        ledge = 208
        side = 82
        maxFont = 96
    } else if (mode === 'fill' && vh < 760) {
        headRoom = 62
        ledge = Math.round(Math.min(236, Math.max(180, vh * 0.31)))
        side = Math.min(vw * 0.3, ledge - 96)
        maxFont = vh * 0.18
    } else {
        headRoom = 74
        ledge = Math.round(
            mode === 'choose' ? Math.max(300, vh * 0.47)
                : mode === 'open' ? Math.max(300, vh * 0.4)
                    : Math.min(330, Math.max(258, vh * 0.36)),
        )
        side = Math.min(vw * (mode === 'choose' ? 0.52 : mode === 'open' ? 0.42 : 0.35), ledge - (mode === 'choose' ? 168 : 152))
        maxFont = vh * 0.2
        if (mode === 'choose') {
            const roomH = vh - ledge - 262 // what is left above the choice card
            if (roomH >= 84) spread = { w: Math.min(vw - 32, roomH * 2, 460), cx: vw / 2, top: ledge + 12 }
        }
    }
    side = Math.round(Math.max(72, side))
    return { wide, vw, vh, ledge, side, cx, area, maxFont: Math.max(60, maxFont), headRoom, spread, mode }
}

function Word({ text, ghost, ready, geo }) {
    const ref = useRef(null)
    const [natural, setNatural] = useState(0)
    const rtl = /[֐-׿]/.test(text)

    useEffect(() => {
        if (ref.current) setNatural(ref.current.offsetWidth)
    }, [text, ready])

    let style = { opacity: 0 }
    if (natural && geo) {
        const scale = Math.max(0.14, Math.min((geo.area * (geo.wide ? 0.8 : 0.94)) / natural, geo.maxFont / WORD))
        const letters = WORD * scale * 0.69
        // The book hides the lower third of big letters. A long name has small ones, which would
        // not survive that, so the smaller they are the higher they stand: clear of the book.
        const lift = Math.min(1.12, Math.max(0.66, 0.66 + (110 - letters) * 0.008))
        const top = Math.max(geo.headRoom, geo.ledge - geo.side - letters * lift) - WORD * scale * 0.22
        style = { transform: `translate3d(${geo.cx - natural / 2}px, ${top}px, 0) scale(${scale})` }
    }

    return (
        <div ref={ref} className={`wtg-word ${ghost ? 'is-ghost' : ''}`} style={style} dir={rtl ? 'rtl' : 'ltr'} aria-hidden='true'>
            {/* the key holds a letter in place while it stays, so only a new one rises */}
            {Array.from(text).map((c, i) => <span key={`${i}-${c}`}>{c === ' ' ? ' ' : c}</span>)}
        </div>
    )
}

function Spread({ geo }) {
    const [page, setPage] = useState(0)
    const [turning, setTurning] = useState(false)
    const flip = useRef(null)
    const next = (page + 1) % SAMPLE_PAGES.length
    const img = n => ({ backgroundImage: `url(${SAMPLE_PAGES[n]})` })

    useEffect(() => {
        if (!turning || !flip.current) return
        const still = matchMedia('(prefers-reduced-motion: reduce)').matches
        // a Hebrew page turns from the left side to the right
        const a = flip.current.animate([{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(180deg)' }], {
            duration: still ? 1 : 900,
            easing: 'cubic-bezier(.45,.05,.2,1)',
            fill: 'forwards',
        })
        a.onfinish = () => { setPage(next); setTurning(false) }
        return () => { a.onfinish = null }
    }, [turning, next])

    const shown = !!geo?.spread
    const s = geo?.spread || { w: 320, cx: (geo?.vw || 0) / 2, top: (geo?.ledge || 0) + 60 }
    return (
        <div
            className={`wtg-spread ${shown ? '' : 'is-away'}`}
            style={{ width: s.w, transform: `translate3d(${s.cx - s.w / 2}px, ${s.top}px, 0)` }}
        >
            <button type='button' className='wtg-paper' onClick={() => setTurning(true)} tabIndex={shown ? 0 : -1} aria-label='ספר לדוגמה: לדף הבא'>
                <span className='wtg-half r' style={img(page)} />
                <span className='wtg-half l' style={img(turning ? next : page)} />
                {turning && (
                    <span className='wtg-flip' ref={flip}>
                        <span className='wtg-half l' style={img(page)} />
                        <span className='wtg-half r back' style={img(next)} />
                    </span>
                )}
            </button>
            <span className='wtg-sample'>ספר לדוגמה · נוגעים ומדפדפים</span>
        </div>
    )
}

export default function StartScene({ mode, typing, word, ghost, design, coverLabel, slow, turnId, onDrag, pageArt, busy, openName, onGeometry }) {
    const [size, setSize] = useState(null)
    const [ready, setReady] = useState(false)
    const root = useRef(null)

    const measure = useCallback(() => {
        const vw = window.innerWidth, vh = window.innerHeight
        setSize(prev => {
            // The keyboard opening only makes the screen shorter: the picture stays where it is.
            const el = document.activeElement
            if (prev && prev.vw === vw && vh < prev.vh && el && el.tagName === 'INPUT') return prev
            return prev && prev.vw === vw && prev.vh === vh ? prev : { vw, vh }
        })
    }, [])

    useEffect(() => {
        measure()
        window.addEventListener('resize', measure)
        document.fonts.ready.then(() => setReady(true))
        return () => window.removeEventListener('resize', measure)
    }, [measure])

    // dragging the photo on the book: the moves are reported as shares of the book's side
    const held = useRef(null)
    const drag = onDrag
        ? {
            onPointerDown: e => {
                held.current = { x: e.clientX, y: e.clientY }
                e.currentTarget.setPointerCapture?.(e.pointerId)
            },
            onPointerMove: e => {
                if (!held.current) return
                const side = e.currentTarget.getBoundingClientRect().width || 1
                onDrag((e.clientX - held.current.x) / side, (e.clientY - held.current.y) / side)
                held.current = { x: e.clientX, y: e.clientY }
            },
            onPointerUp: () => { held.current = null },
            onPointerCancel: () => { held.current = null },
        }
        : {}

    // the layers move by different amounts under the mouse, which is what reads as depth
    useEffect(() => {
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
        let frame = 0
        const move = e => {
            if (e.pointerType !== 'mouse') return
            cancelAnimationFrame(frame)
            frame = requestAnimationFrame(() => {
                const x = e.clientX / window.innerWidth - 0.5
                root.current?.style.setProperty('--px', x.toFixed(3))
            })
        }
        window.addEventListener('pointermove', move)
        return () => { cancelAnimationFrame(frame); window.removeEventListener('pointermove', move) }
    }, [])

    const geo = size ? sceneGeometry({ ...size, mode, typing }) : null
    useEffect(() => { if (geo) onGeometry?.(geo) })

    // The picture comes up whole: the sky and the first cover are fetched before it fades in.
    const [painted, setPainted] = useState(false)
    const backdrop = size ? (size.vw / size.vh < 0.8 ? PHOTOS.tall : PHOTOS.wide).src : null
    const first = useRef(null)
    first.current = coverPictures(design)
    useEffect(() => {
        if (backdrop) allLoaded([backdrop, ...first.current], 2500).then(() => setPainted(true))
    }, [backdrop])

    let sky = null, wall = null, wallClip = null, bookStyle = { opacity: 0 }
    if (geo) {
        const p = geo.vw / geo.vh < 0.8 ? PHOTOS.tall : PHOTOS.wide
        const { vw, vh, ledge, side, cx } = geo
        const k = Math.max(vw / p.w, ledge / (p.ledge * p.h), (vh - ledge) / ((1 - p.ledge) * p.h))
        const place = {
            width: p.w, height: p.h,
            transform: `translate3d(${(vw - p.w * k) / 2}px, ${ledge - p.ledge * p.h * k}px, 0) scale(${k})`,
        }
        sky = <img className='wtg-photo' src={p.src} style={place} alt='' />
        wall = <img className='wtg-photo' src={p.src} style={place} alt='' />
        wallClip = { clipPath: `inset(${ledge}px 0 0 0)` }
        // an open book is two pages wide, so it moves aside to stay in the middle
        const shift = mode === 'open' ? -side / 2 : 0
        bookStyle = { transform: `translate3d(${cx - BOOK / 2 + shift}px, ${ledge + 5 - BOOK}px, 0) scale(${side / BOOK})` }
    }

    return (
        <div ref={root} className={`wtg-scene ${geo && painted ? 'is-ready' : ''}`} style={{ height: size ? size.vh : '100%' }}>
            {sky}
            <Word text={word} ghost={ghost} ready={ready} geo={geo} />
            <div className='wtg-wall' style={wallClip || undefined}>{wall}</div>

            <div className={`wtg-bookwrap is-${mode} ${busy ? 'is-busy' : ''}`} style={bookStyle}>
                <div className='wtg-shadow' />
                <div className='wtg-book'>
                    <div className='wtg-face top' />
                    <div className='wtg-face edge' />
                    <div className='wtg-face spine' />
                    <div className='wtg-face page' style={{ backgroundImage: `url(${pageArt})` }}>
                        <p>הברכה הראשונה<br />מחכה כאן</p>
                    </div>
                    <div className='wtg-cover'>
                        <div className={`wtg-face front ${onDrag ? 'can-drag' : ''}`} {...drag}>
                            {/* the book's own cover renderer, with the same fields the server will
                                write, so a name is shown as it prints */}
                            <CoverMorph id={turnId || `${design.coverTexture}|${design.coverImage ? 'photo' : ''}`} sources={coverPictures(design)} slow={slow}>
                                <div role='img' aria-label={`${coverLabel} ${design.coverTitle}`.trim()}>
                                    <BookCoverTemplate styleSettings={design} scaledWidth={BOOK} scaledHeight={BOOK} />
                                </div>
                            </CoverMorph>
                            <span className='sheen' />
                        </div>
                        <div className='wtg-face inside'>
                            <p><small>ספר הברכות של</small>{openName}</p>
                        </div>
                    </div>
                </div>
            </div>

            <Spread geo={geo} />
        </div>
    )
}
