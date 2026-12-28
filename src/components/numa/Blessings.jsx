'use client'

// The blessings page of the manage link, for a Numa book: fixing words, photos, order, taking out and putting
// back. What it does is in app/manage/[token]/blessings/useBlessings.js, shared with the look every book has.

import { numaFont } from './font'
import { blessForTag } from '@/lib/twins'
import './app.css'

const turned = e => `rotate(${((((Number(e.photoRotation) || 0) % 360) + 360) % 360)}deg)`

export default function Blessings({ b, token }) {
    const {
        wedding, entries, editing, setEditing, busyId, confirmDelete, setConfirmDelete, trash, toast, orderState,
        fileInput, nudge, saveOrder, saveEdit, pickPhoto, onPhotoFile, restorePhoto, doDelete, undoDelete,
    } = b
    const count = entries.filter(e => e.kind !== 'blank').length
    const said = toast?.text
        || { dirty: 'שומרים את הסדר…', saving: 'שומרים את הסדר…', saved: 'הסדר נשמר' }[orderState]

    const place = (index) => (
        <span className='place'>
            <button type='button' className='round' aria-label='למעלה' disabled={index === 0} onClick={() => nudge(index, index - 1)}>↑</button>
            <b>{index + 1}</b>
            <button type='button' className='round' aria-label='למטה' disabled={index === entries.length - 1} onClick={() => nudge(index, index + 1)}>↓</button>
        </span>
    )

    return (
        <div className={`${numaFont.variable} numa-app`} dir='rtl'>
            <div className='app'>
                <div className='top'>
                    <a className='round' aria-label='לדף הספר' href={`/manage/${encodeURIComponent(token)}`}>→</a>
                </div>
                <div className='body'>
                    <h2>ברכות ותמונות.</h2>
                    <p className='lead'>מתקנים טעות, מחליפים תמונה, מורידים ברכה ומשנים את הסדר. ככה זה יודפס, וכל שינוי נשמר מיד.</p>
                    <div className='box total'>{count === 1 ? 'ברכה אחת בספר' : `${count} ברכות בספר`}</div>

                    <input ref={fileInput} type='file' accept='image/*' hidden onChange={e => onPhotoFile(e.target.files?.[0])} />

                    {trash.length > 0 && (
                        <div className='box gone'>
                            <h3>הוצאו מהספר</h3>
                            {trash.map(item => (
                                <div key={item.entry.id} className='goneRow'>
                                    <span><b>{item.entry.name || 'ברכה ללא שם'}</b> {item.entry.text}</span>
                                    <button type='button' disabled={busyId === item.entry.id} onClick={() => undoDelete(item)}>להחזיר</button>
                                </div>
                            ))}
                        </div>
                    )}

                    {entries.length === 0 && <div className='box'>עדיין אין ברכות בספר הזה.</div>}

                    {entries.map((entry, index) => {
                        if (entry.kind === 'blank') {
                            return <div key={entry.id} className='box card blank'><span>עמוד עיצוב שהוספנו לספר</span>{place(index)}</div>
                        }
                        const busy = busyId === entry.id
                        const open = editing?.id === entry.id
                        const tag = blessForTag(wedding, entry.blessFor)
                        return (
                            <article key={entry.id} className='box card'>
                                <div className='main'>
                                    {entry.imageUrl && (
                                        <span className='shot'>
                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                            <img src={entry.imageUrl} alt='' loading='lazy' style={{ objectPosition: entry.photoPosition || 'center', transform: turned(entry) }} />
                                        </span>
                                    )}
                                    {open ? (
                                        <div className='edit'>
                                            <input className='pill' aria-label='שם' value={editing.name} onChange={e => setEditing(v => ({ ...v, name: e.target.value }))} />
                                            <textarea className='area' aria-label='הברכה' rows={6} value={editing.text} onChange={e => setEditing(v => ({ ...v, text: e.target.value }))} />
                                        </div>
                                    ) : (
                                        <div className='words'>
                                            <h3>{entry.name || 'ברכה ללא שם'}{tag && <em>{tag}</em>}</h3>
                                            <p style={entry.preserveLineBreaks ? { whiteSpace: 'pre-line' } : undefined}>{entry.text || 'בלי מילים, רק תמונה'}</p>
                                        </div>
                                    )}
                                </div>
                                {open ? (
                                    <div className='acts'>
                                        <button type='button' className='on' disabled={busy} onClick={saveEdit}>{busy ? 'שומרים…' : 'לשמור'}</button>
                                        <button type='button' disabled={busy} onClick={() => setEditing(null)}>ביטול</button>
                                    </div>
                                ) : confirmDelete === entry.id ? (
                                    <div className='acts'>
                                        <span>להוריד את הברכה מהספר?</span>
                                        <button type='button' className='danger' disabled={busy} onClick={() => doDelete(entry)}>כן, להוריד</button>
                                        <button type='button' onClick={() => setConfirmDelete(null)}>לא</button>
                                    </div>
                                ) : (
                                    <div className='acts'>
                                        <button type='button' disabled={busy} onClick={() => { setConfirmDelete(null); setEditing({ id: entry.id, name: entry.name, text: entry.text }) }}>לתקן</button>
                                        <button type='button' disabled={busy} onClick={() => pickPhoto(entry.id)}>{busy ? 'רגע…' : entry.imageUrl ? 'להחליף תמונה' : 'להוסיף תמונה'}</button>
                                        {entry.photoReplaced && <button type='button' disabled={busy} onClick={() => restorePhoto(entry)}>{entry.guestHadPhoto ? 'התמונה המקורית' : 'להסיר את התמונה'}</button>}
                                        <button type='button' disabled={busy} onClick={() => { setEditing(null); setConfirmDelete(entry.id) }}>להוריד</button>
                                        {place(index)}
                                    </div>
                                )}
                            </article>
                        )
                    })}

                    {orderState === 'failed' && <p className='problem' role='alert'>הסדר לא נשמר. <button type='button' className='retry' onClick={saveOrder}>לנסות שוב</button></p>}
                </div>
            </div>
            <div className={`toast ${said ? 'on' : ''}`} role='status'>{said}</div>
        </div>
    )
}
