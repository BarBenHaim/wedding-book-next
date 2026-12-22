'use client'

// The cover of an event as the book really draws it (the same BookCoverTemplate the owner's own
// screens use), drawn at one size and scaled to the box it sits in. It is only drawn once the card
// comes into view: a grid of a hundred events must not paint a hundred covers at once.

import { useEffect, useRef, useState } from 'react'
import BookCoverTemplate from '@/components/BookCoverTemplate/BookCoverTemplate'
import g from './event-grid.module.css'

const DRAWN = 300

export default function EventCover({ cover, title }) {
    const box = useRef(null)
    const [scale, setScale] = useState(0)
    const [seen, setSeen] = useState(false)

    useEffect(() => {
        const el = box.current
        if (!el) return undefined
        const resize = new ResizeObserver(([entry]) => setScale(entry.contentRect.width / DRAWN))
        resize.observe(el)
        const watch = new IntersectionObserver(([entry]) => {
            if (entry.isIntersecting) { setSeen(true); watch.disconnect() }
        }, { rootMargin: '240px' })
        watch.observe(el)
        return () => { resize.disconnect(); watch.disconnect() }
    }, [])

    const design = { ...(cover?.book?.designSettings || {}), ...(cover?.coverDesign || {}) }
    return (
        <div className={g.coverWrap}>
            <div ref={box} className={g.cover} role='img' aria-label={`כריכת הספר של ${title}`}>
                {seen && scale > 0 && (
                    <div className={g.drawn} style={{ width: DRAWN, height: DRAWN, transform: `scale(${scale})` }}>
                        <BookCoverTemplate wedding={cover || {}} styleSettings={design} scaledWidth={DRAWN} scaledHeight={DRAWN} />
                    </div>
                )}
            </div>
        </div>
    )
}
