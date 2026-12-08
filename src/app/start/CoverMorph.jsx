'use client'

// One cover turning into the next. The new one waits until its pictures are ready, then flows
// over the old one from the spine side with a band of light on its edge. Typing a name only
// redraws the cover that is up: a new `id` is what starts a turn.

import { useEffect, useRef, useState } from 'react'
import { allLoaded } from '@/lib/preloadImage'

export default function CoverMorph({ id, sources, slow, children }) {
    const drawings = useRef(new Map())
    drawings.current.set(id, children)
    const count = useRef(0)
    const [layers, setLayers] = useState(() => [{ id, n: 0 }])

    const need = useRef(sources)
    need.current = sources

    useEffect(() => {
        let live = true
        allLoaded(need.current).then(() => {
            if (!live) return
            setLayers(prev => {
                if (prev[prev.length - 1].id === id) return prev
                count.current += 1
                // at most three, so a mouse running over the buttons cannot pile them up
                return [...prev.slice(-2), { id, n: count.current, slow }]
            })
        })
        return () => { live = false }
        // `slow` is read at the moment of the turn
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [id])

    // once a turn is over, what lies under it goes
    const settle = n => setLayers(prev => prev.filter(l => l.n >= n))
    const top = layers[layers.length - 1]

    return (
        <>
            {layers.map(l => (
                <div
                    key={l.n}
                    className={`art wtg-layer ${l.n ? 'is-in' : ''} ${l.slow ? 'is-slow' : ''} ${l === top ? '' : 'is-under'}`}
                    onAnimationEnd={e => { if (e.target === e.currentTarget && e.animationName === 'wtg-flow') settle(l.n) }}
                >
                    {drawings.current.get(l.id)}
                </div>
            ))}
            {top.n > 0 && <span key={top.n} className={`wtg-glint ${top.slow ? 'is-slow' : ''}`} aria-hidden='true' />}
        </>
    )
}
