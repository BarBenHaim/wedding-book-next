'use client'

// Choosing the cover: one photo, then the look and its colour. Without a photo there is nothing to
// choose: the book gets the classic cover with the name on it.

import { DEFAULT_TONE, LOOKS, TONES, looksFor } from '@/lib/coverLooks'

export default function CoverPicker({ eventType, style, tone, photo, thumbs, busy, onStyle, onTone, onFile, onRemove }) {
    if (!photo) {
        return (
            <div className='wtg-cover-pick'>
                <label className='wtg-add-photo' aria-busy={busy}>
                    <i aria-hidden='true'>{busy ? '…' : '+'}</i>
                    <span><b>תמונה לכריכה</b> ואז בוחרים עיצוב</span>
                    <input type='file' accept='image/*' onChange={onFile} className='wtg-file' disabled={busy} />
                </label>
            </div>
        )
    }

    return (
        <div className='wtg-cover-pick'>
            <div className='wtg-looks' role='group' aria-label='עיצוב הכריכה'>
                <button type='button' className='photo has' onClick={onRemove} aria-label='הסרת התמונה' style={{ backgroundImage: `url(${photo})` }}>
                    <i aria-hidden='true'>✕</i>
                </button>
                {looksFor(true).map(s => (
                    <button
                        type='button'
                        key={s}
                        aria-pressed={style === s}
                        aria-label={LOOKS[s].label}
                        style={thumbs[s] ? { backgroundImage: `url(${thumbs[s]})` } : undefined}
                        onClick={() => onStyle(s)}
                    />
                ))}
            </div>
            <div className='wtg-cover-line'>
                <span aria-live='polite'><b>{LOOKS[style]?.label}</b></span>
                <span className='wtg-tones' role='group' aria-label='צבע הכריכה'>
                    {Object.keys(TONES).map(t => (
                        <button
                            type='button'
                            key={t}
                            aria-pressed={tone === t}
                            aria-label={TONES[t].label + (t === DEFAULT_TONE[eventType] ? ' (מומלץ)' : '')}
                            style={{ background: TONES[t].base }}
                            onClick={() => onTone(t)}
                        />
                    ))}
                </span>
            </div>
            <p className='wtg-drag-note'>אפשר לגרור את התמונה על הספר כדי למקם אותה</p>
        </div>
    )
}
