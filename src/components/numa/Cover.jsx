'use client'

// A cover of the book, drawn by the same template the book, the viewer and the print use. `design` is a
// saved cover; without one it is the choice made on this screen.

import Fit from './Fit'
import BookCoverTemplate from '@/components/BookCoverTemplate/BookCoverTemplate'
import defaultStyle from '@/app/wedding/[weddingId]/viewer/defaultStyle'
import { numaCover } from '@/lib/numa'

export default function Cover({ cover, name, eventType, design, className = '', id }) {
    const settings = { ...defaultStyle, ...(design || numaCover({}, cover, name)) }
    return (
        <Fit className={`cover ${className}`} id={id} role='img' aria-label={`הכריכה של ${name}`}>
            {(w, h) => <BookCoverTemplate wedding={{ eventType }} styleSettings={settings} scaledWidth={w} scaledHeight={h} />}
        </Fit>
    )
}
