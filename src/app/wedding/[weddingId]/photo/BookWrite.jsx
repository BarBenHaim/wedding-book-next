'use client'

// The guest's blessing page, one screen for every event (30.12.2026, after customers said the
// old one was not simple enough). Top to bottom: who the book is for, the name, the blessing
// with a live count up to the limit, an optional photo, one send button. No steps or tabs:
// everything is in view and nothing hides behind another tap. "How it will look in the book"
// opens the real page of the book on demand.
// This file only draws: the words, the photo, the camera and the sending all live in the
// blessing page (photo/page.js), which also keeps the draft through a reload.

import { Component, Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react'
import Cropper from 'react-easy-crop'
import { frankRuhl, frankRuhlHeavy, heeboDisplay } from '@/app/fonts'
import { countState, previewEntry, sendTap } from '@/lib/bookWrite'
import css from './guest-write.module.css'

// The book's renderer loads only when the guest asks to see the page.
const BookSheet = lazy(() => import('./BookSheet'))

function PlainPage({ entry }) {
    return (
        <div className={css.plain}>
            {entry.name && <b>{entry.name}</b>}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {entry.imageUrl && <img src={entry.imageUrl} alt='' />}
            {entry.text && <p>{entry.text}</p>}
        </div>
    )
}

class PageBoundary extends Component {
    constructor(props) {
        super(props)
        this.state = { failed: false }
    }

    static getDerivedStateFromError() {
        return { failed: true }
    }

    render() {
        return this.state.failed ? this.props.fallback : this.props.children
    }
}

const PATHS = {
    camera: 'M6.8 6.2A2.3 2.3 0 0 1 5.2 7.2l-1.1.2C3 7.6 2.25 8.5 2.25 9.6V18a2.25 2.25 0 0 0 2.25 2.25h15A2.25 2.25 0 0 0 21.75 18V9.6c0-1.1-.75-2-1.8-2.2l-1.14-.17a2.3 2.3 0 0 1-1.64-1.05l-.82-1.32a2.2 2.2 0 0 0-1.74-1.04 49 49 0 0 0-5.23 0 2.2 2.2 0 0 0-1.74 1.04ZM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
    gallery: 'M5 4.5h14a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2ZM4 17l5-5 4 4 2.5-2.5L20 18M16.9 9a1.4 1.4 0 1 1-2.8 0 1.4 1.4 0 0 1 2.8 0Z',
    book: 'M12 6.5C10.3 5.3 7.9 4.75 4.5 4.75v13c3.4 0 5.8.55 7.5 1.75m0-13c1.7-1.2 4.1-1.75 7.5-1.75v13c-3.4 0-5.8.55-7.5 1.75m0-13v13',
    send: 'M20 4 3.5 11.2l6.2 2.1M20 4l-5 16-5.3-6.7M20 4 9.7 13.3V19l3-3.2',
}
const Icon = ({ name }) => (
    <svg viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='1.8' strokeLinecap='round' strokeLinejoin='round' aria-hidden='true'>
        <path d={PATHS[name]} />
    </svg>
)

export default function BookWrite({
    t, locale = 'he', dir = 'rtl', who = '', formCopy, bookDoc, twinsPicker = null, extra = null, hasGreeting = false,
    name, setName, text, setText, maxChars,
    photoUrl, photoRequired, photoNudge, missingPhoto, onPick, onClearPhoto, applyCrop,
    cameraOpen, setCameraOpen, setCameraFacing, liveVideoRef, takePhoto, cameraFacing,
    isUpload, wholePhoto, crop, setCrop, zoom, setZoom, setCroppedAreaPixels,
    submitting, onSubmit,
}) {
    const [needText, setNeedText] = useState(false)
    const [previewOpen, setPreviewOpen] = useState(false)
    const textRef = useRef(null)
    const photoRef = useRef(null)
    const count = countState(text, maxChars)
    const entry = useMemo(() => previewEntry({ name, text, photoUrl }), [name, text, photoUrl])

    // The box grows with the words, so a long blessing is read whole while it is written.
    useEffect(() => {
        const box = textRef.current
        if (!box) return
        box.style.height = 'auto'
        box.style.height = `${Math.max(150, box.scrollHeight + 2)}px`
    }, [text])

    useEffect(() => { if (text.trim()) setNeedText(false) }, [text])

    // a send without a required photo shows where the photo goes
    useEffect(() => {
        if (photoNudge && missingPhoto) photoRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, [photoNudge, missingPhoto])

    const tapSend = e => {
        e?.preventDefault?.()
        const next = sendTap({ text, missingPhoto })
        if (next === 'text') {
            setNeedText(true)
            textRef.current?.focus()
            return undefined
        }
        if (next === 'photo') photoRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
        return onSubmit(e)
    }

    const openPreview = async () => {
        document.activeElement?.blur?.()
        setCameraOpen(false)
        await applyCrop()
        setPreviewOpen(true)
    }

    const title = who ? t('easyTitleFor', { name: who }) : t('easyTitle')
    const ask = formCopy?.blessingLabel || (who ? t('bookAskFor', { name: who }) : t('bookAsk'))
    const sendLabel = submitting ? t('submitting') : formCopy?.momentSubmit || t('easySend')
    const cropping = Boolean(photoUrl) && isUpload && !wholePhoto && !cameraOpen

    return (
        <div dir={dir} className={`${css.root} ${heeboDisplay.className}`} style={{ '--gw-serif': frankRuhl.style.fontFamily }}>
            <main className={css.column}>
                <header className={`${css.head} ${hasGreeting ? css.greeted : ''}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img className={css.logo} src='/brand/logo.svg' alt='Wedding Tales' />
                    <h1 aria-label={title}>
                        {who ? (
                            <>
                                <span className={css.kicker}>{t('easyKicker')}</span>
                                <span className={`${css.name} ${frankRuhlHeavy.className}`}>{who}</span>
                            </>
                        ) : (
                            <span className={`${css.name} ${frankRuhlHeavy.className}`}>{t('easyTitle')}</span>
                        )}
                    </h1>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img className={css.divider} src='/guest/divider-gold.webp' alt='' aria-hidden='true' />
                    <p>{formCopy?.momentSubtitle || t('easyLead')}</p>
                    {twinsPicker && <div className={css.twins}>{twinsPicker}</div>}
                </header>

                <form className={css.card} onSubmit={tapSend} noValidate>
                    <label className={css.field}>
                        <span className={css.label}>{formCopy?.nameLabel || t('easyName')}</span>
                        <input
                            type='text'
                            autoComplete='name'
                            enterKeyHint='next'
                            maxLength={60}
                            value={name}
                            placeholder={formCopy?.namePlaceholder || t('easyNamePlaceholder')}
                            onChange={e => setName(e.target.value)}
                            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); textRef.current?.focus() } }}
                        />
                    </label>

                    <label className={css.field}>
                        <span className={css.label}>{ask}</span>
                        <textarea
                            ref={textRef}
                            value={text}
                            maxLength={maxChars}
                            rows={5}
                            placeholder={formCopy?.blessingPlaceholder || t('easyTextPlaceholder')}
                            aria-invalid={needText || undefined}
                            aria-describedby='gw-count'
                            onChange={e => setText(e.target.value.slice(0, maxChars))}
                        />
                        <span id='gw-count' className={`${css.count} ${css[count.level] || ''}`} aria-live='polite'>
                            <em>{count.level === 'full' ? t('easyFull') : count.level === 'near' ? t('bookCharsLeft', { count: count.left }) : ''}</em>
                            <b>{t('charCount', { used: count.used, max: maxChars })}</b>
                        </span>
                        {needText && <span role='alert' className={css.alert}>{t('easyNeedText')}</span>}
                    </label>

                    <div className={css.field} ref={photoRef}>
                        <span className={css.label}>
                            {formCopy?.momentPhotoTitle || t('easyPhoto')}{' '}
                            <small>{photoRequired ? t('easyRequired') : t('easyOptional')}</small>
                        </span>
                        {photoNudge && missingPhoto && <span role='alert' className={css.alert}>{t('photoRequiredNudge')}</span>}

                        {cameraOpen && (
                            <div className={css.view}>
                                <video ref={liveVideoRef} autoPlay playsInline muted style={{ objectFit: wholePhoto ? 'contain' : 'cover', transform: cameraFacing === 'user' ? 'scaleX(-1)' : 'none' }} />
                                <div className={css.shutter}>
                                    <button type='button' className={css.round} aria-label={t('bookClose')} onClick={() => setCameraOpen(false)}>✕</button>
                                    <button type='button' className={css.snap} aria-label={formCopy?.momentTakeNow || t('momentTakeNow')} onClick={takePhoto}><i /></button>
                                    <button type='button' className={css.round} aria-label={t('easyFlip')} onClick={() => setCameraFacing(prev => (prev === 'user' ? 'environment' : 'user'))}>↻</button>
                                </div>
                            </div>
                        )}

                        {!cameraOpen && !photoUrl && (
                            <div className={css.pick}>
                                <button type='button' onClick={() => setCameraOpen(true)}>
                                    <Icon name='camera' />
                                    {formCopy?.momentTakeNow || t('momentTakeNow')}
                                </button>
                                <label>
                                    <Icon name='gallery' />
                                    {formCopy?.momentChooseGallery || t('momentChooseGallery')}
                                    <input type='file' accept='image/*' onChange={e => { const file = e.target.files?.[0]; if (file) onPick(file); e.target.value = '' }} />
                                </label>
                            </div>
                        )}

                        {cropping && (
                            <>
                                <div className={css.view}>
                                    <Cropper image={photoUrl} crop={crop} zoom={zoom} aspect={4 / 3} onCropChange={setCrop} onZoomChange={setZoom} onCropComplete={(_, pixels) => setCroppedAreaPixels(pixels)} />
                                </div>
                                <p className={css.hint}>{t('bookCropHint')}</p>
                            </>
                        )}

                        {!cameraOpen && photoUrl && !cropping && (
                            <div className={css.chosen}>
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={photoUrl} alt='' />
                            </div>
                        )}

                        {!cameraOpen && photoUrl && (
                            <div className={css.photoActions}>
                                <button type='button' onClick={onClearPhoto}>{t('easyRemovePhoto')}</button>
                            </div>
                        )}
                    </div>

                    <button type='submit' className={css.send} disabled={submitting}>
                        <Icon name='send' />
                        {sendLabel}
                    </button>
                    <button type='button' className={css.previewLink} onClick={openPreview}>
                        <Icon name='book' />
                        {t('easyPreview')}
                    </button>
                    <p className={css.trust}>{formCopy?.momentSecurityNote || t('securityNote')}</p>
                </form>

                {extra && <div className={css.extra}>{extra}</div>}
            </main>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className={css.skyline} src='/guest/skyline.webp' alt='' aria-hidden='true' />

            {previewOpen && (
                <div className={css.sheetWrap} role='dialog' aria-modal='true' aria-label={t('easyPreview')} onClick={() => setPreviewOpen(false)}>
                    <div className={css.sheetPage} onClick={e => e.stopPropagation()}>
                        <PreviewPage entry={entry} bookDoc={bookDoc} locale={locale} dir={dir} />
                    </div>
                    <button type='button' className={css.sheetClose} onClick={() => setPreviewOpen(false)}>{t('easyPreviewClose')}</button>
                </div>
            )}
        </div>
    )
}

// The page drawn at one size and scaled to the screen, so its lines break as in print.
const DRAWN = 420
function PreviewPage({ entry, bookDoc, locale, dir }) {
    const boxRef = useRef(null)
    const [side, setSide] = useState(0)
    useEffect(() => {
        const fit = () => setSide(Math.min(boxRef.current?.clientWidth || 0, window.innerHeight - 140))
        fit()
        window.addEventListener('resize', fit)
        return () => window.removeEventListener('resize', fit)
    }, [])
    return (
        <div ref={boxRef} className={css.sheetBox} style={{ height: side || undefined }}>
            {side > 0 && (
                <div style={{ width: DRAWN, height: DRAWN, transform: `scale(${side / DRAWN})`, transformOrigin: dir === 'rtl' ? 'top right' : 'top left' }}>
                    <PageBoundary fallback={<PlainPage entry={entry} />}>
                        <Suspense fallback={<PlainPage entry={entry} />}>
                            <BookSheet entry={entry} bookDoc={bookDoc} locale={locale} size={DRAWN} />
                        </Suspense>
                    </PageBoundary>
                </div>
            )}
        </div>
    )
}
