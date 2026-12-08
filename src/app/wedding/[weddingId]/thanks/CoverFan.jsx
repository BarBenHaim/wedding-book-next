'use client'

// Three covers as the app really draws them for a new book (lib/namedCover.js), with made-up
// names. This is what the offer shows instead of a photograph.

import BookCoverTemplate from '@/components/BookCoverTemplate/BookCoverTemplate'
import { namedCover } from '@/lib/namedCover'
import css from './cover-fan.module.css'

const DRAWN = 300 // drawn at this size and scaled
const SAMPLES = [
    { at: 'start', size: 124, eventType: 'bat_mitzvah', style: 'classic', name: 'מאיה' },
    { at: 'end', size: 124, eventType: 'wedding', style: 'classic', name: 'שיר ועומר' },
    { at: 'middle', size: 150, eventType: 'birthday', style: 'island', name: 'נועם' },
]

export default function CoverFan({ className = '' }) {
    return (
        <div className={`${css.fan} ${className}`} aria-hidden='true' dir='rtl'>
            {SAMPLES.map(({ at, size, ...book }) => (
                <div key={at} className={`${css.book} ${css[at]}`} style={{ width: size, height: size }}>
                    <div className={css.face}>
                        <div className={css.drawn} style={{ width: DRAWN, height: DRAWN, transform: `scale(${size / DRAWN})` }}>
                            <BookCoverTemplate styleSettings={namedCover(book)} scaledWidth={DRAWN} scaledHeight={DRAWN} />
                        </div>
                    </div>
                </div>
            ))}
        </div>
    )
}
