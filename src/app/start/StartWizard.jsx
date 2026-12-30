'use client'

// The self-serve "open your blessing book" page.
//
//   0. Which event: the four sample books are the buttons.
//   1. Name, e-mail and the button, all at the top where the phone's keyboard cannot cover them;
//      the cover and an optional photo under them. No password on the web: the account gets
//      one nobody sees (lib/onboarding.throwawayPassword), the person stays signed in here and
//      comes back through the e-mailed link (/api/auth/enter-link). An address that already has
//      an account is never signed in on its say-so; it gets that link.
//   2. The book is open: the owner is asked for its first blessing (StartBless.jsx), may skip.
//   4. Send it (StartDone.jsx).
//
// Inside the mobile app's WebView the password stays, because the native sign-in needs it, and
// there is no step 2: the app takes over as soon as the book exists.
// The book is dressed by the server side (lib/onboarding.buildWeddingDoc), so no design step.

import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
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
import { recallUtm, trackBookOpened } from '@/lib/startMeasure'
import { setExpiryWeek } from '@/lib/sessionExpiry'
import { collection, getDocs, query, where } from 'firebase/firestore'
import { PUBLIC_EVENT_TYPES, EVENT_TYPE_META, validateNewEvent, eventDisplayTitle, throwawayPassword, printRequestLink } from '@/lib/onboarding'
import { logEvent } from '@/lib/logEvent'
import { heeboDisplay } from '@/app/fonts'
import { bakeCoverPhoto } from '@/lib/coverPhotoBake'
import { coverName, namedCover } from '@/lib/namedCover'
import { DEFAULT_TONE, FIRST_PHOTO_LOOK, lookCover, looksFor } from '@/lib/coverLooks'
import { readPhoto } from '@/lib/coverBake'
import useCoverLook from './useCoverLook'
import BookCoverTemplate from '@/components/BookCoverTemplate/BookCoverTemplate'
import StartBless from './StartBless'
import StartDone from './StartDone'
import { newBookPrice } from '@/lib/payAtEnd'
import { BOOK_DEPOSIT, BOOK_TOTAL_PRICE } from '@/lib/bookDeposit'
import CoverPicker from './CoverPicker'
import './start-glass.css'

// on a phone, the lowest a field being typed in may sit and still clear the keyboard
const FIELD_AT = 260
const WIDE_FROM = 900

const AUTO_THEME = { wedding: 'gold', birthday: 'pink', bar_mitzvah: 'blue', bat_mitzvah: 'blue' }
// Paste a Grow/Meshulam/PayPlus payment-page URL to turn the upsell
// into self-serve checkout; empty = WhatsApp conversation.
const PAY_LINK_BASIS = ''
// The books of the first screen, which are also its buttons. Made-up names and people.
const SAMPLES = {
    wedding: { eventType: 'wedding', look: 'bleed', tone: 'emerald', name: 'שיר ועומר' },
    bar_mitzvah: { eventType: 'bar_mitzvah', look: 'depth', tone: 'night', name: 'נועם', front: '/covers/samples/depth-front.jpg' },
    bat_mitzvah: { eventType: 'bat_mitzvah', look: 'arch', tone: 'blush', name: 'תמר' },
    birthday: { eventType: 'birthday', look: 'gold', tone: 'wine', name: 'רות' },
}
const sampleCover = s => lookCover({ ...s, art: `/covers/samples/${s.look}.jpg`, withPhoto: true })
const ASK = { wedding: 'מי מתחתנים?', bar_mitzvah: 'של מי הבר מצווה?', bat_mitzvah: 'של מי הבת מצווה?', birthday: 'למי יום ההולדת?' }
// What the cover says until a name is typed.
const GHOST_NAME = { wedding: 'שקד & דור', bar_mitzvah: 'נועם', bat_mitzvah: 'תמר', birthday: 'רות' }

// The app's own cover, at any size. With onDrag, the photo in it follows the finger.
function Book({ design, size, label, onDrag }) {
    const held = useRef(null)
    const drag = onDrag
        ? {
            onPointerDown: e => {
                held.current = { x: e.clientX, y: e.clientY }
                e.currentTarget.setPointerCapture?.(e.pointerId)
            },
            onPointerMove: e => {
                if (!held.current) return
                const side = e.currentTarget.getBoundingClientRect().width || 1
                onDrag((e.clientX - held.current.x) / side, (e.clientY - held.current.y) / side)
                held.current = { x: e.clientX, y: e.clientY }
            },
            onPointerUp: () => { held.current = null },
            onPointerCancel: () => { held.current = null },
        }
        : {}
    return (
        <div className={`wts-book ${size} ${onDrag ? 'can-drag' : ''}`} role='img' aria-label={label} {...drag}>
            <div><BookCoverTemplate styleSettings={design} scaledWidth={400} scaledHeight={400} /></div>
        </div>
    )
}

// Enter on a name goes to the next field, not to sending the form
const toNextField = e => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    const fields = [...e.currentTarget.form.querySelectorAll('input:not([type=file])')]
    fields[fields.indexOf(e.currentTarget) + 1]?.focus()
}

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

export default function StartWizard({ payAtEnd = false, deposit = false }) {
    const router = useRouter()
    const [step, setStep] = useState(0)
    const [data, setData] = useState({
        eventType: null, brideName: '', groomName: '', celebrantName: '', age: '', weddingDate: '', themeColor: null,
        coverPhoto: '', // baked (alpha-faded) data-URL PNG — see lib/coverPhotoBake.js
        coverStyle: 'classic', // lib/namedCover.js, or a look of lib/coverLooks.js
        coverTone: null, // null = the colour that suits the kind of event
    })
    const [account, setAccount] = useState({ mode: 'signup', name: '', email: '', password: '', show: false })
    const [user, setUser] = useState(null)
    const [authReady, setAuthReady] = useState(false)
    const [busy, setBusy] = useState(false)
    const [coverBusy, setCoverBusy] = useState(false)
    const [err, setErr] = useState('')
    const [photoErr, setPhotoErr] = useState('')
    const [blessed, setBlessed] = useState('') // the owner's first blessing: 'saved', 'pending' (slow line) or none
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
    const tone = data.coverTone || DEFAULT_TONE[data.eventType] || 'night'
    const [photo, setPhoto] = useState(null) // the uploaded picture, for the looks that show it
    const shownStyle = data.coverStyle
    const withPhoto = !!photo && looksFor(true).includes(shownStyle)
    const look = useCoverLook({ photo, style: withPhoto ? shownStyle : null, tone })
    const meta = data.eventType ? EVENT_TYPE_META[data.eventType] : null
    const bothNames = data.eventType === 'wedding' && data.brideName.trim() && data.groomName.trim()

    function pickType(t) {
        setData(d => ({ ...d, eventType: t }))
        setFieldErrs({})
        setStep(1)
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
                utm: recallUtm(window),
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
            // a look with the photo in it is painted now, at print size
            const painted = withPhoto ? await look.paint().catch(() => null) : null
            const res = await fetch('/api/onboarding/create-event', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify({
                    ...payload,
                    // also what a failed look falls back to; a very heavy one stays behind, so the request fits
                    coverPhoto: data.coverPhoto && !(painted && data.coverPhoto.length > 2_400_000) ? data.coverPhoto : undefined,
                    coverStyle: shownStyle,
                    coverTone: tone,
                    coverArt: painted?.art,
                    coverFront: painted?.front,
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
            // The book opens once the deposit is paid; the link to it comes by e-mail.
            if (json.checkoutUrl) { window.location.assign(json.checkoutUrl); return }
            setCreated(json)
            trackBookOpened(window, json.weddingId)
            setStep(inApp ? 4 : 2)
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
        if (!/^image\//.test(f.type || '')) { setPhotoErr('אפשר להעלות רק קובץ תמונה'); return }
        setCoverBusy(true)
        setPhotoErr('')
        try {
            const [baked, picture] = await Promise.all([bakeCoverPhoto(f), readPhoto(f)])
            setPhoto(picture)
            look.recentre()
            // a new photo shows the look that does the most with it
            setData(d => ({ ...d, coverPhoto: baked, coverStyle: FIRST_PHOTO_LOOK }))
        } catch {
            setPhotoErr('לא הצלחנו לעבד את התמונה, נסו תמונה אחרת')
        } finally {
            setCoverBusy(false)
        }
    }

    function removePhoto() {
        setPhoto(null)
        setData(d => ({ ...d, coverPhoto: '', coverStyle: 'classic' }))
    }

    function copy(key, text) {
        try {
            navigator.clipboard.writeText(text)
            setCopied(key)
            setTimeout(() => setCopied(''), 1600)
        } catch {}
    }

    // On a phone the keyboard takes half the screen. The fields sit above it already; a lower one
    // (password, the blessing's signature) is brought up while it is typed in.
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
    const unfold = () => setTimeout(() => { if (!document.activeElement?.dataset?.field) setTyping(false) }, 120)
    const fieldFocus = {
        'data-field': true,
        onFocus: e => {
            // a wide screen, or a mouse: no keyboard is going to cover anything
            if (window.innerWidth >= WIDE_FROM || matchMedia('(pointer: fine)').matches) return
            const input = e.currentTarget
            // Everything moves now, inside the tap and with no animation: a phone that still sees the
            // field behind its keyboard lifts the whole page, and our fold then lifted it a second time.
            flushSync(() => setTyping(true))
            const box = stepRef.current
            const below = input.getBoundingClientRect().top - FIELD_AT
            if (box && below > 0) box.scrollTop += below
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
    // If the phone lifts the page anyway, put it back, but only when the field stays in sight there.
    useEffect(() => {
        const view = window.visualViewport
        if (!typing || !view) return
        const settle = () => {
            const field = document.activeElement
            if (!field?.dataset?.field || view.scale > 1.01) return // zoomed in by hand
            if (!(window.scrollY > 0 || view.offsetTop > 0)) return
            if (field.getBoundingClientRect().bottom + 8 <= view.height) window.scrollTo(0, 0)
        }
        view.addEventListener('resize', settle)
        view.addEventListener('scroll', settle)
        window.addEventListener('scroll', settle)
        return () => {
            view.removeEventListener('resize', settle)
            view.removeEventListener('scroll', settle)
            window.removeEventListener('scroll', settle)
        }
    }, [typing])
    // Focus the name on a computer only; on a phone it would open the keyboard over the picture.
    const nameRef = useRef(null)
    useEffect(() => {
        if (step === 1 && matchMedia('(pointer: fine)').matches) nameRef.current?.focus({ preventScroll: true })
    }, [step])

    // The book wears the cover the server will write for it.
    const name = coverName(data)
    const own = withPhoto && look.painted ? lookCover({ ...look.painted, name: name || GHOST_NAME[data.eventType], withPhoto: true }) : null
    const design = data.eventType
        ? own || namedCover({ eventType: data.eventType, style: 'classic', name: name || GHOST_NAME[data.eventType], photoUrl: data.coverPhoto })
        : null

    const askPassword = inApp || account.mode === 'login'
    const doneTitle = created ? eventDisplayTitle({ ...data, eventType: data.eventType }) : ''

    const nameError = key => fieldErrs[key] && <em role='alert'>{fieldErrs[key]}</em>
    const nameField = (key, placeholder, label, first) => (
        <label className='wtg-field wts-field'>
            <input
                ref={first ? nameRef : undefined}
                {...fieldFocus}
                value={data[key]}
                onChange={e => setData(d => ({ ...d, [key]: e.target.value }))}
                onKeyDown={toNextField}
                placeholder={placeholder}
                aria-label={label}
                aria-invalid={!!fieldErrs[key]}
                maxLength={40}
                enterKeyHint='next'
            />
            {nameError(key)}
        </label>
    )

    return (
        <div className={`wtg at-${step} ${typing ? 'is-typing' : ''}`} dir='rtl' style={{ '--font': heeboDisplay.style.fontFamily }}>
            <picture>
                <source media='(min-aspect-ratio: 4/5)' srcSet='/start-assets/glass/wide.webp' />
                <img className='wts-sky' src='/start-assets/glass/tall.webp' alt='' />
            </picture>

            <div className='wts-screen' ref={stepRef}>
                <header className='wts-top'>
                    <Link href='https://weddingtales.co.il' className='wtg-logo' aria-label='Wedding Tales'>
                        <img src='/brand/logo-on-dark.png' alt='Wedding Tales' />
                    </Link>
                    {step === 0 && <Link href='/login' className='wtg-pill'>כניסה לחשבון</Link>}
                    {step === 1 && <button type='button' className='wtg-pill' onClick={() => { setErr(''); setStep(0) }}>→ חזרה</button>}
                </header>

                {step === 0 && (
                    <main className='wts-main wts-choose'>
                        <h1>פותחים ספר ברכות</h1>
                        <p className='wts-sub'>האורחים כותבים מהטלפון, ואתם מקבלים ספר.</p>
                        <h2>מה חוגגים?</h2>
                        <div className='wts-tiles'>
                            {PUBLIC_EVENT_TYPES.map(t => (
                                <button type='button' key={t} className='wtg-glass wts-tile' onClick={() => pickType(t)}>
                                    <Book design={sampleCover(SAMPLES[t])} size='small' label={`כריכה לדוגמה: ${EVENT_TYPE_META[t].label}`} />
                                    <b>{EVENT_TYPE_META[t].label}</b>
                                </button>
                            ))}
                        </div>
                        <p className='wts-free'>{deposit ? `${BOOK_DEPOSIT} ₪ לפתיחה · ${BOOK_TOTAL_PRICE} ₪ בסך הכול` : 'בחינם · בלי כרטיס אשראי · מוכן בדקה'}</p>
                    </main>
                )}

                {step === 1 && meta && (
                    <form className='wts-main wts-fill' onSubmit={submit} noValidate>
                        <div className='wts-col'>
                            <h1>{ASK[data.eventType]}</h1>
                            {data.eventType === 'wedding' ? (
                                <div className='wtg-two'>
                                    {nameField('brideName', 'שם הכלה', 'שם הכלה', true)}
                                    {nameField('groomName', 'שם החתן', 'שם החתן')}
                                </div>
                            ) : (
                                nameField('celebrantName', 'כותבים את השם', 'שם', true)
                            )}

                            {/* signing up signs them in half way through: the form must not change under them */}
                            {authReady && user && !(busy && account.email) ? (
                                <div className='wtg-box'>
                                    <p>מחוברים בתור <b dir='ltr'>{user.email}</b></p>
                                    <button type='button' className='wtg-link' onClick={() => signOut(auth).then(() => setUser(null)).catch(() => {})}>
                                        להשתמש בחשבון אחר
                                    </button>
                                </div>
                            ) : (
                                <>
                                    <label className='wtg-field wts-field'>
                                        <input
                                            {...fieldFocus}
                                            type='email'
                                            dir='ltr'
                                            value={account.email}
                                            onChange={e => setAccount(a => ({ ...a, email: e.target.value }))}
                                            placeholder='המייל שלכם'
                                            aria-label='אימייל'
                                            autoComplete='email'
                                            enterKeyHint={askPassword ? 'next' : 'go'}
                                        />
                                    </label>
                                    {askPassword && (
                                        <label className='wtg-field wts-field'>
                                            <div className='wtg-pw'>
                                                <input
                                                    {...fieldFocus}
                                                    type={account.show ? 'text' : 'password'}
                                                    dir='ltr'
                                                    value={account.password}
                                                    onChange={e => setAccount(a => ({ ...a, password: e.target.value }))}
                                                    placeholder={account.mode === 'signup' ? 'סיסמה, לפחות 6 תווים' : 'הסיסמה שלכם'}
                                                    aria-label='סיסמה'
                                                    autoComplete={account.mode === 'signup' ? 'new-password' : 'current-password'}
                                                    enterKeyHint='go'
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

                            <button className='wtg-cta' type='submit' disabled={busy || coverBusy} aria-busy={busy}>
                                {busy ? 'פותחים את הספר…' : deposit ? `ממשיכים לתשלום ${BOOK_DEPOSIT} ₪` : 'פותחים את הספר בחינם'}
                            </button>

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

                            <p className='wts-free'>{deposit ? `${BOOK_DEPOSIT} ₪ עכשיו, לא מוחזרים · ${BOOK_TOTAL_PRICE - BOOK_DEPOSIT} ₪ לפני ההדפסה` : askPassword ? 'בחינם · בלי כרטיס אשראי' : 'בלי סיסמה ובלי כרטיס אשראי'}</p>
                            {!(authReady && user) && (
                                <button
                                    type='button'
                                    className='wtg-link'
                                    onClick={() => { setErr(''); setLinkSent(''); setAccount(a => ({ ...a, mode: a.mode === 'signup' ? 'login' : 'signup' })) }}
                                >
                                    {account.mode === 'signup' ? 'כבר יש לכם סיסמה? התחברו' : 'פתיחה חדשה, בלי סיסמה'}
                                </button>
                            )}
                        </div>

                        <div className='wts-col'>
                            <div className='wts-stage'>
                                <Book design={design} size='big' label={`הכריכה שלכם: ${name || GHOST_NAME[data.eventType]}`} onDrag={own ? look.move : null} />
                            </div>
                            <CoverPicker
                                eventType={data.eventType}
                                style={shownStyle}
                                tone={tone}
                                photo={data.coverPhoto}
                                thumbs={look.thumbs}
                                busy={coverBusy}
                                onStyle={v => setData(d => ({ ...d, coverStyle: v }))}
                                onTone={v => setData(d => ({ ...d, coverTone: v }))}
                                onFile={onCoverFile}
                                onRemove={removePhoto}
                            />
                            {photoErr && <div className='wtg-box is-error' role='alert'>{photoErr}</div>}
                            <p className='wts-free'>{deposit ? `אלבום מודפס 30×30: ${BOOK_TOTAL_PRICE} ₪, מתוכם ${BOOK_DEPOSIT} ₪ לפתיחה` : `ספר מודפס בכריכה קשה: ${newBookPrice(data.eventType, payAtEnd)} ₪, רק אם תרצו`}</p>
                        </div>
                    </form>
                )}

                {step === 2 && created && (
                    <StartBless
                        weddingId={created.weddingId}
                        eventType={data.eventType}
                        title={doneTitle}
                        field={fieldFocus}
                        onDone={result => { setBlessed(result === 'skipped' ? '' : result); setTyping(false); setStep(4) }}
                    />
                )}

                {step === 4 && created && (
                    <main className='wts-main wts-done'>
                        <div className='wts-stage'>
                            <Book design={design} size='big' label={`הספר של ${doneTitle}`} />
                        </div>
                        <StartDone
                            title={doneTitle}
                            blessed={blessed}
                            links={created.links}
                            wedding={data.eventType === 'wedding'}
                            inApp={inApp}
                            onApp={notifyApp}
                            onShare={() => logEvent(created.weddingId, 'link_shared')}
                            // A full page load: this page has Clarity and the pixel, and the one link is a key.
                            onManage={() => (created.links?.manage ? window.location.assign(created.links.manage) : router.push(`/wedding/${created.weddingId}/portal`))}
                            copied={copied === 'guest'}
                            onCopy={() => copy('guest', created.links?.guest)}
                            payHref={PAY_LINK_BASIS || printRequestLink(doneTitle)}
                            price={created.printPrice}
                        />
                    </main>
                )}
            </div>
        </div>
    )
}
