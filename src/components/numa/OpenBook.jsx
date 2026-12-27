'use client'

// Opening a book: name and event, cover, date, and the book with its link to send. The book is made when the
// third screen is left; a WhatsApp number is asked only after, to keep the way back to it.

import { useEffect, useState } from 'react'
import { numaFont } from './font'
import Cover from './Cover'
import { liveApi } from './live'
import { COVERS, EVENTS, NAME_MAX, eventLabel, guestInvite, keepLink, mobileNumber } from '@/lib/numa'
import './app.css'

const KEEP = 'numa_book'
const SMALL = ['בחינם. בלי מייל ובלי סיסמה.', 'אפשר לשנות עד ההדפסה.', 'אפשר לדלג ולהוסיף אחר כך.']

export default function OpenBook({ price, api = liveApi, bookPath }) {
    const [step, setStep] = useState(0)
    const [data, setData] = useState({ name: '', name2: '', eventType: 'bar_mitzvah', cover: 'sky', weddingDate: '' })
    const [book, setBook] = useState(null)
    const [kept, setKept] = useState(null) // the book opened on this device before
    const [busy, setBusy] = useState(false)
    const [problem, setProblem] = useState('')
    const [toast, setToast] = useState('')
    const [phone, setPhone] = useState('')
    const [keptPhone, setKeptPhone] = useState('')

    const wedding = data.eventType === 'wedding'
    const typed = data.name.trim()
    const title = wedding && data.name2.trim() ? `${typed} ו${data.name2.trim()}` : typed
    const shown = title || 'איתי'
    const year = data.weddingDate ? data.weddingDate.slice(0, 4) : '2027'
    const set = patch => setData(d => ({ ...d, ...patch }))
    const say = text => { setToast(text); setTimeout(() => setToast(''), 2600) }

    useEffect(() => {
        const name = new URLSearchParams(window.location.search).get('name')
        if (name) set({ name: name.slice(0, NAME_MAX) })
        try { setKept(JSON.parse(localStorage.getItem(KEEP))) } catch {}
    }, [])

    const needsName = step === 0 && (!typed || (wedding && !data.name2.trim()))

    async function open(weddingDate) {
        setBusy(true)
        setProblem('')
        try {
            const made = await api.openBook({ ...data, weddingDate })
            if (!made.ok) return setProblem(made.message || 'לא הצלחנו לפתוח את הספר. נסו שוב.')
            set({ weddingDate })
            setBook(made)
            setStep(3)
            try { localStorage.setItem(KEEP, JSON.stringify({ title, managePath: made.managePath })) } catch {}
            window.scrollTo(0, 0)
        } catch {
            setProblem('אין חיבור כרגע. נסו שוב.')
        } finally {
            setBusy(false)
        }
    }

    function next() {
        if (step === 2) return open(data.weddingDate)
        if (step === 3) return window.location.assign(bookPath || book.managePath)
        setStep(step + 1)
        window.scrollTo(0, 0)
    }

    const link = book ? `${window.location.origin}${book.guestPath}` : ''
    const invite = book ? guestInvite({ name: shown, eventType: data.eventType, link }) : ''
    const manageUrl = book ? `${window.location.origin}${book.managePath}` : ''

    async function copy() {
        try {
            await navigator.clipboard.writeText(link)
            say('הקישור הועתק')
        } catch {
            say('לא הצלחנו להעתיק. סמנו את הקישור והעתיקו.')
        }
    }

    function keep() {
        const number = mobileNumber(phone)
        if (!number) return say('כתבו מספר נייד ישראלי')
        setKeptPhone(number)
        api.keepPhone(book.managePath.split('/').pop(), number).catch(() => {})
        // opens in this tap, or the phone blocks it
        window.open(keepLink(number, shown, manageUrl), '_blank', 'noopener')
    }

    const cover = <Cover cover={data.cover} name={shown} eventType={data.eventType} year={year} sample={data.cover === 'sky'} />

    return (
        <div className={`${numaFont.variable} numa-app`} dir='rtl'>
            <div className='app'>
                <section className='view on'>
                    <div className='top'>
                        <button className='round' type='button' aria-label='חזרה' disabled={step === 0 || step === 3 || busy} onClick={() => setStep(step - 1)}>→</button>
                        <div className='prog'><i style={{ width: `${((step + 1) / 4) * 100}%` }} /></div>
                        <a className='round' href='/numa' aria-label='סגירה' style={{ textDecoration: 'none' }}>✕</a>
                    </div>
                    <div className='body'>
                        {step === 0 && (
                            <>
                                <h2>איך קוראים לחוגג?</h2>
                                <p className='lead'>השם נכנס לכריכה. תמונה משלכם אפשר להוסיף גם אחר כך.</p>
                                {cover}
                                <input className='pill' maxLength={NAME_MAX} autoComplete='off' placeholder={wedding ? 'שם ראשון' : 'השם לכריכה'} aria-label='השם לכריכה' style={{ marginTop: 14 }} value={data.name} onChange={e => set({ name: e.target.value })} />
                                {wedding && <input className='pill' maxLength={NAME_MAX} autoComplete='off' placeholder='שם שני' aria-label='השם השני לכריכה' style={{ marginTop: 10 }} value={data.name2} onChange={e => set({ name2: e.target.value })} />}
                                <div className='chips' role='group' aria-label='סוג האירוע'>
                                    {EVENTS.map(e => <button key={e.id} type='button' aria-pressed={e.id === data.eventType} onClick={() => set({ eventType: e.id })}>{e.label}</button>)}
                                </div>
                                {kept?.managePath && <p className='note'>כבר פתחתם ספר{kept.title ? ` של ${kept.title}` : ''}? <a href={kept.managePath}><b>לספר שלכם</b></a></p>}
                            </>
                        )}
                        {step === 1 && (
                            <>
                                <h2>איזו כריכה?</h2>
                                <p className='lead'>אפשר לשנות עד ההדפסה.</p>
                                {cover}
                                <div className='designs' role='group' aria-label='עיצוב הכריכה'>
                                    {Object.entries(COVERS).map(([id, c]) => (
                                        <button key={id} type='button' aria-pressed={id === data.cover} onClick={() => set({ cover: id })}>
                                            <i style={{ backgroundColor: c.base, backgroundImage: id === 'sky' ? 'url(/numa/img/v4-hero-cut.png)' : 'none' }} />{c.label}
                                        </button>
                                    ))}
                                </div>
                            </>
                        )}
                        {step === 2 && (
                            <>
                                <h2>מתי האירוע?</h2>
                                <p className='lead'>כדאי לשלוח את הקישור כבר בשבוע שלפני, כדי שהספר יתמלא בזמן.</p>
                                <input className='pill' type='date' aria-label='תאריך האירוע' style={{ marginTop: 18 }} value={data.weddingDate} onChange={e => set({ weddingDate: e.target.value })} />
                                <div className='chips'><button type='button' aria-pressed={false} disabled={busy} onClick={() => open('')}>עוד לא סגרנו</button></div>
                            </>
                        )}
                        {step === 3 && book && (
                            <>
                                <h2>הספר של {shown} פתוח.</h2>
                                <p className='lead'>עכשיו שולחים קישור אחד לכל המשפחה והחברים.</p>
                                {cover}
                                <div className='link'><code>{link.replace(/^https?:\/\//, '')}</code><button type='button' onClick={copy}>העתקה</button></div>
                                <a className='btn wa' style={{ marginTop: 12 }} href={`https://wa.me/?text=${encodeURIComponent(invite)}`} target='_blank' rel='noopener noreferrer'>לשלוח לאורחים בוואטסאפ</a>
                                <div className='wa-msg'>{guestInvite({ name: shown, eventType: data.eventType, link: '' })}<u>{link.replace(/^https?:\/\//, '')}</u></div>
                                <p className='note'>ככה תיראה ההודעה.</p>
                                <div className='box'>
                                    <h3>שומרים את הספר</h3>
                                    <p className='lead' style={{ marginTop: 6 }}>כתבו מספר וואטסאפ, ושלחו לעצמכם את הקישור לניהול הספר. {price ? `המחיר ${price} ₪ נשמר לספר הזה.` : ''}</p>
                                    <input className='pill' type='tel' inputMode='tel' placeholder='מספר וואטסאפ' aria-label='מספר וואטסאפ' style={{ direction: 'ltr', marginTop: 12 }} value={phone} onChange={e => setPhone(e.target.value)} />
                                    <button className='btn ghost' type='button' style={{ marginTop: 10 }} onClick={keep}>לשלוח לעצמי את הקישור</button>
                                    {keptPhone && <p className='note'>לא נפתח וואטסאפ? <a href={keepLink(keptPhone, shown, manageUrl)} target='_blank' rel='noopener noreferrer'><b>לחצו כאן</b></a></p>}
                                </div>
                            </>
                        )}
                        {problem && <p className='problem' role='alert'>{problem}</p>}
                    </div>
                    <div className='foot'>
                        <button className='btn' type='button' disabled={busy || needsName} onClick={next}>
                            {busy ? 'פותחים את הספר…' : step === 3 ? 'לראות את הספר' : 'המשך'}
                        </button>
                        <small>{step === 3 ? (price ? `מחיר ההשקה ${price} ₪ נשמר לספר הזה.` : `${eventLabel(data.eventType)} · משלמים בסוף.`) : SMALL[step]}</small>
                    </div>
                </section>
            </div>
            <div className={`toast ${toast ? 'on' : ''}`} role='status'>{toast}</div>
        </div>
    )
}
