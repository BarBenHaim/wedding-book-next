'use client'

// The frame of the long screens behind the owner's link (blessings, photos, order): the same
// evening sky and wall as the book's home. They stay where they are and the list scrolls over them.

import { useEffect, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import GlassBackdrop from '@/components/GlassStage/GlassBackdrop'
import { heeboDisplay } from '@/app/fonts'
import css from './glass-list.module.css'

// The sky and the wall, standing still behind a screen. The screen around it
// needs `position: relative; isolation: isolate`.
export function GlassBehind({ share = 0.3, max = 250 }) {
    const [behind, setBehind] = useState(null)
    const [view, setView] = useState({ width: 0, height: 0 })

    useEffect(() => {
        if (!behind) return undefined
        const measure = () => setView({ width: behind.clientWidth, height: behind.clientHeight })
        measure()
        const watch = new ResizeObserver(measure)
        watch.observe(behind)
        return () => watch.disconnect()
    }, [behind])

    return (
        <div className={css.behind} ref={setBehind}>
            <GlassBackdrop {...view} ledge={Math.round(Math.min(max, view.height * share))} stands={0} />
        </div>
    )
}

export default function GlassList({ back, backLabel, title, sub, wide = false, children }) {
    return (
        <main className={`${heeboDisplay.className} ${css.page}`} dir='rtl'>
            <GlassBehind />

            <div className={`${css.column} ${wide ? css.wide : ''}`}>
                <header className={css.head}>
                    {back && <a className={css.back} href={back}><ArrowRight size={17} aria-hidden='true' />{backLabel}</a>}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src='/brand/logo-on-dark.png' alt='Wedding Tales' />
                </header>
                <h1>{title}</h1>
                {sub && <p className={css.sub}>{sub}</p>}
                {children}
            </div>
        </main>
    )
}
