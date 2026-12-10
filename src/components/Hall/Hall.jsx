'use client'

// Dresses the screens listed in lib/hallRoutes in the house design, from the
// root layout, so a screen does not have to know about it.

import { usePathname } from 'next/navigation'
import { heeboDisplay } from '@/app/fonts'
import { hallFor } from '@/lib/hallRoutes'
import './hall.css'

export default function Hall({ children }) {
    const hall = hallFor(usePathname())
    // Always the same element, so moving between screens does not rebuild them.
    return (
        <div className={hall?.page ? `wt-hall ${heeboDisplay.className}` : 'contents'} style={hall ? { '--serif': heeboDisplay.style.fontFamily } : undefined}>
            {hall?.band && <div className='wt-hall-band' aria-hidden='true' />}
            {children}
        </div>
    )
}
