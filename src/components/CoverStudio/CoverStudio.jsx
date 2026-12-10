'use client'

// Choosing a cover: one photo, then one of the looks of /start (lib/coverLooks) and its colour, with
// the name as the only writing. Until a photo is chosen the window shows the cover the book has.
// Nothing is saved until the button is pressed, and the cover that was there can be put back.
//
// onSave(design, pick) saves; `pick` is { look, tone, name, art, front } for a saver that builds the
// design itself. onUndo, when given, puts the earlier cover back instead of onSave.

import { useEffect, useRef, useState } from 'react'
import BookCoverTemplate from '@/components/BookCoverTemplate/BookCoverTemplate'
import GlassBackdrop from '@/components/GlassStage/GlassBackdrop'
import useGlassStage from '@/components/GlassStage/useGlassStage'
import useCoverLook from '@/app/start/useCoverLook'
import { heeboDisplay } from '@/app/fonts'
import { readPhoto } from '@/lib/coverBake'
import { DEFAULT_TONE, LOOKS, TONES, coverBack, lookCover, looksFor, wearCover } from '@/lib/coverLooks'
import { lookNames } from '@/lib/ownerLook'
import { uploadEventImage } from '@/lib/uploadEventImage'
import css from './CoverStudio.module.css'

const CHOICES = looksFor(true)

export default function CoverStudio({ weddingId, wedding, design, onSave, onUndo, onClose, upload = uploadEventImage }) {
    const type = wedding?.eventType || 'wedding'
    const [name, setName] = useState(() => (design?.coverNameStyle && design.coverTitle) || lookNames(wedding))
    const [look, setLook] = useState(design?.coverLook || null)
    const [tone, setTone] = useState(() => (TONES[design?.coverTone] ? design.coverTone : DEFAULT_TONE[type] || 'night'))
    const [photo, setPhoto] = useState(null) // the chosen picture, as a canvas
    const [small, setSmall] = useState('') // the same, tiny, for its button
    const [reading, setReading] = useState(false)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState('')
    const [saved, setSaved] = useState(null) // { before } after a save

    const chosen = CHOICES.includes(look) ? look : CHOICES[0]
    const baked = useCoverLook({ photo, style: photo ? chosen : null, tone })

    // while a new picture is being painted the one before stays up, with its own places for the name
    const preview = baked.painted
        ? wearCover(design, lookCover({ ...baked.painted, name: name.trim(), withPhoto: true }))
        : design

    const [sceneRef, scene] = useGlassStage()
    const roomRef = useRef(null)
    const [side, setSide] = useState(0)
    useEffect(() => {
        const room = roomRef.current
        if (!room) return undefined
        const fit = () => setSide(Math.floor(Math.max(160, Math.min(room.clientWidth - 40, room.clientHeight - 72, 620))))
        fit()
        const watch = new ResizeObserver(fit)
        watch.observe(room)
        return () => watch.disconnect()
    }, [])

    useEffect(() => {
        const onKey = e => { if (e.key === 'Escape' && !saving) onClose() }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    }, [onClose, saving])

    const drag = useRef(null)
    const startDrag = e => {
        if (!photo) return
        e.currentTarget.setPointerCapture?.(e.pointerId)
        drag.current = { x: e.clientX, y: e.clientY }
    }
    const onDrag = e => {
        if (!drag.current) return
        baked.move((e.clientX - drag.current.x) / side, (e.clientY - drag.current.y) / side)
        drag.current = { x: e.clientX, y: e.clientY }
    }
    const endDrag = () => { drag.current = null }

    const touched = () => { setSaved(null); setError('') }

    async function onFile(e) {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (!file) return
        touched()
        setReading(true)
        try {
            const canvas = await readPhoto(file)
            const tiny = document.createElement('canvas')
            tiny.width = tiny.height = 96
            const k = 96 / Math.min(canvas.width, canvas.height)
            tiny.getContext('2d').drawImage(canvas, (96 - canvas.width * k) / 2, 0, canvas.width * k, canvas.height * k)
            baked.recentre()
            setPhoto(canvas)
            setSmall(tiny.toDataURL('image/jpeg', 0.8))
            setLook(CHOICES[0])
        } catch {
            setError('לא הצלחנו לקרוא את התמונה. נסו תמונה אחרת.')
        } finally {
            setReading(false)
        }
    }

    function removePhoto() {
        touched()
        setPhoto(null)
        setSmall('')
        setLook(null)
    }

    async function send(kind, dataUrl) {
        const blob = await (await fetch(dataUrl)).blob()
        // a new name every time: a picture of an event is never written over, and the old cover stays whole
        const filename = `${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`
        return upload({ weddingId, filename, blob, contentType: 'image/jpeg' })
    }

    async function save() {
        if (saving) return
        setSaving(true)
        setError('')
        try {
            const full = await baked.paint()
            const art = await send('cover-look', full.art)
            const front = full.front ? await send('cover-front', full.front) : null
            const pick = { look: chosen, tone, name: name.trim(), art, front }
            await onSave(wearCover(design, lookCover({ ...pick, withPhoto: true })), pick)
            setSaved({ before: design })
        } catch (e) {
            console.error('[cover] save failed', e)
            setError('הכריכה לא נשמרה. בדקו את החיבור ונסו שוב.')
        } finally {
            setSaving(false)
        }
    }

    async function putBack() {
        setSaving(true)
        setError('')
        try {
            await (onUndo ? onUndo() : onSave(coverBack(saved.before)))
            setSaved(null)
            onClose()
        } catch (e) {
            console.error('[cover] undo failed', e)
            setError('לא הצלחנו להחזיר. נסו שוב.')
        } finally {
            setSaving(false)
        }
    }

    return (
        <div className={`${heeboDisplay.className} ${css.wrap}`} dir='rtl' role='dialog' aria-modal='true' aria-label='בחירת כריכה'>
            <div className={css.stage} ref={sceneRef}>
                {/* no giant name behind: the cover above it already says it */}
                <GlassBackdrop {...scene} head={64} word='' className={css.backdrop} />
                <button type='button' className={css.close} onClick={onClose} disabled={saving} aria-label='סגירה'>✕</button>
                <div className={css.room} ref={roomRef}>
                    {side > 0 && (
                        <div
                            data-glass-stand
                            className={`${css.book} ${photo ? css.canDrag : ''}`}
                            style={{ width: side, height: side }}
                            onPointerDown={startDrag}
                            onPointerMove={onDrag}
                            onPointerUp={endDrag}
                            onPointerCancel={endDrag}
                        >
                            <BookCoverTemplate wedding={wedding} styleSettings={preview} scaledWidth={side} scaledHeight={side} />
                        </div>
                    )}
                </div>
            </div>

            <div className={css.panel}>
                <div className={css.scroll}>
                    <div className={css.head}>
                        <h2>בחירת כריכה</h2>
                        {photo && <span aria-live='polite'>{LOOKS[chosen].label}</span>}
                    </div>

                    {!photo ? (
                        <>
                            <label className={css.upload} aria-busy={reading}>
                                <i aria-hidden='true'>{reading ? '…' : '+'}</i>
                                להעלות תמונה
                                <input type='file' accept='image/*' onChange={onFile} disabled={reading} />
                            </label>
                            <p className={css.note}>אחרי שמעלים תמונה בוחרים עיצוב וצבע</p>
                        </>
                    ) : (
                        <>
                            <div className={css.tiles} role='group' aria-label='עיצוב הכריכה'>
                                <button type='button' className={`${css.tile} ${css.photoOn}`} onClick={removePhoto} aria-label='הסרת התמונה' style={{ backgroundImage: `url(${small})` }}>
                                    <i aria-hidden='true'>✕</i>
                                </button>
                                {CHOICES.map(c => (
                                    <button
                                        type='button'
                                        key={c}
                                        className={css.tile}
                                        aria-pressed={chosen === c}
                                        aria-label={LOOKS[c].label}
                                        title={LOOKS[c].label}
                                        style={baked.thumbs[c] ? { backgroundImage: `url(${baked.thumbs[c]})` } : undefined}
                                        onClick={() => { touched(); setLook(c) }}
                                    />
                                ))}
                            </div>

                            <div className={css.tones} role='group' aria-label='צבע הכריכה'>
                                {Object.keys(TONES).map(t => (
                                    <button
                                        type='button'
                                        key={t}
                                        aria-pressed={tone === t}
                                        aria-label={TONES[t].label}
                                        style={{ background: TONES[t].base }}
                                        onClick={() => { touched(); setTone(t) }}
                                    />
                                ))}
                            </div>

                            <label className={css.name}>
                                <span>השם על הכריכה</span>
                                <input value={name} maxLength={40} onChange={e => { touched(); setName(e.target.value) }} />
                            </label>
                            <p className={css.note}>{!name.trim() ? 'כתבו שם כדי לשמור' : 'אפשר לגרור את התמונה על הספר כדי למקם אותה'}</p>
                        </>
                    )}
                </div>

                <div className={css.foot}>
                    {error && <p className={css.error} role='alert'>{error}</p>}
                    {saved ? (
                        <>
                            <p className={css.done} role='status'>הכריכה נשמרה</p>
                            <button type='button' className={css.save} onClick={onClose}>סגירה</button>
                            <button type='button' className={css.undo} onClick={putBack} disabled={saving}>{onUndo ? 'להחזיר את הכריכה המקורית' : 'להחזיר את הכריכה הקודמת'}</button>
                        </>
                    ) : photo && (
                        <button type='button' className={css.save} onClick={save} disabled={saving || reading || !name.trim() || !baked.painted}>
                            {saving ? 'שומרים…' : 'לשמור את הכריכה'}
                        </button>
                    )}
                </div>
            </div>
        </div>
    )
}
