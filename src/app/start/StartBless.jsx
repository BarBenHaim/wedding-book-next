'use client'

// Between opening the book and sending it: the owner writes its first blessing. Never a wall:
// "later" is right under the button, and a slow line moves on by itself (lib/firstBlessing).

import { useRef, useState } from 'react'
import { BLESSING_MAX, blessingAsk, firstBlessingEntry, sendBlessing } from '@/lib/firstBlessing'

export default function StartBless({ weddingId, eventType, title, field, onDone }) {
    const [text, setText] = useState('')
    const [from, setFrom] = useState('')
    const [busy, setBusy] = useState(false)
    const [failed, setFailed] = useState(false)
    // one entry however many tries, so a retry can never write it twice
    const held = useRef(null)
    const ask = blessingAsk(eventType, title)

    async function send(e) {
        e.preventDefault()
        if (busy) return
        const next = firstBlessingEntry({ weddingId, name: from, text })
        if (!next) return
        held.current = held.current ? { ...next, id: held.current.id, editToken: held.current.editToken } : next
        setBusy(true)
        setFailed(false)
        const result = await sendBlessing(held.current)
        setBusy(false)
        if (result === 'failed') setFailed(true)
        else onDone(result)
    }

    return (
        <form className='wts-main wts-bless' onSubmit={send} noValidate>
            <p className='wts-opened' role='status'>✓ הספר של {title} פתוח</p>
            <h1>{ask.title}</h1>
            <p className='wts-sub'>זו הברכה הראשונה בספר. אחר כך שולחים לכולם.</p>
            <label className='wtg-field wts-words'>
                <textarea
                    {...field}
                    value={text}
                    onChange={e => { setFailed(false); setText(e.target.value) }}
                    placeholder={ask.placeholder}
                    aria-label='הברכה'
                    maxLength={BLESSING_MAX}
                    rows={3}
                />
                <span className='wts-count' dir='ltr'>{text.length}/{BLESSING_MAX}</span>
            </label>
            <label className='wtg-field wts-field'>
                <input {...field} value={from} onChange={e => setFrom(e.target.value)} placeholder={ask.from} aria-label='ממי הברכה' maxLength={40} enterKeyHint='send' />
            </label>
            {failed && <div className='wtg-box is-error' role='alert'>הברכה לא נשמרה. נסו שוב, או דלגו וכתבו אותה אחר כך.</div>}
            <button type='submit' className='wtg-cta' disabled={busy || !text.trim()} aria-busy={busy}>
                {busy ? 'מוסיפים לספר…' : 'מוסיפים לספר'}
            </button>
            <button type='button' className='wtg-link wts-skip' onClick={() => onDone('skipped')}>
                אכתוב אחר כך
            </button>
        </form>
    )
}
