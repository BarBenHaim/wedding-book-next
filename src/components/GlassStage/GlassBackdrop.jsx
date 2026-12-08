'use client'

// The picture behind the glass, in layers: an evening sky, the name in giant letters, and a
// Jerusalem stone wall in front of them (the same picture /start stands on). The screen on top
// says where the wall's upper edge is and how big the thing standing on it is.

import { useEffect, useRef, useState } from 'react'
import { backdropPlacement, wordPlacement } from '@/lib/glassGeometry'
import css from './glass-backdrop.module.css'

const WORD = 200 // the font size the giant word is measured at, then scaled

export default function GlassBackdrop({ width, height, ledge, stands, head = 56, word = '', className = '' }) {
    const ref = useRef(null)
    const [natural, setNatural] = useState(0)
    const [moves, setMoves] = useState(false)

    useEffect(() => {
        let alive = true
        const measure = () => alive && ref.current && setNatural(ref.current.offsetWidth)
        measure()
        document.fonts?.ready.then(measure)
        return () => { alive = false }
    }, [word])

    const ready = width > 0 && height > 0 && ledge > 0
    // the first placement is not animated, or the picture would slide in from the corner
    useEffect(() => {
        if (!ready) return undefined
        const frame = requestAnimationFrame(() => requestAnimationFrame(() => setMoves(true)))
        return () => cancelAnimationFrame(frame)
    }, [ready])

    const photo = ready ? backdropPlacement({ width, height, ledge }) : null
    const place = photo
        ? { width: photo.width, height: photo.height, transform: `translate3d(${photo.x}px, ${photo.y}px, 0)` }
        : { opacity: 0 }
    const letters = ready && natural ? wordPlacement({ width, ledge, stands, head, natural, size: WORD }) : null

    return (
        <div className={`${css.scene} ${moves ? css.moves : ''} ${className}`} aria-hidden='true'>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {photo && <img className={css.photo} src={photo.src} alt='' style={place} />}
            {word && (
                <div
                    ref={ref}
                    className={css.word}
                    dir={/[֐-׿]/.test(word) ? 'rtl' : 'ltr'}
                    style={letters ? { transform: `translate3d(${width / 2 - natural / 2}px, ${letters.top}px, 0) scale(${letters.scale})` } : { opacity: 0 }}
                >
                    {word}
                </div>
            )}
            <div className={css.wall} style={{ clipPath: `inset(${ready ? ledge : height || 0}px 0 0 0)` }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {photo && <img className={css.photo} src={photo.src} alt='' style={place} />}
            </div>
        </div>
    )
}
