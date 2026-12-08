'use client'

// Tells GlassBackdrop where to put the wall on a screen that has a book on it: under the
// element marked data-glass-stand, inside the element that gets the returned ref.

import { useCallback, useEffect, useState } from 'react'

const NONE = { width: 0, height: 0, ledge: 0, stands: 0 }

export default function useGlassStage() {
    const [root, setRoot] = useState(null)
    const [stage, setStage] = useState(NONE)

    const measure = useCallback(() => {
        const stand = root?.querySelector('[data-glass-stand]')
        if (!root) return
        const box = root.getBoundingClientRect()
        const book = stand?.getBoundingClientRect()
        const next = {
            width: Math.round(box.width),
            height: Math.round(box.height),
            // no book (yet): the wall takes the lower third
            ledge: Math.round(book?.height ? book.bottom - box.top : box.height * 0.66),
            stands: Math.round(book?.height || box.height * 0.45),
        }
        setStage(was => (Object.keys(next).every(k => was[k] === next[k]) ? was : next))
    }, [root])

    // the book appears and moves as the screen renders
    useEffect(() => { measure() })

    useEffect(() => {
        if (!root || typeof ResizeObserver === 'undefined') return undefined
        const watch = new ResizeObserver(measure)
        watch.observe(root)
        const around = root.querySelector('[data-glass-stand]')?.parentElement
        if (around) watch.observe(around)
        return () => watch.disconnect()
    }, [root, measure])

    return [setRoot, stage]
}
