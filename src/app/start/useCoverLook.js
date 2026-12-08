'use client'

// The pictures of the chosen look, painted from the owner's own photo: the one on the book (redrawn
// as the photo is dragged), a thumbnail for every look, and the print-size one when the book opens.

import { useCallback, useEffect, useRef, useState } from 'react'
import { bakeLook, jpeg } from '@/lib/coverBake'
import { looksFor } from '@/lib/coverLooks'
import { allLoaded } from '@/lib/preloadImage'

const CENTRE = { x: 50, y: 14 } // faces are usually in the upper part of a photo
const clamp = v => Math.min(100, Math.max(0, v))

async function pictures(job, quality) {
    const { art, front } = await bakeLook(job)
    return { art: jpeg(art, quality), front: front ? jpeg(front, quality) : undefined }
}

export default function useCoverLook({ photo, style, tone, looks }) {
    const [focal, setFocal] = useState(CENTRE)
    const [painted, setPainted] = useState(null) // { look, tone, art, front } of what is ready to show
    const [thumbs, setThumbs] = useState({})

    // one painting at a time: while the photo is dragged only the newest place is painted next
    const wanted = useRef(null)
    const running = useRef(false)
    useEffect(() => {
        if (!photo || !style) {
            wanted.current = null
            if (!photo) setPainted(null)
            return
        }
        wanted.current = { look: style, tone, photo, focal, size: 800 }
        if (running.current) return
        running.current = true
        ;(async () => {
            let done = null
            try {
                while (wanted.current && wanted.current !== done) {
                    done = wanted.current
                    const out = await pictures(done, 0.82)
                    await allLoaded([out.art, out.front].filter(Boolean)) // decoded first, or the cover blinks
                    if (wanted.current) setPainted({ look: done.look, tone: done.tone, ...out })
                }
            } finally {
                running.current = false
            }
        })()
    }, [photo, style, tone, focal])

    useEffect(() => {
        if (!photo) return setThumbs({})
        let live = true
        Promise.all((looks ? looks.split(' ') : looksFor(true)).map(async look => [look, (await pictures({ look, tone, photo, size: 140 }, 0.8)).art]))
            .then(all => { if (live) setThumbs(Object.fromEntries(all)) })
            .catch(() => {})
        return () => { live = false }
    }, [photo, tone, looks])

    const recentre = useCallback(() => setFocal(CENTRE), [])
    // dx, dy: how far the finger moved, as shares of the book's side. The photo follows it, a little
    // closer from the first move on, so that it can go every way.
    const move = useCallback((dx, dy) => setFocal(f => ({ x: clamp(f.x - dx * 220), y: clamp(f.y - dy * 220), z: 1.18 })), [])
    const paint = () => pictures({ look: style, tone, photo, focal, size: 2000 }, 0.86)

    return { painted: photo && style ? painted : null, thumbs, move, recentre, paint }
}
