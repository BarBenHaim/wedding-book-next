'use client'

// The self-serve "open your blessing book" page: two screens.
//
//   1. Which event.
//   2. Names, an optional cover photo and an e-mail. No password on the web: the account gets
//      one nobody sees (lib/onboarding.throwawayPassword), the person stays signed in here and
//      comes back through the e-mailed link (/api/auth/enter-link). An address that already has
//      an account is never signed in on its say-so; it gets that link.
//
// Inside the mobile app's WebView the password stays, because the native sign-in needs it.
// The book is dressed by the server side (lib/onboarding.buildWeddingDoc), so no design step.
// After it opens, the first thing offered is writing the first blessing.
//
// The look is layers (StartScene.jsx) under glass (start-glass.css): the name typed in the form
// is the giant word behind the book, and the book on screen opens when the real one does.

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import {
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    onAuthStateChanged,
    updateProfile,
    getIdToken,
    setPersistence,
    browserLocalPersistence,
    signOut,
} from 'firebase/auth'
import { auth, db } from '@/lib/firebaseClient'
import { setExpiryWeek } from '@/lib/sessionExpiry'
import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore'
import { PUBLIC_EVENT_TYPES, EVENT_TYPE_META, validateNewEvent, eventDisplayTitle, throwawayPassword, PRINT_PRICE, printRequestLink } from '@/lib/onboarding'
import { logEvent } from '@/lib/logEvent'
import { heeboDisplay } from '@/app/fonts'
import { EVENT_PNG_ICON } from './EventTypeIcons'
import { bakeCoverPhoto } from '@/lib/coverPhotoBake'
import { COVER_STYLES, ISLAND, coverName, namedCover } from '@/lib/namedCover'
import { defaultCoverUrl } from '@/lib/defaultCovers'
import { AUTO_DESIGNS, autoDesignKeyFor } from '@/lib/autoDesign'
import StartScene, { WIDE_FROM } from './StartScene'
import './start-glass.css'

const AUTO_THEME = { wedding: 'gold', birthday: 'pink', bar_mitzvah: 'blue', bat_mitzvah: 'blue' }
// Paste a Grow/Meshulam/PayPlus payment-page URL to turn the upsell
// into self-serve checkout; empty = WhatsApp conversation.
const PAY_LINK_BASIS = ''
// What stands behind the book until a name is typed.
const GHOST_NAME = { wedding: 'שקד & דור', bar_mitzvah: 'נועם', bat_mitzvah: 'תמר', birthday: 'רות' }
const COVER_STYLE_LABEL = { classic: 'קלאסית', island: 'האי הצף' }

function prettyDate(iso) {
    if (!iso) return ''
    try {
        return new Date(iso + 'T12:00:00').toLocaleDateString('he-IL', { day: 'numeric', month: 'long', year: 'numeric' })
    } catch {
        return ''
    }
}

function weddingTitle(w) {
    if (w.customTitle) return w.customTitle
    if ((w.eventType || 'wedding') === 'wedding') {
        const a = (w.brideNameHe || w.brideName || '').trim()
        const b = (w.groomNameHe || w.groomName || '').trim()
        if (a || b) return [a, b].filter(Boolean).join(' & ')
    }
    return (w.celebrantNameHe || w.celebrantName || '').trim() || 'האירוע שלי'
}

export default function StartWizard() {
    const router = useRouter()
    const [step, setStep] = useState(0)
    const [data, setData] = useState({
        eventType: null, brideName: '', groomName: '', celebrantName: '', age: '', weddingDate: '', themeColor: null,
        coverPhoto: '', // baked (alpha-faded) data-URL PNG — see lib/coverPhotoBake.js
        coverStyle: 'classic', // lib/namedCover.js
    })
    const [account, setAccount] = useState({ mode: 'signup', name: '', email: '', password: '', show: false })
    const [user, setUser] = useState(null)
    const [authReady, setAuthReady] = useState(false)
    const [busy, setBusy] = useState(false)
    const [coverBusy, setCoverBusy] = useState(false)
    const [err, setErr] = useState('')
    const [fieldErrs, setFieldErrs] = useState({})
    const [created, setCreated] = useState(null)
    const [copied, setCopied] = useState('')
    const [linkSent, setLinkSent] = useState('') // the address an enter link went to
    const [myEvents, setMyEvents] = useState(null)
    // Inside the mobile app's WebView (/onboard) the web portal is the
    // wrong destination — everything closes back into the native app.
    const [inApp, setInApp] = useState(false)
    useEffect(() => { setInApp(typeof window !== 'undefined' && !!window.ReactNativeWebView) }, [])

    // Hide the app-shell Header + Footer while /start is mounted — the
    // mobile create screen has no site nav; the whole viewport is the
    // wizard. Same pattern as LandingClient uses on /landing.
    // Also lock html + body to the dynamic viewport height and clip
    // scroll so the wizard sits inside one screen the way the mobile
    // create flow does. Restored on unmount.
    useEffect(() => {
        const header = document.querySelector('body > header')
        const footer = document.querySelector('body > footer')
        const ph = header?.style.display
        const pf = footer?.style.display
        if (header) header.style.display = 'none'
        if (footer) footer.style.display = 'none'
        const html = document.documentElement
        const body = document.body
        const prev = {
            htmlOverflow: html.style.overflow,
            bodyOverflow: body.style.overflow,
            htmlHeight: html.style.height,
            bodyHeight: body.style.height,
        }
        html.style.overflow = 'hidden'
        body.style.overflow = 'hidden'
        html.style.height = '100dvh'
        body.style.height = '100dvh'
        return () => {
            if (header) header.style.display = ph || ''
            if (footer) footer.style.display = pf || ''
            html.style.overflow = prev.htmlOverflow
            body.style.overflow = prev.bodyOverflow
            html.style.height = prev.htmlHeight
            body.style.height = prev.bodyHeight
        }
    }, [])

    function notifyApp() {
        try {
            window.ReactNativeWebView?.postMessage(JSON.stringify({
                type: 'wt_onboarding_done',
                email: (user?.email || account.email || '').toLowerCase(),
            }))
        } catch {}
    }
    const stepRef = useRef(null)

    // A correction is being typed: the old complaint about it goes.
    useEffect(() => { setFieldErrs({}) }, [data.celebrantName, data.brideName, data.groomName])

    async function loadMyEvents(u) {
        try {
            const snap = await getDocs(query(collection(db, 'weddings'), where('ownerId', '==', u.uid)))
            const rows = snap.docs.map(d => ({ id: d.id, ...d.data() }))
            rows.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0))
            setMyEvents(rows)
        } catch {
            setMyEvents([])
        }
    }

    useEffect(() => onAuthStateChanged(auth, u => { setUser(u); setAuthReady(true) }), [])

    const mountedRef = useRef(false)
    useEffect(() => {
        if (!mountedRef.current) { mountedRef.current = true; return }
        try { stepRef.current?.scrollTo({ top: 0, behavior: 'smooth' }) } catch {}
    }, [step])

    const themeId = data.themeColor || AUTO_THEME[data.eventType] || 'gold'
    const meta = data.eventType ? EVENT_TYPE_META[data.eventType] : null
    const bothNames = data.eventType === 'wedding' && data.brideName.trim() && data.groomName.trim()

    function pickType(t) {
        setData(d => ({ ...d, eventType: t }))
        setFieldErrs({})
        setTimeout(() => setStep(1), 260)
    }

    async function submit(e) {
        e?.preventDefault?.()
        if (busy) return
        setErr('')
        setLinkSent('')
        setFieldErrs({})
        setBusy(true)
        try {
            const payload = {
                eventType: data.eventType,
                brideName: data.brideName,
                groomName: data.groomName,
                celebrantName: data.celebrantName,
                themeColor: themeId,
                ownerName: account.name,
            }
            const check = validateNewEvent(payload)
            if (!check.ok) {
                setFieldErrs(check.errors)
                setStep(check.errors.eventType ? 0 : 1)
                return
            }

            // 1. Make sure we have a signed-in user.
            let u = user
            if (!u && !inApp && account.mode === 'signup') {
                const email = account.email.trim().toLowerCase()
                if (!/^\S+@\S+\.\S+$/.test(email)) { setErr('כתובת אימייל לא תקינה'); return }
                await setPersistence(auth, browserLocalPersistence)
                try {
                    u = (await createUserWithEmailAndPassword(auth, email, throwawayPassword())).user
                } catch (ex) {
                    if (ex?.code === 'auth/email-already-in-use') {
                        const sent = await fetch('/api/auth/enter-link', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ email }),
                        }).then(r => r.ok).catch(() => false)
                        if (sent) setLinkSent(email)
                        else setErr('יש כבר חשבון עם המייל הזה. אפשר להיכנס מעמוד הכניסה.')
                    } else if (ex?.code === 'auth/invalid-email') setErr('כתובת אימייל לא תקינה')
                    else if (ex?.code === 'auth/too-many-requests') setErr('יותר מדי ניסיונות, מחכים רגע ומנסים שוב')
                    else setErr('לא הצלחנו לפתוח חשבון, נסו שוב')
                    return
                }
                setUser(u)
            } else if (!u) {
                const email = account.email.trim()
                const password = account.password
                if (!/^\S+@\S+\.\S+$/.test(email)) { setErr('כתובת אימייל לא תקינה'); return }
                if ((password || '').length < 6) { setErr('סיסמה של 6 תווים לפחות'); return }
                await setPersistence(auth, browserLocalPersistence)
                if (account.mode === 'signup') {
                    try {
                        const cred = await createUserWithEmailAndPassword(auth, email, password)
                        u = cred.user
                        if (account.name.trim()) {
                            try { await updateProfile(u, { displayName: account.name.trim() }) } catch {}
                        }
                    } catch (ex) {
                        if (ex?.code === 'auth/email-already-in-use') {
                            try {
                                const cred = await signInWithEmailAndPassword(auth, email, password)
                                u = cred.user
                            } catch {
                                setAccount(a => ({ ...a, mode: 'login' }))
                                setErr('האימייל כבר רשום אצלנו — הזינו את הסיסמה הקיימת והתחברו')
                                return
                            }
                        } else if (ex?.code === 'auth/weak-password') { setErr('הסיסמה קצרה מדי — לפחות 6 תווים'); return }
                        else if (ex?.code === 'auth/invalid-email') { setErr('כתובת אימייל לא תקינה'); return }
                        else if (ex?.code === 'auth/too-many-requests') { setErr('יותר מדי ניסיונות — חכו רגע ונסו שוב'); return }
                        else { setErr('לא הצלחנו לפתוח חשבון — נסו שוב'); return }
                    }
                } else {
                    try {
                        const cred = await signInWithEmailAndPassword(auth, email, password)
                        u = cred.user
                    } catch (ex) {
                        if (ex?.code === 'auth/user-not-found') {
                            setAccount(a => ({ ...a, mode: 'signup' }))
                            setErr('לא מצאנו חשבון עם האימייל הזה — אפשר לפתוח אחד חדש 🙂')
                        } else if (ex?.code === 'auth/too-many-requests') {
                            setErr('יותר מדי ניסיונות — חכו רגע ונסו שוב')
                        } else {
                            setErr('אימייל או סיסמה שגויים')
                        }
                        return
                    }
                }
                setUser(u)
            }

            // 2. Session cookie (portal/admin middleware) — best effort.
            const token = await getIdToken(u, true)
            try {
                await fetch('/api/login', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ token }),
                })
                setExpiryWeek()
            } catch {}

            // 3. Create the event.
            const res = await fetch('/api/onboarding/create-event', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify({
                    ...payload,
                    coverPhoto: data.coverPhoto || undefined,
                    coverStyle: data.coverStyle,
                }),
            })
            const json = await res.json().catch(() => ({}))
            if (!res.ok) {
                if (json?.errors && typeof json.errors === 'object') {
                    setFieldErrs(json.errors)
                    setStep(json.errors.eventType ? 0 : 1)
                }
                setErr(json?.message || 'משהו השתבש — נסו שוב עוד רגע')
                if (res.status === 403 && json?.error === 'limit' && u) loadMyEvents(u)
                return
            }
            try { localStorage.setItem('weddingId', json.weddingId) } catch {}
            setCreated(json)
            setStep(4)
            // Inside the mobile app's WebView (/onboard) — tell the app the
            // account+event exist so it can bounce back to native sign-in
            // with the email prefilled. No-op in a regular browser.
            try {
                window.ReactNativeWebView?.postMessage(JSON.stringify({
                    type: 'wt_onboarding_done',
                    email: (u?.email || account.email || '').toLowerCase(),
                }))
            } catch {}
        } finally {
            setBusy(false)
        }
    }

    // ── Optional cover photo (step 1) ─────────────────────────────
    // Baked client-side into an alpha-faded PNG (lib/coverPhotoBake.js)
    // so the live preview AND the real cover render the same blend.
    async function onCoverFile(e) {
        const f = e.target.files?.[0]
        e.target.value = ''
        if (!f) return
        if (!/^image\//.test(f.type || '')) { setErr('אפשר להעלות רק קובץ תמונה'); return }
        setCoverBusy(true)
        setErr('')
        try {
            const baked = await bakeCoverPhoto(f)
            // the island has no spot for a photo: with one, the cover is the classic
            setData(d => ({ ...d, coverPhoto: baked, coverStyle: 'classic' }))
        } catch {
            setErr('לא הצלחנו לעבד את התמונה — נסו תמונה אחרת')
        } finally {
            setCoverBusy(false)
        }
    }

    function copy(key, text) {
        try {
            navigator.clipboard.writeText(text)
            setCopied(key)
            setTimeout(() => setCopied(''), 1600)
        } catch {}
    }

    // ── The picture ───────────────────────────────────────────────
    // The cover this event will really get: the studio's cover for its type when one is set
    // (api/onboarding/create-event applies the same), otherwise the built-in art.
    const [studioCovers, setStudioCovers] = useState({})
    const [brokenCover, setBrokenCover] = useState({})
    useEffect(() => {
        getDoc(doc(db, 'studio_config', 'default_covers'))
            .then(s => { if (s.exists()) setStudioCovers(s.data() || {}) })
            .catch(() => {})
    }, [])

    // On the first screen the book shows the covers one after another, until one is pointed at.
    const [peek, setPeek] = useState(null)
    const [turn, setTurn] = useState(1)
    useEffect(() => {
        if (step !== 0 || peek || matchMedia('(prefers-reduced-motion: reduce)').matches) return
        const t = setInterval(() => setTurn(n => (n + 1) % PUBLIC_EVENT_TYPES.length), 3200)
        return () => clearInterval(t)
    }, [step, peek])

    // On a phone the keyboard takes half the screen, so the picture folds up while a name is typed.
    const [typing, setTyping] = useState(false)
    const pressed = useRef(false)
    useEffect(() => {
        const down = () => { pressed.current = true }
        const up = () => { pressed.current = false }
        window.addEventListener('pointerdown', down, true)
        window.addEventListener('pointerup', up)
        window.addEventListener('pointercancel', up)
        return () => {
            window.removeEventListener('pointerdown', down, true)
            window.removeEventListener('pointerup', up)
            window.removeEventListener('pointercancel', up)
        }
    }, [])
    // Unfold only after the finger is up: unfolding under it moves the button away before the tap counts.
    const unfold = () => setTimeout(() => { if (!document.activeElement?.dataset?.name) setTyping(false) }, 120)
    const nameFocus = {
        'data-name': true,
        onFocus: () => {
            if (window.innerWidth >= WIDE_FROM) return
            setTyping(true)
            stepRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
        },
        onBlur: () => {
            if (!pressed.current) return unfold()
            const after = () => {
                window.removeEventListener('pointerup', after)
                window.removeEventListener('pointercancel', after)
                unfold()
            }
            window.addEventListener('pointerup', after)
            window.addEventListener('pointercancel', after)
        },
    }
    // Focus the name on a computer only; on a phone it would open the keyboard over the picture.
    const nameRef = useRef(null)
    useEffect(() => {
        if (step === 1 && matchMedia('(pointer: fine)').matches) nameRef.current?.focus({ preventScroll: true })
    }, [step])

    const shownType = step === 0 ? (peek || data.eventType || PUBLIC_EVENT_TYPES[turn]) : data.eventType
    const studio = studioCovers[shownType]?.url
    const cover = {
        url: studio && !brokenCover[studio] ? studio : defaultCoverUrl(shownType),
        alt: `כריכת ספר הברכות: ${EVENT_TYPE_META[shownType]?.label || ''}`,
        onError: () => { if (studio) setBrokenCover(b => ({ ...b, [studio]: true })) },
    }
    // From the second screen on, the book wears the cover the server will write for it.
    const shownStyle = data.coverPhoto ? 'classic' : data.coverStyle
    const design = step === 0 ? null : namedCover({ eventType: data.eventType, style: shownStyle, name: coverName(data), photoUrl: data.coverPhoto })
    const names = data.eventType === 'wedding'
        ? [data.brideName.trim(), data.groomName.trim()].filter(Boolean).join(' & ')
        : data.celebrantName.trim()
    const word = step === 0 ? 'ברכות' : names || GHOST_NAME[data.eventType] || 'ברכות'
    const mode = step === 0 ? 'choose' : step === 4 ? 'open' : 'fill'

    const onGeometry = g => {
        const el = stepRef.current
        if (el) el.style.setProperty('--ledge', `${g.ledge}px`)
    }
    // a soft light follows the finger or the mouse across the glass
    const glow = e => {
        const r = e.currentTarget.getBoundingClientRect()
        e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`)
        e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`)
    }

    const [formGone, setFormGone] = useState(false)
    useEffect(() => {
        if (step !== 4) return setFormGone(false)
        const t = setTimeout(() => setFormGone(true), 420)
        return () => clearTimeout(t)
    }, [step])

    const askPassword = inApp || account.mode === 'login'
    const doneTitle = created ? eventDisplayTitle({ ...data, eventType: data.eventType }) : ''
    const typeIndex = Math.max(0, PUBLIC_EVENT_TYPES.indexOf(data.eventType))

    return (
        <div className={`wtg step-${step} ${typing ? 'is-typing' : ''}`} dir='rtl' style={{ '--font': heeboDisplay.style.fontFamily }}>
            <StartScene
                mode={mode}
                typing={typing}
                word={word}
                ghost={step === 1 && !names}
                cover={cover}
                design={design}
                pageArt={AUTO_DESIGNS[autoDesignKeyFor(shownType)].backgroundUrl}
                busy={busy}
                openName={doneTitle}
                onGeometry={onGeometry}
            />

            <div className='wtg-scroll' ref={stepRef}>
                <header className='wtg-top'>
                    <Link href='https://weddingtales.co.il' className='wtg-logo' aria-label='Wedding Tales'>
                        <img src='/brand/logo.svg' alt='Wedding Tales' />
                    </Link>
                    {step === 1 ? (
                        <button type='button' className='wtg-pill' onClick={() => { setErr(''); setStep(0) }}>→ חזרה</button>
                    ) : (
                        <Link href='/login' className='wtg-pill'>כניסה לחשבון</Link>
                    )}
                </header>

                {step === 0 && (
                    <>
                        <p className='wtg-headline'>
                            האורחים כותבים.<br />אתם מקבלים ספר.
                            <small>עמוד ברכות לאורחים, ספר דיגיטלי חי, והכול מוכן בדקה אחת, בחינם.</small>
                        </p>
                        <section className='wtg-glass wtg-choose' onPointerMove={glow} aria-labelledby='wtg-ask'>
                            <p className='wtg-lead'>האורחים כותבים. אתם מקבלים ספר.</p>
                            <h1 id='wtg-ask'>איזה אירוע חוגגים?</h1>
                            <div className='wtg-types' onPointerLeave={() => setPeek(null)}>
                                {PUBLIC_EVENT_TYPES.map(t => (
                                    <button
                                        type='button'
                                        key={t}
                                        className={`wtg-type ${data.eventType === t ? 'sel' : ''}`}
                                        onClick={() => pickType(t)}
                                        onPointerEnter={e => { if (e.pointerType === 'mouse') setPeek(t) }}
                                        onFocus={() => setPeek(t)}
                                    >
                                        {EVENT_PNG_ICON[t]
                                            ? <img src={EVENT_PNG_ICON[t]} alt='' />
                                            : <i>{EVENT_TYPE_META[t].emoji}</i>}
                                        <span>{EVENT_TYPE_META[t].label}</span>
                                    </button>
                                ))}
                            </div>
                            <ul className='wtg-trust' aria-label='מה מקבלים'>
                                <li>אירוע ראשון במתנה</li>
                                <li>בלי כרטיסי אשראי</li>
                                <li>מוכן תוך דקה</li>
                            </ul>
                            <p className='wtg-note'>ספר מודפס בכריכה קשה: {PRINT_PRICE} ₪, רק אם תרצו</p>
                        </section>
                    </>
                )}

                {(step === 1 || (step === 4 && !formGone)) && meta && (
                    <form className={`wtg-glass wtg-panel ${step === 4 ? 'is-leaving' : ''}`} onSubmit={submit} onPointerMove={glow} noValidate>
                        <div className='wtg-segment' role='radiogroup' aria-label='סוג האירוע'>
                            <span className='wtg-drop' style={{ '--i': typeIndex }} aria-hidden='true'><b key={typeIndex} /></span>
                            {PUBLIC_EVENT_TYPES.map(t => (
                                <button
                                    type='button'
                                    role='radio'
                                    aria-checked={data.eventType === t}
                                    key={t}
                                    onClick={() => { setData(d => ({ ...d, eventType: t })); setFieldErrs({}) }}
                                >
                                    {EVENT_TYPE_META[t].label}
                                </button>
                            ))}
                        </div>

                        <h1>למי הספר?</h1>

                        {data.eventType === 'wedding' ? (
                            <div className='wtg-two'>
                                <label className='wtg-field'>
                                    <span>שם הכלה</span>
                                    <input
                                        ref={nameRef}
                                        {...nameFocus}
                                        value={data.brideName}
                                        onChange={e => setData(d => ({ ...d, brideName: e.target.value }))}
                                        placeholder='שקד'
                                        maxLength={40}
                                        aria-invalid={!!fieldErrs.brideName}
                                    />
                                    {fieldErrs.brideName && <em role='alert'>{fieldErrs.brideName}</em>}
                                </label>
                                <label className='wtg-field'>
                                    <span>שם החתן</span>
                                    <input
                                        {...nameFocus}
                                        value={data.groomName}
                                        onChange={e => setData(d => ({ ...d, groomName: e.target.value }))}
                                        placeholder='דור'
                                        maxLength={40}
                                        aria-invalid={!!fieldErrs.groomName}
                                    />
                                    {fieldErrs.groomName && <em role='alert'>{fieldErrs.groomName}</em>}
                                </label>
                            </div>
                        ) : (
                            <label className='wtg-field'>
                                <span>{data.eventType === 'birthday' ? 'שם בעל/ת השמחה' : 'שם החוגג/ת'}</span>
                                <input
                                    ref={nameRef}
                                    {...nameFocus}
                                    value={data.celebrantName}
                                    onChange={e => setData(d => ({ ...d, celebrantName: e.target.value }))}
                                    placeholder={data.eventType === 'birthday' ? 'רות' : 'נועם'}
                                    maxLength={40}
                                    aria-invalid={!!fieldErrs.celebrantName}
                                />
                                {fieldErrs.celebrantName && <em role='alert'>{fieldErrs.celebrantName}</em>}
                            </label>
                        )}

                        <div className='wtg-photoRow'>
                            <div className='wtg-looks' role='radiogroup' aria-label='עיצוב הכריכה'>
                                {COVER_STYLES.map(s => (
                                    <button
                                        type='button'
                                        role='radio'
                                        key={s}
                                        aria-label={COVER_STYLE_LABEL[s]}
                                        aria-checked={shownStyle === s}
                                        disabled={s === 'island' && !!data.coverPhoto}
                                        style={{ backgroundImage: `url(${s === 'island' ? ISLAND.texture : `/covers/named/${data.eventType}.webp`})` }}
                                        onClick={() => setData(d => ({ ...d, coverStyle: s }))}
                                    />
                                ))}
                            </div>
                            <span className='txt'>
                                <b>הכריכה</b>
                                {coverBusy ? 'משלבים את התמונה…' : data.coverPhoto ? 'קלאסית, עם תמונה' : COVER_STYLE_LABEL[shownStyle]}
                            </span>
                            {data.coverPhoto ? (
                                <button type='button' className='wtg-mini' onClick={() => setData(d => ({ ...d, coverPhoto: '' }))}>הסרת תמונה</button>
                            ) : (
                                <label className='wtg-mini'>
                                    {coverBusy ? 'רגע…' : 'הוספת תמונה'}
                                    <input type='file' accept='image/*' onChange={onCoverFile} className='wtg-file' disabled={coverBusy} />
                                </label>
                            )}
                        </div>

                        {/* signing up signs them in half way through: the form must not change under them */}
                        {authReady && user && !((busy || step === 4) && account.email) ? (
                            <div className='wtg-box'>
                                <p>מחוברים בתור <b dir='ltr'>{user.email}</b></p>
                                <button type='button' className='wtg-link' onClick={() => signOut(auth).then(() => setUser(null)).catch(() => {})}>
                                    להשתמש בחשבון אחר
                                </button>
                            </div>
                        ) : (
                            <>
                                <label className='wtg-field'>
                                    <span>אימייל <i>(לשם נשלח את הספר)</i></span>
                                    <input
                                        type='email'
                                        dir='ltr'
                                        value={account.email}
                                        onChange={e => setAccount(a => ({ ...a, email: e.target.value }))}
                                        placeholder='name@example.com'
                                        autoComplete='email'
                                    />
                                </label>
                                {askPassword && (
                                    <label className='wtg-field'>
                                        <span>סיסמה</span>
                                        <div className='wtg-pw'>
                                            <input
                                                type={account.show ? 'text' : 'password'}
                                                dir='ltr'
                                                value={account.password}
                                                onChange={e => setAccount(a => ({ ...a, password: e.target.value }))}
                                                placeholder={account.mode === 'signup' ? 'לפחות 6 תווים' : '••••••••'}
                                                autoComplete={account.mode === 'signup' ? 'new-password' : 'current-password'}
                                            />
                                            <button type='button' onClick={() => setAccount(a => ({ ...a, show: !a.show }))}>
                                                {account.show ? 'הסתרה' : 'הצגה'}
                                            </button>
                                        </div>
                                    </label>
                                )}
                            </>
                        )}

                        {err && <div className='wtg-box is-error' role='alert'>{err}</div>}
                        {linkSent && (
                            <div className='wtg-box' role='status'>
                                <p>כבר יש חשבון עם <b dir='ltr'>{linkSent}</b>. שלחנו לשם קישור כניסה, לוחצים עליו ונכנסים.</p>
                            </div>
                        )}

                        {Array.isArray(myEvents) && myEvents.length > 0 && (
                            <div className='wtg-box wtg-mine'>
                                <b>האירועים שכבר בחשבון שלכם</b>
                                {myEvents.map(w => (
                                    <div className='row' key={w.id}>
                                        <div>
                                            <b>{weddingTitle(w)}</b>
                                            <span>{EVENT_TYPE_META[w.eventType]?.label || 'אירוע'}{w.weddingDate ? ` · ${prettyDate(typeof w.weddingDate === 'string' ? w.weddingDate : '')}` : ''}</span>
                                        </div>
                                        {!inApp && <a className='wtg-mini' href={`/wedding/${w.id}/portal`}>כניסה ←</a>}
                                    </div>
                                ))}
                                {inApp ? (
                                    <button type='button' className='wtg-cta' onClick={notifyApp}>
                                        ממשיכים באפליקציה, האירועים שם ←
                                    </button>
                                ) : (
                                    <Link className='wtg-link' href='/my'>לניהול כל האירועים שלי</Link>
                                )}
                            </div>
                        )}

                        <button className='wtg-cta' type='submit' disabled={busy || coverBusy} aria-busy={busy}>
                            {busy || step === 4 ? 'פותחים את הספר…' : 'פותחים את הספר בחינם'}
                        </button>
                        {!(authReady && user) && (
                            <button
                                type='button'
                                className='wtg-link'
                                onClick={() => { setErr(''); setLinkSent(''); setAccount(a => ({ ...a, mode: a.mode === 'signup' ? 'login' : 'signup' })) }}
                            >
                                {account.mode === 'signup' ? 'כבר יש לכם סיסמה? התחברו' : 'פתיחה חדשה, בלי סיסמה'}
                            </button>
                        )}
                        <p className='wtg-note'>חינם · בלי כרטיס אשראי</p>
                    </form>
                )}

                {step === 4 && created && formGone && (
                    <section className='wtg-glass wtg-panel wtg-done' onPointerMove={glow}>
                        <h1>הספר של {doneTitle} פתוח</h1>
                        <p className='wtg-sub'>כותבים עכשיו את הברכה הראשונה ורואים איך נראה עמוד. אחר כך שולחים לכולם.</p>

                        <a className='wtg-cta' href={created.links?.guest} target='_blank' rel='noopener noreferrer'>
                            כתבו את הברכה הראשונה
                        </a>
                        <a
                            className='wtg-cta is-wa'
                            href={`https://wa.me/?text=${encodeURIComponent('כותבים ברכה לספר של ' + doneTitle + '? 💛 ' + (created.links?.guest || ''))}`}
                            target='_blank'
                            rel='noopener noreferrer'
                            onClick={() => logEvent(created.weddingId, 'link_shared')}
                        >
                            שולחים לכולם בוואטסאפ
                        </a>

                        <div className='wtg-linkRow'>
                            <div>
                                <b>הקישור לאורחים</b>
                                <span dir='ltr'>{created.links?.guest}</span>
                            </div>
                            <button type='button' className={`wtg-mini ${copied === 'guest' ? 'is-done' : ''}`} onClick={() => copy('guest', created.links?.guest)}>
                                {copied === 'guest' ? 'הועתק ✓' : 'העתקה'}
                            </button>
                        </div>

                        {inApp ? (
                            <button type='button' className='wtg-cta' onClick={notifyApp}>ממשיכים באפליקציה ←</button>
                        ) : (
                            <>
                                <div className='wtg-two'>
                                    <a className='wtg-ghost' href={created.links?.book} target='_blank' rel='noopener noreferrer'>הציצו בספר</a>
                                    <button type='button' className='wtg-ghost' onClick={() => router.push(`/wedding/${created.weddingId}/portal`)}>לניהול האירוע ←</button>
                                </div>
                                <Link className='wtg-link' href='/my'>לכל האירועים שלי</Link>
                            </>
                        )}

                        <p className='wtg-note'>
                            רוצים אותו מודפס, בכריכה קשה עד הבית? {PRINT_PRICE} ₪.{' '}
                            <a href={PAY_LINK_BASIS || printRequestLink(doneTitle)} target='_blank' rel='noopener noreferrer'>דברו איתנו</a>
                        </p>
                    </section>
                )}
            </div>
        </div>
    )
}
