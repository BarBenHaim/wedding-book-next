'use client'

// The cover a real book wears now, whatever the owner chose.

import Cover from './Cover'

export default function BookCover({ book, small = false }) {
    return <Cover design={book.cover} name={book.title} eventType={book.wedding.eventType} className={small ? 'sm' : ''} />
}
