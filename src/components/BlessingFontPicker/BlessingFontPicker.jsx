'use client'

import { useId } from 'react'
import { BLESSING_FONTS } from '@/lib/blessingFonts'
import s from './BlessingFontPicker.module.css'

// The owner's choice of font for the blessing text. Each tile is a blessing line written in that font.
export default function BlessingFontPicker({ value, onPick, className = '' }) {
    const titleId = useId()
    return (
        <div className={`${s.picker} ${className}`} dir='rtl'>
            <p className={s.title} id={titleId}>פונט הברכות</p>
            <div className={s.row} role='radiogroup' aria-labelledby={titleId}>
                {BLESSING_FONTS.map(f => {
                    const active = (value || BLESSING_FONTS[0].font.className) === f.font.className
                    return (
                        <button
                            key={f.label}
                            type='button'
                            role='radio'
                            aria-checked={active}
                            onClick={() => onPick(f.font.className)}
                            className={s.tile}
                        >
                            <span className={`${s.sample} ${f.font.className}`}>מזל טוב, אוהבים</span>
                            <span className={s.name}>{f.label}</span>
                        </button>
                    )
                })}
            </div>
        </div>
    )
}
