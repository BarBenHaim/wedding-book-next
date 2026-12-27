'use client'

// A Numa cover on screen. `sample` puts the example child over the name, to show where the owner's photo can
// go, and says it is an example; a real book is drawn without them.
/* eslint-disable @next/next/no-img-element */

import { coverId, eventLabel, nameFit } from '@/lib/numa'

export default function Cover({ cover, name, eventType, year = '2027', sample = false, className = '', id }) {
    return (
        <div className={`cover d-${coverId(cover)} ${className}`} id={id} aria-label={`הכריכה של ${name}`}>
            {sample && <img className='bgp' src='/numa/img/v4-hero.jpg' alt='' />}
            <div className='tag'><span>ספר הברכות · {eventLabel(eventType)}</span><span>{year}</span></div>
            <div className='nm' style={{ fontSize: nameFit(name) }}>{name}</div>
            {sample && <img src='/numa/img/v4-hero-cut.png' alt='' />}
            {sample && !className.includes('sm') && <span className='sample'>תמונה לדוגמה</span>}
        </div>
    )
}
