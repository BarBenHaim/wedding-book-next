'use client'
// The review of one lead, in the person window: where he stands, what matters, what stops him, what the
// system decided and why, the message that is planned, and what the owner can do about it. Every button
// calls PATCH /api/sales-agent/lead-review through the window's own `act` (which asks first, then reads the
// list again). The answer to a question goes in two steps: the first call only shows how the guidance would
// read, the second one stores it.

import { useState } from 'react'
import {
    NOTES, QUESTIONS, REVIEW_REFUSALS, panelModel, sendsLine,
} from '@/lib/salesAgent/leadReviewText'
import k from '../ui/kit.module.css'
import w from '../ui/windows.module.css'
import p from './people.module.css'

const REVIEW_URL = '/api/sales-agent/lead-review'

// The two steps of an answer. The first writes nothing: it brings back how the guidance would read. The
// second stores exactly the wording it is given, which the owner has seen and may have edited.
export async function askProposal(api, phone, text) {
    const result = await api(REVIEW_URL, { phone, action: 'answer', text }, 'PATCH')
    return typeof result?.proposal === 'string' ? result.proposal : text
}
export const storeGuidance = (act, phone, text) => act({ phone, action: 'answer', text, confirm: true }, null, REVIEW_URL, 'PATCH')

function Line({ title, children }) {
    if (!children) return null
    return <li><b>{title}</b><span>{children}</span></li>
}

function Answer({ phone, question, busy, act, api }) {
    const [answer, setAnswer] = useState('')
    const [proposal, setProposal] = useState(null)
    const [working, setWorking] = useState(false)
    const [note, setNote] = useState('')

    const propose = async () => {
        setWorking(true)
        setNote('')
        try {
            setProposal(await askProposal(api, phone, answer))
        } catch (error) {
            setNote(REVIEW_REFUSALS[error.message] || `לא הצלחנו להכין ניסוח: ${error.message}`)
        } finally {
            setWorking(false)
        }
    }
    const store = async () => {
        const done = await storeGuidance(act, phone, proposal)
        if (done) {
            setProposal(null)
            setAnswer('')
            setNote('נשמר כהנחיה לסקירות הבאות.')
        }
    }

    return (
        <div className={p.answer}>
            <h4>שאלה אליך</h4>
            <blockquote>{question}</blockquote>
            {proposal === null ? <>
                <textarea
                    aria-label='התשובה שלך לשאלה' rows={3} maxLength={300} value={answer} placeholder='למשל: לא ככה, כי...'
                    onChange={event => setAnswer(event.target.value)}
                />
                <div className={w.actions}>
                    <button type='button' className={k.quiet} disabled={busy || working || !answer.trim()} onClick={propose}>הצג את הניסוח</button>
                </div>
            </> : <>
                <p>כך זה יישמר כהנחיה לכל הסקירות הבאות. אפשר לערוך לפני השמירה.</p>
                <textarea aria-label='ניסוח ההנחיה לאישור' rows={4} maxLength={300} value={proposal} onChange={event => setProposal(event.target.value)} />
                <div className={w.actions}>
                    <button type='button' className={k.button} disabled={busy || !proposal.trim()} onClick={store}>שמור כהנחיה</button>
                    <button type='button' className={k.quiet} disabled={busy} onClick={() => setProposal(null)}>חזרה</button>
                </div>
            </>}
            {note && <p role='status'>{note}</p>}
        </div>
    )
}

export default function ReviewPanel({ row, busy, act, api }) {
    const review = row?.review
    const model = panelModel(review)
    const phone = row?.leadPhone
    if (!model || !phone) return null

    const call = (action, question, extra) => act({ phone, action, ...extra }, question, REVIEW_URL, 'PATCH')
    return (
        <div className={w.card}>
            <h3>סקירת הליד</h3>
            <p className={p.state} data-state={review.state} data-held={review.held || undefined}>{review.label}</p>
            <ul className={w.list}>
                <Line title='איפה הוא עומד'>{review.standing}</Line>
                <Line title='מה חשוב לו'>{review.matters}</Line>
                <Line title='מה עוצר'>{review.blocker}</Line>
                <Line title='החלטה'>{review.decision}</Line>
                <Line title='מתי'>{review.when}</Line>
                <Line title='למה'>{review.why}</Line>
            </ul>
            {review.notes.map(note => <p key={note} className={p.reviewNote}>{note}</p>)}
            {review.message && (
                <>
                    <h4>ההודעה המתוכננת</h4>
                    <blockquote className={p.planned}>{review.message}</blockquote>
                    {review.fallback && <p className={p.reviewNote}>{NOTES.fallback}</p>}
                </>
            )}
            <p>{sendsLine(review.sends)}</p>
            {review.held && <p>הליד אצלך: המערכת לא תתחיל אליו הודעה חדשה עד שתשחרר.</p>}

            <div className={w.actions}>
                {model.cancel && <button type='button' className={k.quiet} disabled={busy} onClick={() => call('cancel', QUESTIONS.cancel)}>אל תשלח</button>}
                {model.approve && <button type='button' className={k.button} disabled={busy} onClick={() => call('approve', review.when ? QUESTIONS.approveOn(review.when) : QUESTIONS.approve, { plannedAtMs: review.plannedAtMs })}>אשר ושלח</button>}
                {model.hold && <button type='button' className={k.quiet} disabled={busy} onClick={() => call('hold', QUESTIONS.hold)}>אני מטפל</button>}
                {model.release && <button type='button' className={k.quiet} disabled={busy} onClick={() => call('release', QUESTIONS.release)}>שחרר</button>}
            </div>
            <p className={p.warning}>{model.warning}</p>
            {model.answer && <Answer key={review.question} phone={phone} question={review.question} busy={busy} act={act} api={api} />}
        </div>
    )
}
