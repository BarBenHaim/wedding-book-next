'use client'

// The owner's book, behind the manage link: how full it is, page by page, taking a blessing out, and approving
// for print with the payment at the end. Fixing words, changing the cover and the event sign stay on the
// screens every book has (`classicPath`).

import { useCallback, useEffect, useState } from 'react'
import { numaFont } from './font'
import BlessingPage from './BlessingPage'
import { liveApi } from './live'
import { guestInvite } from '@/lib/numa'
import './app.css'

export default function MyBook({ token, coverNode, api = liveApi, classicPath }) {
    const [book, setBook] = useState(null)
    const [entries, setEntries] = useState([])
    const [problem, setProblem] = useState('')
    const [at, setAt] = useState(0) // 0 is the cover
    const [sheet, setSheet] = useState(false)
    const [busy, setBusy] = useState(false)
    const [gone, setGone] = useState(null) // the last blessing taken out, to put back

    const load = useCallback(async () => {
        setProblem('')
        try {
            const [home, list] = await Promise.all([api.home(token), api.entries(token)])
            if (!home.ok || !list.ok) return setProblem(home.status === 404 ? 'הקישור אינו תקף. כתבו לנו בוואטסאפ.' : 'לא הצלחנו לטעון את הספר.')
            setBook(home)
            setEntries(list.entries.filter(e => e.kind !== 'blank'))
        } catch {
            setProblem('אין חיבור כרגע.')
        }
    }, [api, token])

    useEffect(() => { load() }, [load])
    useEffect(() => {
        const close = e => { if (e.key === 'Escape') setSheet(false) }
        window.addEventListener('keydown', close)
        return () => window.removeEventListener('keydown', close)
    }, [])

    const wrap = children => (
        <div className={`${numaFont.variable} numa-app`} dir='rtl'><div className='app'>{children}</div></div>
    )
    if (!book) {
        return wrap(
            <section className='view on'><div className='body'>
                <p className='lead'>{problem || 'פותחים את הספר…'}</p>
                {problem && <button className='btn ghost' type='button' style={{ marginTop: 14 }} onClick={load}>לנסות שוב</button>}
            </div></section>,
        )
    }

    const n = entries.length
    const min = book.minPrint || 10
    const full = n >= min
    const page = Math.min(at, n)
    const entry = page > 0 ? entries[page - 1] : null
    const price = book.print?.price

    async function hide() {
        const target = entry
        setBusy(true)
        const res = await api.hide(token, target.id).catch(() => ({ ok: false }))
        setBusy(false)
        if (!res.ok) return setProblem('לא הצלחנו להוריד את הברכה. נסו שוב.')
        setProblem('')
        setGone(target)
        await load()
    }

    async function putBack() {
        setBusy(true)
        const res = await api.unhide(token, gone.id).catch(() => ({ ok: false }))
        setBusy(false)
        if (!res.ok) return setProblem('לא הצלחנו להחזיר. נסו שוב.')
        setGone(null)
        await load()
    }

    const share = () => `https://wa.me/?text=${encodeURIComponent(guestInvite({ name: book.title, eventType: book.wedding.eventType, link: `${window.location.origin}${book.guestPath}` }))}`
    const printLabel = book.paid ? 'שילמתם, הספר אצלנו' : full ? 'אישור והדפסה' : `אישור והדפסה (מ־${min} ברכות)`

    return wrap(
        <>
            <section className='view on'>
                <div className='body'>
                    <h2 style={{ marginTop: 10 }}>הספר של {book.title}.</h2>
                    <p className='lead'>{full ? 'הספר מוכן. מדפדפים, ומאשרים כשאוהבים.' : 'הספר מתמלא. מדפדפים כמה שרוצים.'}</p>
                    <div className={`meter ${full ? 'full' : ''}`}>
                        <div className='row'><span>{full ? 'אפשר להדפיס' : min - n === 1 ? 'עוד ברכה אחת ואפשר להדפיס' : `עוד ${min - n} ברכות ואפשר להדפיס`}</span>{n} ברכות</div>
                        <div className='bar'><i style={{ width: `${Math.min(100, (n / min) * 100)}%` }} /></div>
                    </div>
                    <a className='btn wa' style={{ marginTop: 12 }} href={share()} target='_blank' rel='noopener noreferrer' onClick={() => api.stamp(book.wedding.id, 'link_shared')}>לשלוח לאורחים בוואטסאפ</a>

                    <div className='viewer'>
                        {page === 0 ? <div className='cvslide'>{coverNode(book)}</div> : <BlessingPage key={entry.id} entry={entry} />}
                    </div>
                    <div className='navs'>
                        <button className='round' type='button' aria-label='העמוד הקודם' disabled={page === 0} onClick={() => setAt(page - 1)}>→</button>
                        <span>{page === 0 ? 'כריכה' : `עמוד ${page} מתוך ${n}`}</span>
                        <button className='round' type='button' aria-label='העמוד הבא' disabled={page >= n} onClick={() => setAt(page + 1)}>←</button>
                    </div>
                    {entry && !book.paid && <div className='hide'><button type='button' disabled={busy} onClick={hide}>להוריד את הברכה הזאת מהספר</button></div>}
                    {gone && <div className='hide'><button type='button' disabled={busy} onClick={putBack}>הברכה{gone.name ? ` של ${gone.name}` : ''} ירדה. להחזיר?</button></div>}
                    <div className='thumbs' role='tablist' aria-label='עמודי הספר'>
                        <button type='button' className='cv' aria-label='כריכה' aria-current={page === 0} onClick={() => setAt(0)} />
                        {entries.map((e, i) => (
                            <button key={e.id} type='button' aria-label={`עמוד ${i + 1}, ${e.name}`} aria-current={page === i + 1} style={e.imageUrl ? { backgroundImage: `url("${e.imageUrl}")` } : undefined} onClick={() => setAt(i + 1)}>
                                {!e.imageUrl && <span className='x'>טקסט</span>}
                            </button>
                        ))}
                    </div>
                    {problem && <p className='problem' role='alert'>{problem}</p>}
                    <p className='more'>
                        {book.bookPath && <a href={book.bookPath}>לראות את הספר המעוצב</a>}
                        <a href={`${classicPath}/blessings`}>לתקן ברכות ותמונות</a>
                        <a href={`${classicPath}?classic=1&cover=1`}>לשנות כריכה</a>
                        <a href={`${classicPath}/sign`}>שלט להדפסה</a>
                    </p>
                </div>
                <div className='foot'>
                    <button className='btn' type='button' disabled={!book.print || book.paid} onClick={() => setSheet(true)}>{printLabel}</button>
                    <small>{book.paid ? 'תודה!' : full ? 'משלמים רק עכשיו, אחרי שראיתם הכל.' : 'עוד לא משלמים כלום.'}</small>
                </div>
            </section>

            {sheet && book.print && (
                <div className='sheet on' role='dialog' aria-modal='true' aria-labelledby='shT' onClick={e => { if (e.target === e.currentTarget) setSheet(false) }}>
                    <div className='in'>
                        <h2 id='shT'>מאשרים ומדפיסים?</h2>
                        <p className='lead'>{n} ברכות. אחרי האישור הספר נשלח להדפסה כמו שהוא.</p>
                        <ul className='sum'>
                            <li><span>ספר מודפס, כריכה קשה 22×22</span><b>{Math.max(price, book.listPrice)} ₪</b></li>
                            {price < book.listPrice && <li><span>מחיר השקה (נפתח עד 31.1)</span><b style={{ color: 'var(--gold)' }}>−{book.listPrice - price} ₪</b></li>}
                            <li><span>משלוח עד הבית</span><b>כלול</b></li>
                            <li className='tot'><span>לתשלום</span><b>{price} ₪</b></li>
                        </ul>
                        <a className='btn' href={book.print.url} onClick={() => api.stamp(book.wedding.id, 'balance_click')}>לתשלום מאובטח</a>
                        <button className='btn ghost' type='button' style={{ marginTop: 10 }} onClick={() => setSheet(false)}>עוד רגע, אני רוצה לדפדף</button>
                    </div>
                </div>
            )}
        </>,
    )
}
