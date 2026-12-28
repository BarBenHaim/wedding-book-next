'use client'

// One blessing as a page of the book: the printed page itself, drawn by the book's template in the book's
// design. A book opened here starts in the house design of its event (lib/autoDesign).

import { useMemo } from 'react'
import Fit from './Fit'
import BookPageTemplate from '@/components/BookPageTemplate/BookPageTemplate'
import defaultStyle from '@/app/wedding/[weddingId]/viewer/defaultStyle'
import { autoBookDesign } from '@/lib/autoDesign'

export default function BlessingPage({ entry, design, eventType = 'bar_mitzvah' }) {
    const settings = useMemo(() => ({ ...defaultStyle, ...(design || autoBookDesign(eventType)) }), [design, eventType])
    return (
        <Fit className='page'>
            {(w, h) => <BookPageTemplate entry={entry} styleSettings={settings} scaledWidth={w} scaledHeight={h} />}
        </Fit>
    )
}
