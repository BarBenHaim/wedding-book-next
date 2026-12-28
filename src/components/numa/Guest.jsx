'use client'

// What a guest of a Numa book sees: a name, a few words, a photo if they like, and their page.
// "In the book" is said only once the server has the entry.
/* eslint-disable @next/next/no-img-element */

import { useEffect, useRef, useState } from 'react'
import { numaFont } from './font'
import Cover from './Cover'
import BlessingPage from './BlessingPage'
import { liveApi } from './live'
import { BLESSING_MAX, eventLabel } from '@/lib/numa'
import './app.css'

const NOT_SENT = 'הברכה לא נשלחה. בדקו את החיבור ונסו שוב, הכל נשאר כאן.'

export default function Guest({ weddingId, title, eventType, year = '2027', cover = 'jerusalem', coverNode = null, design = null, photoRequired = false, maxChars = BLESSING_MAX, api = liveApi }) {
    const [name, setName] = useState('')
    const [text, setText] = useState('')
    const [photo, setPhoto] = useState(null) // { file, url }
    const [busy, setBusy] = useState(false)
    const [sent, setSent] = useState(null) // { entry, pending }
    const [problem, setProblem] = useState('')
    const area = useRef(null)
    const root = useRef(null)

    useEffect(() => {
        api.stamp(weddingId, 'start_blessing')
        // what could not go out before goes when the line is back
        const flush = () => { api.flush(weddingId).catch(() => {}) }
        flush()
        window.addEventListener('online', flush)
        document.addEventListener('visibilitychange', flush)
        return () => {
            window.removeEventListener('online', flush)
            document.removeEventListener('visibilitychange', flush)
        }
    }, [api, weddingId])
    // the screen scrolls inside itself (.full), so the thanks start at its top
    useEffect(() => { root.current?.scrollTo(0, 0) }, [sent])
    useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url) }, [photo])

    async function send() {
        const words = text.trim()
        if (!words) { area.current.focus(); return setProblem('כתבו כמה מילים קודם') }
        if (photoRequired && !photo) return setProblem('בספר הזה כל ברכה באה עם תמונה. הוסיפו אחת.')
        setBusy(true)
        setProblem('')
        try {
            const how = await api.sendBlessing(weddingId, { name: name.trim(), text: words, file: photo?.file })
            api.stamp(weddingId, how === 'failed' ? 'blessing_sent_error' : 'blessing_sent_success')
            if (how === 'failed') return setProblem(NOT_SENT)
            setSent({ entry: { name: name.trim(), text: words, imageUrl: photo ? URL.createObjectURL(photo.file) : null }, pending: how === 'pending' })
        } catch {
            setProblem(NOT_SENT)
        } finally {
            setBusy(false)
        }
    }

    function again() {
        setSent(null)
        setText('')
        setPhoto(null)
    }

    return (
        <div ref={root} className={`${numaFont.variable} numa-app full`} dir='rtl'>
            <div className='app'>
                <section className='view on'>
                    <div className='ghead'>
                        {coverNode || <Cover cover={cover} name={title} eventType={eventType} className='sm' />}
                        <div><p>ספר הברכות של</p><h3>{title}</h3><p>{eventLabel(eventType)} · {year}</p></div>
                    </div>
                    <div className='body'>
                        {sent ? (
                            <>
                                <div className='done'>
                                    <h2>{sent.pending ? 'הברכה בדרך לספר.' : 'תודה! הברכה בספר.'}</h2>
                                    <p className='lead'>{sent.pending ? 'החיבור חלש. השאירו את העמוד פתוח עוד רגע.' : 'ככה העמוד שלכם ייראה:'}</p>
                                </div>
                                <div style={{ marginTop: 16 }}><BlessingPage entry={sent.entry} design={design} eventType={eventType} /></div>
                                <button className='btn ghost' type='button' style={{ marginTop: 18 }} onClick={again}>לכתוב עוד ברכה</button>
                                <p className='note'>רוצים ספר כזה לאירוע שלכם? <a href='/numa' style={{ color: 'var(--royal)', fontWeight: 800 }}>פותחים בחינם</a></p>
                            </>
                        ) : (
                            <>
                                <h2 style={{ marginTop: 8 }}>כתבו ל{title} כמה מילים.</h2>
                                <p className='lead'>הברכה שלכם תקבל עמוד משלה בספר המודפס.</p>
                                <input className='pill' maxLength={30} placeholder='השם שלכם, כמו שיופיע בספר' aria-label='השם שלכם' style={{ marginTop: 16 }} value={name} onChange={e => setName(e.target.value)} />
                                <textarea ref={area} className='area' maxLength={maxChars} placeholder='מה הייתם רוצים שיקרא בעוד עשרים שנה?' aria-label='הברכה' value={text} onChange={e => setText(e.target.value)} />
                                <div className='count'>{text.length}/{maxChars}</div>
                                <label className='addph'>
                                    <span className='t'>{photo ? <img src={photo.url} alt='' /> : '+'}</span>
                                    <span><b>{photo ? 'התמונה בפנים' : 'להוסיף תמונה'}</b><span>{photo ? 'אפשר להחליף בלחיצה' : photoRequired ? 'מהגלריה' : 'מהגלריה, לא חובה'}</span></span>
                                    <input type='file' accept='image/*' hidden onChange={e => {
                                        const file = e.target.files?.[0]
                                        if (file) setPhoto({ file, url: URL.createObjectURL(file) })
                                        e.target.value = ''
                                    }} />
                                </label>
                                <button className='btn' type='button' style={{ marginTop: 16 }} disabled={busy} onClick={send}>{busy ? 'שולחים…' : 'לשלוח את הברכה'}</button>
                                {problem && <p className='problem' role='alert'>{problem}</p>}
                                <p className='note'>בלי הרשמה ובלי אפליקציה.</p>
                            </>
                        )}
                    </div>
                </section>
            </div>
        </div>
    )
}
