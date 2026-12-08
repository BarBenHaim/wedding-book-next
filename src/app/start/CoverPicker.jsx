'use client'

// Choosing the cover: a photo (or not), the look, and its colour.

import { DEFAULT_TONE, LOOKS, TONES, goldOn, looksFor, plainArt } from '@/lib/coverLooks'

const letterOf = name => Array.from(name || '')[0] || 'א'

export default function CoverPicker({ eventType, style, tone, name, photo, thumbs, busy, onStyle, onTone, onFile, onRemove }) {
    const styles = photo ? [...looksFor(true), 'classic'] : ['classic', ...looksFor(false)]
    const label = LOOKS[style]?.label || 'קלאסית'

    return (
        <div className='wtg-cover-pick'>
            <div className='wtg-looks' role='group' aria-label='עיצוב הכריכה'>
                {photo ? (
                    <button type='button' className='photo has' onClick={onRemove} aria-label='הסרת התמונה' style={{ backgroundImage: `url(${photo})` }}>
                        <i aria-hidden='true'>✕</i>
                    </button>
                ) : (
                    <label className='photo wtg-mini' aria-busy={busy}>
                        <i aria-hidden='true'>{busy ? '…' : '+'}</i>
                        תמונה
                        <input type='file' accept='image/*' onChange={onFile} className='wtg-file' disabled={busy} />
                    </label>
                )}
                {styles.map(s => {
                    // before a photo, the looks that need none show their ready picture and a letter
                    const picture = s === 'classic' ? `/covers/named/${eventType}.webp`
                        : photo && LOOKS[s].photo !== 'no' ? thumbs[s]
                            : plainArt(s, tone).replace('.jpg', '-s.jpg')
                    return (
                        <button
                            type='button'
                            key={s}
                            aria-pressed={style === s}
                            aria-label={LOOKS[s]?.label || 'קלאסית'}
                            style={picture ? { backgroundImage: `url(${picture})` } : undefined}
                            onClick={() => onStyle(s)}
                        >
                            {!photo && s !== 'classic' && (
                                <b aria-hidden='true' style={{ color: s === 'gold' ? goldOn(tone) : TONES[tone].ink }}>{letterOf(name)}</b>
                            )}
                        </button>
                    )
                })}
            </div>
            <div className='wtg-cover-line'>
                <span aria-live='polite'>
                    <b>{label}</b>
                    {!photo && style === 'classic' && ' · עם תמונה נפתחים עוד עיצובים'}
                </span>
                {LOOKS[style] && (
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
                )}
            </div>
            {photo && LOOKS[style] && <p className='wtg-drag-note'>אפשר לגרור את התמונה על הספר כדי למקם אותה</p>}
        </div>
    )
}
