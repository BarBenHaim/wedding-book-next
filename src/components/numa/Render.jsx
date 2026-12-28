'use client'

// /numa/preview/render, on this computer only: the book's real templates drawn large, to be photographed for
// the landing page (scripts/numa-shots.mjs). The child, Noam, and everybody in the pictures are made up.
/* eslint-disable @next/next/no-img-element */

import { useEffect, useState } from 'react'
import BookPageTemplate from '@/components/BookPageTemplate/BookPageTemplate'
import BookCoverTemplate from '@/components/BookCoverTemplate/BookCoverTemplate'
import defaultStyle from '@/app/wedding/[weddingId]/viewer/defaultStyle'
import { autoBookDesign } from '@/lib/autoDesign'
import { bakeLook } from '@/lib/coverBake'
import { lookCover } from '@/lib/coverLooks'
import { COVERS, numaCover } from '@/lib/numa'
import { previewApi } from './previewApi'

const SIDE = 600
const wedding = { eventType: 'bar_mitzvah' }
const design = { ...defaultStyle, ...autoBookDesign('bar_mitzvah') }

export default function Render() {
    const [entries, setEntries] = useState([])
    const [bleed, setBleed] = useState('')
    useEffect(() => {
        previewApi().entries().then(r => setEntries(r.entries))
        const photo = new Image()
        photo.src = '/numa/noam/portrait-tight.jpg'
        photo.decode()
            .then(() => bakeLook({ look: 'bleed', tone: 'night', photo, focal: { x: 50, y: 30 } }))
            .then(({ art }) => setBleed(art.toDataURL('image/jpeg', 0.9)))
    }, [])

    const cover = (id, settings) => (
        <div key={id} id={id} style={{ width: SIDE, height: SIDE }}>
            <BookCoverTemplate wedding={wedding} styleSettings={{ ...defaultStyle, ...settings }} scaledWidth={SIDE} scaledHeight={SIDE} />
        </div>
    )
    const photoCover = name => lookCover({ look: 'bleed', tone: 'night', name, art: bleed, withPhoto: true })

    return (
        <div dir='rtl' style={{ display: 'flex', flexWrap: 'wrap', gap: 20, padding: 20, background: '#888' }}>
            {bleed && <img id='bleed-art' src={bleed} alt='' style={{ width: SIDE, height: SIDE }} />}
            {bleed && cover('cover-photo', photoCover('נועם'))}
            {Object.keys(COVERS).map(id => cover(`cover-${id}`, numaCover({}, id, 'נועם')))}
            {entries.map((entry, i) => (
                <div key={entry.id} id={`page-${i + 1}`} style={{ width: SIDE, height: SIDE }}>
                    <BookPageTemplate entry={entry} styleSettings={design} scaledWidth={SIDE} scaledHeight={SIDE} />
                </div>
            ))}
        </div>
    )
}
