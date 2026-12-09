'use client'

// "Straight into the book": the guest sees their own page standing on a Jerusalem wall,
// the name of the occasion in giant letters behind it, and fills it through a glass sheet
// with three steps (blessing, photo, name). The page above updates as they type.
// This file only draws: the words, the photo, the camera and the sending all live in the
// blessing page (photo/page.js).

import { Component, Suspense, lazy, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import Cropper from 'react-easy-crop'
import { frankRuhl, heeboDisplay } from '@/app/fonts'
import GlassBackdrop from '@/components/GlassStage/GlassBackdrop'
import { pageStands } from '@/lib/glassGeometry'
import { charactersLeft, filledParts, nextToFill, previewEntry, sendState, sendTap, stepAfter } from '@/lib/bookWrite'
import css from './book-write.module.css'

// Only the book's renderer comes later. Until it does, and if a weak signal
// never delivers it, a plain page shows the same words and photo.
const BookSheet = lazy(() => import('./BookSheet'))

// The page is always drawn at this size and scaled to the room it has, so it moves smoothly
// and breaks its lines the same way on every phone, as it will in print.
const DRAWN = 420
const STEPS = ['text', 'photo', 'name']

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
    text: 'M4 20c4-1 6.5-3.5 9-6l6.5-7.5a2.1 2.1 0 0 0-3-3L9 10c-2.5 2.5-4 5.5-5 10Zm9.5-13.5 4 4',
    photo: 'M6.8 6.2A2.3 2.3 0 0 1 5.2 7.2l-1.1.2C3 7.6 2.25 8.5 2.25 9.6V18a2.25 2.25 0 0 0 2.25 2.25h15A2.25 2.25 0 0 0 21.75 18V9.6c0-1.1-.75-2-1.8-2.2l-1.14-.17a2.3 2.3 0 0 1-1.64-1.05l-.82-1.32a2.2 2.2 0 0 0-1.74-1.04 49 49 0 0 0-5.23 0 2.2 2.2 0 0 0-1.74 1.04ZM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
    gallery: 'M5 4.5h14a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2ZM4 17l5-5 4 4 2.5-2.5L20 18M16.9 9a1.4 1.4 0 1 1-2.8 0 1.4 1.4 0 0 1 2.8 0Z',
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
    const [step, setStep] = useState('text')
    const [back, setBack] = useState(false)
    const [view, setView] = useState({ width: 0, height: 0, top: 0 })
    const [room, setRoom] = useState({ sheet: 0, head: 56 })
    const [moves, setMoves] = useState(false)
    const rootRef = useRef(null)
    const headRef = useRef(null)
    const innerRef = useRef(null)
    const textRef = useRef(null)
    const nameRef = useRef(null)

    const filled = filledParts({ text, name, photoUrl })
    const send = sendState({ text, submitting })
    // the page may trail the keyboard by a frame; typing never waits for it
    const pageText = useDeferredValue(text)
    const pageName = useDeferredValue(name)
    const entry = useMemo(() => previewEntry({ name: pageName, text: pageText, photoUrl }), [pageName, pageText, photoUrl])

    // The screen as the guest sees it: the keyboard takes its share (visualViewport),
    // on an iPhone also without the page itself getting shorter.
    useEffect(() => {
        const vv = window.visualViewport
        const measure = () =>
            setView({
                width: rootRef.current?.clientWidth || window.innerWidth,
                height: Math.round(vv ? vv.height : window.innerHeight),
                top: Math.round(vv ? vv.offsetTop : 0),
            })
        measure()
        window.addEventListener('resize', measure)
        vv?.addEventListener('resize', measure)
        vv?.addEventListener('scroll', measure)
        return () => {
            window.removeEventListener('resize', measure)
            vv?.removeEventListener('resize', measure)
            vv?.removeEventListener('scroll', measure)
        }
    }, [])

    // the glass is as tall as what is in it, and the page stands just above it
    useEffect(() => {
        if (typeof ResizeObserver === 'undefined') return undefined
        const measure = () => {
            const sheet = (innerRef.current?.offsetHeight || 0) + 2
            const head = headRef.current ? headRef.current.offsetTop + headRef.current.offsetHeight : 56
            setRoom(prev => (prev.sheet === sheet && prev.head === head ? prev : { sheet, head }))
        }
        const watch = new ResizeObserver(measure)
        watch.observe(innerRef.current)
        watch.observe(headRef.current)
        measure()
        return () => watch.disconnect()
    }, [])

    const ready = view.width > 0 && room.sheet > 2
    useEffect(() => {
        if (!ready) return undefined
        const frame = requestAnimationFrame(() => requestAnimationFrame(() => setMoves(true)))
        return () => cancelAnimationFrame(frame)
    }, [ready])
    const stand = ready ? pageStands({ width: view.width, height: view.height, sheet: room.sheet, head: room.head }) : null

    // leaving the photo step closes the camera and cuts the photo as chosen
    const goStep = useCallback(async next => {
        if (next === step) return
        document.activeElement?.blur?.()
        if (step === 'photo') {
            setCameraOpen(false)
            await applyCrop()
        }
        setBack(STEPS.indexOf(next) < STEPS.indexOf(step))
        setStep(next)
    }, [step, applyCrop, setCameraOpen])

    // Rendered and focused inside the tap itself: a phone opens its keyboard
    // only for a focus that comes straight from the finger.
    const open = part => {
        if (step === 'photo' && part !== 'photo') {
            setCameraOpen(false)
            applyCrop()
        }
        flushSync(() => setStep(part))
        if (part === 'text') textRef.current?.focus()
        if (part === 'name') nameRef.current?.focus()
    }

    // the words are opened from the tap itself, so the keyboard comes up with them
    const leavePhoto = () => (stepAfter('photo', filled) === 'text' ? open('text') : goStep('name'))

    // a send without a required photo brings the guest to the photo step
    useEffect(() => {
        if (photoNudge && missingPhoto) setStep('photo')
    }, [photoNudge, missingPhoto])

    // tapping a button must not close the keyboard before the tap lands
    const hold = e => { if ([textRef.current, nameRef.current].includes(document.activeElement)) e.preventDefault() }

    // The page's own submit gets the tap's event, and is asked also when the photo
    // is missing: it raises the nudge. Going to the photo here covers a second tap.
    const tapSend = e => {
        const next = sendTap({ text, missingPhoto })
        if (next === 'text') return open('text')
        if (next === 'photo') goStep('photo')
        return onSubmit(e)
    }

    const addStarter = words => {
        const joined = `${text.trim() ? `${text.trim()} ` : ''}${words}`
        setText(joined.slice(0, maxChars))
    }

    const ask = formCopy?.blessingLabel || (who ? t('bookAskFor', { name: who }) : t('bookAsk'))
    const labels = { text: t('bookToolText'), photo: t('bookToolPhoto'), name: t('bookToolName') }
    const sendLabel = send.label === 'bookSend' ? formCopy?.momentSubmit || t('bookSend') : t(send.label)

    return (
        <div
            ref={rootRef}
            dir={dir}
            className={[css.root, heeboDisplay.className, stand?.compact ? css.compact : '', stand && !stand.compact && view.height < 740 ? css.short : '', moves ? css.moves : ''].join(' ')}
            style={{ '--bw-book': frankRuhl.style.fontFamily, height: view.height || undefined, top: view.top }}
        >
            <GlassBackdrop width={view.width} height={view.height} ledge={stand?.ledge || 0} stands={stand?.side || 0} head={room.head} word={who} />

            <div className={css.scroll}>
                <div className={css.screen}>
                    <header ref={headRef} className={`${css.head} ${hasGreeting ? css.greeted : ''}`}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src='/brand/logo-on-dark.png' alt='Wedding Tales' />
                        <h1>{t('bookTitle')}</h1>
                        {formCopy?.momentSubtitle && <p>{formCopy.momentSubtitle}</p>}
                        {twinsPicker && <div className={css.twins}>{twinsPicker}</div>}
                    </header>

                    <div
                        role='button'
                        tabIndex={0}
                        aria-label={t('bookHint')}
                        className={css.page}
                        style={stand ? { width: stand.side, height: stand.side, top: stand.ledge - stand.side + 5 } : { opacity: 0 }}
                        onClick={() => open(nextToFill(filled))}
                        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(nextToFill(filled)) } }}
                    >
                        <div className={css.sheet}>
                            {stand && (
                                <div className={css.drawn} style={{ width: DRAWN, height: DRAWN, transform: `scale(${stand.side / DRAWN})` }}>
                                    <PageBoundary fallback={<PlainPage entry={entry} />}>
                                        <Suspense fallback={<PlainPage entry={entry} />}>
                                            <BookSheet entry={entry} bookDoc={bookDoc} locale={locale} size={DRAWN} />
                                        </Suspense>
                                    </PageBoundary>
                                </div>
                            )}
                        </div>
                        {!filled.text && !filled.photo && !filled.name && (
                            <div className={css.empty}>
                                <Icon name='text' />
                                <span>{t('bookEmptyPage')}</span>
                            </div>
                        )}
                    </div>

                    <section className={css.glass} style={{ height: room.sheet > 2 ? room.sheet : undefined }}>
                        <div ref={innerRef} className={css.inner}>
                            <div className={css.steps} role='tablist'>
                                <span className={css.pill} style={{ transform: `translateX(${(dir === 'rtl' ? -1 : 1) * STEPS.indexOf(step) * 100}%)` }} />
                                {STEPS.map(part => (
                                    <button key={part} type='button' role='tab' aria-selected={step === part} onPointerDown={hold} onClick={() => goStep(part)}>
                                        {filled[part] && step !== part && <em aria-hidden='true'>✓</em>}
                                        {labels[part]}
                                    </button>
                                ))}
                            </div>

                            <div key={step} className={`${css.panel} ${back ? css.fromBack : ''}`} role='tabpanel'>
                                {step === 'text' && (
                                    <>
                                        <h2>{ask}</h2>
                                        <div className={css.field}>
                                            <textarea
                                                ref={textRef}
                                                value={text}
                                                maxLength={maxChars}
                                                placeholder={formCopy?.blessingPlaceholder || t('bookTextPlaceholder')}
                                                aria-label={ask}
                                                onChange={e => setText(e.target.value)}
                                            />
                                            <span title={t('bookCharsLeft', { count: charactersLeft(text, maxChars) })}>{charactersLeft(text, maxChars)}</span>
                                        </div>
                                        <div className={css.chips}>
                                            {t('bookStarters').split('|').map(words => (
                                                <button key={words} type='button' onPointerDown={hold} onClick={() => addStarter(words)}>{words}</button>
                                            ))}
                                        </div>
                                        <button type='button' className={css.cta} disabled={!filled.text} onPointerDown={hold} onClick={() => goStep(stepAfter('text', filled))}>
                                            {filled.text ? t(filled.photo ? 'bookNext' : 'bookNextPhoto') : t('bookSendWrite')}
                                        </button>
                                    </>
                                )}

                                {step === 'photo' && (
                                    <>
                                        <h2>{photoUrl && !cameraOpen && !(isUpload && !wholePhoto) ? t('bookPhotoIn') : formCopy?.momentPhotoTitle || t('bookPhotoHeading')}</h2>
                                        {photoNudge && missingPhoto && <p role='alert' className={css.alert}>{t('photoRequiredNudge')}</p>}

                                        {cameraOpen && (
                                            <div className={css.view}>
                                                <video ref={liveVideoRef} autoPlay playsInline muted style={{ objectFit: wholePhoto ? 'contain' : 'cover', transform: cameraFacing === 'user' ? 'scaleX(-1)' : 'none' }} />
                                                <div className={css.shutter}>
                                                    <button type='button' className={css.round} aria-label={t('bookClose')} onClick={() => setCameraOpen(false)}>✕</button>
                                                    <button type='button' className={css.snap} aria-label={formCopy?.momentTakeNow || t('momentTakeNow')} onClick={takePhoto}><i /></button>
                                                    <button type='button' className={css.round} aria-label='↻' onClick={() => setCameraFacing(prev => (prev === 'user' ? 'environment' : 'user'))}>↻</button>
                                                </div>
                                            </div>
                                        )}

                                        {!cameraOpen && !photoUrl && (
                                            <>
                                                <div className={css.tiles}>
                                                    <button type='button' className={css.tile} onClick={() => setCameraOpen(true)}>
                                                        <Icon name='photo' />
                                                        {formCopy?.momentTakeNow || t('momentTakeNow')}
                                                    </button>
                                                    <label className={css.tile}>
                                                        <Icon name='gallery' />
                                                        {formCopy?.momentChooseGallery || t('momentChooseGallery')}
                                                        <input type='file' accept='image/*' onChange={e => { const file = e.target.files?.[0]; if (file) onPick(file); e.target.value = '' }} />
                                                    </label>
                                                </div>
                                                {photoRequired ? (
                                                    <p className={css.hint}>{t('momentPhotoRequired')}</p>
                                                ) : (
                                                    <button type='button' className={css.link} onClick={leavePhoto}>{t('bookSkipPhoto')}</button>
                                                )}
                                            </>
                                        )}

                                        {!cameraOpen && photoUrl && (
                                            <>
                                                {isUpload && !wholePhoto && (
                                                    <>
                                                        <div className={css.view}>
                                                            <Cropper image={photoUrl} crop={crop} zoom={zoom} aspect={4 / 3} onCropChange={setCrop} onZoomChange={setZoom} onCropComplete={(_, pixels) => setCroppedAreaPixels(pixels)} />
                                                        </div>
                                                        <p className={css.hint}>{t('bookCropHint')}</p>
                                                    </>
                                                )}
                                                <button type='button' className={css.cta} onClick={leavePhoto}>{filled.text ? t('bookNext') : t('bookNowWrite')}</button>
                                                <button type='button' className={css.link} onClick={onClearPhoto}>{t('replacePhoto')}</button>
                                            </>
                                        )}
                                    </>
                                )}

                                {step === 'name' && (
                                    <>
                                        <h2>{formCopy?.nameLabel || t('bookNameHeading')}</h2>
                                        <input
                                            ref={nameRef}
                                            type='text'
                                            autoComplete='name'
                                            maxLength={60}
                                            value={name}
                                            placeholder={formCopy?.namePlaceholder || t('bookNamePlaceholder')}
                                            aria-label={formCopy?.nameLabel || t('bookNameHeading')}
                                            onChange={e => setName(e.target.value)}
                                            onKeyDown={e => { if (e.key === 'Enter') e.target.blur() }}
                                        />
                                        <button
                                            type='button'
                                            className={`${css.cta} ${filled.text ? css.gold : ''}`}
                                            disabled={submitting}
                                            onPointerDown={hold}
                                            onClick={tapSend}
                                        >
                                            {filled.text && <Icon name='send' />}
                                            {sendLabel}
                                        </button>
                                        <p className={css.trust}>{formCopy?.momentSecurityNote || t('securityNote')}</p>
                                    </>
                                )}
                            </div>
                        </div>
                    </section>
                </div>

                {extra && <div className={css.extra}>{extra}</div>}
            </div>
        </div>
    )
}
