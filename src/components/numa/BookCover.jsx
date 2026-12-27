'use client'

// The cover a real book wears now: the Numa drawing while it is one of the three, and the app's own cover
// once the owner chose another (with a photo, say).

import Cover from './Cover'
import BookCoverTemplate from '@/components/BookCoverTemplate/BookCoverTemplate'
import defaultStyle from '@/app/wedding/[weddingId]/viewer/defaultStyle'
import { wornCover } from '@/lib/numa'

export default function BookCover({ book, small = false }) {
    const id = wornCover(book.cover)
    const year = String(book.sign?.weddingDate || book.wedding?.weddingDate || '').slice(0, 4) || '2027'
    if (id) return <Cover cover={id} name={book.title} eventType={book.wedding.eventType} year={year} className={small ? 'sm' : ''} />
    const side = small ? 92 : 220
    return (
        <div className={`cover own ${small ? 'sm' : ''}`} style={{ width: side, height: side }}>
            <BookCoverTemplate wedding={book.wedding} styleSettings={{ ...defaultStyle, ...book.cover }} scaledWidth={side} scaledHeight={side} />
        </div>
    )
}
