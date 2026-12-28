'use client'

// The book's own templates draw at a size in pixels. This gives them the width their box really has.

import { useEffect, useRef, useState } from 'react'

export default function Fit({ ratio = 1, className = '', style, children, ...rest }) {
    const box = useRef(null)
    const [width, setWidth] = useState(0)
    useEffect(() => {
        const el = box.current
        const measure = () => setWidth(el.clientWidth)
        measure()
        const watch = new ResizeObserver(measure)
        watch.observe(el)
        return () => watch.disconnect()
    }, [])
    return (
        <div ref={box} className={className} style={{ aspectRatio: String(ratio), overflow: 'hidden', position: 'relative', ...style }} {...rest}>
            {width > 0 && children(width, width / ratio)}
        </div>
    )
}
