'use client'

import { useMemo } from 'react'
import dynamic from 'next/dynamic'
import OpenBook from './OpenBook'
import Guest from './Guest'
import MyBook from './MyBook'
import BookCover from './BookCover'
import { previewApi } from './previewApi'

// it brings Firebase with it, so it is loaded only when looked at
const PreviewBlessings = dynamic(() => import('./PreviewBlessings'), { ssr: false })
const Render = dynamic(() => import('./Render'), { ssr: false })

export default function Preview({ screen, price }) {
    const api = useMemo(() => previewApi(price), [price])
    if (screen === 'open') return <OpenBook price={price} api={api} bookPath='/numa/preview/book' />
    if (screen === 'guest') return <Guest weddingId='preview' title='נועם' eventType='bar_mitzvah' api={api} />
    if (screen === 'blessings') return <PreviewBlessings />
    if (screen === 'render') return <Render />
    return <MyBook token='preview' api={api} classicPath='/numa/preview/book' coverNode={book => <BookCover book={book} />} />
}
