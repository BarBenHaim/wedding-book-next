'use client'

// "הכן ספר להדפסה": one window on the event screen. Pick the kind of album
// (hard chromo, soft chromo, flat), its size and its page count, and the
// window renders every page at the supplier's exact size and hands back one
// ZIP of PDFs: the cover as one flat page with the spine marked (cover.pdf),
// and the pages or the spreads in one PDF, a PDF page each (interior.pdf).
// The measures come from lib/printSpecs.js, copied from the supplier's sheets.
//
// The render pipeline is the one the Picabook exporter proved
// (admin/wedding/[id]/picabook-export): a hidden stage, html2canvas, and the
// same page layout (lib/picabookLayout) and cover wrap (lib/picabookCover),
// each now taking the printer's own numbers.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { motion, useReducedMotion } from 'framer-motion'
import { doc, getDoc } from 'firebase/firestore'
import { getIdToken } from 'firebase/auth'
import { auth, db } from '@/lib/firebaseClient'
import { getEntries } from '@/lib/classifyMedia'
import BookPageTemplate from '@/components/BookPageTemplate/BookPageTemplate'
import BookCoverTemplate from '@/components/BookCoverTemplate/BookCoverTemplate'
import BookBackCoverTemplate from '@/components/BookBackCoverTemplate/BookBackCoverTemplate'
import defaultStyle, { withNoCropOverride } from '@/app/wedding/[weddingId]/viewer/defaultStyle'
import { applyPresetClean } from '@/lib/bookDesignSchema'
import { expandBookPages } from '@/lib/bookPages'
import { picabookLayout } from '@/lib/picabookLayout'
import { buildCoverWrap } from '@/lib/picabookCover'
import { measureAspect } from '@/lib/useImageAspect'
import { spreadsOf } from '@/lib/printSpreads'
import { buildPdf, measureJpeg } from '@/lib/printPdf'
import { MAX_COPIES, MAX_ITEMS, barcodeBox, markBox, markText } from '@/lib/printMark'
import { bookLengthOf, choosePrintDefaults, printChecks, printVerdict, readPrintPrefs, savePrintPrefs } from '@/lib/printPlan'
import {
    BOOK_TYPES, PAGE_MIN, PAGE_STEP, SUPPLIER, maxPagesFor, printSpec, sizeLabel, sizesFor, typeById,
} from '@/lib/printSpecs'
import {
    AlertTriangle, CheckCircle2, Check, Copy, Download, FileArchive, Info, Loader2, Minus, Plus, Printer, Send, X,
} from 'lucide-react'
import BookTypeArt, { CoverDiagram } from './BookTypeArt'

const JPEG_QUALITY = 0.95
const GOLD_GRADIENT = 'linear-gradient(180deg, #d3b46a 0%, #b8893d 100%)'
const SERIF = "var(--serif), 'Frank Ruhl Libre', 'Noto Serif Hebrew', serif"

const UNITS = [
    { id: 'spreads', label: 'כפולות', hint: 'שני עמודי ספר בעמוד PDF אחד, כמו שהספר נפתח' },
    { id: 'pages', label: 'עמודים בודדים', hint: 'עמוד PDF אחד לכל עמוד בספר' },
]

const nextFrame = () => new Promise(resolve => setTimeout(resolve, 0))
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

function canvasBlob(canvas, quality = JPEG_QUALITY) {
    return new Promise((resolve, reject) => {
        canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('לא הצלחתי ליצור תמונה'))), 'image/jpeg', quality)
    })
}

// Pictures into one PDF file (lib/printPdf): a PDF page per picture, as large as the printed piece.
// The pixel size written for each picture is read from the JPEG itself.
async function pdfBlob(pages, title) {
    const sized = await Promise.all(pages.map(async page => ({ ...page, ...(await measureJpeg(page.data)) })))
    return new Blob(buildPdf(sized, { title }).parts, { type: 'application/pdf' })
}

// The supplier's mark (lib/printMark) drawn small and dark on a light strip, its lower right corner at box.
function drawMark(ctx, text, box) {
    ctx.save()
    ctx.font = `600 ${box.fontPx}px Arial, sans-serif`
    ctx.direction = 'ltr'
    ctx.textAlign = 'right'
    ctx.textBaseline = 'alphabetic'
    const width = ctx.measureText(text).width
    const pad = Math.round(box.fontPx * 0.35)
    ctx.fillStyle = 'rgba(255,255,255,0.92)'
    ctx.fillRect(box.right - width - pad, box.bottom - box.fontPx - pad, width + pad * 2, box.fontPx + pad * 2)
    ctx.fillStyle = '#111111'
    ctx.fillText(text, box.right, box.bottom)
    ctx.restore()
}

// The same text as a Code 128, black on white, above it (the cover only).
function drawBarcode(ctx, text, box) {
    const code = barcodeBox(box, text)
    if (!code) return
    ctx.save()
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(code.x, code.y, code.width, code.height)
    ctx.fillStyle = '#000000'
    for (const bar of code.bars) ctx.fillRect(bar.x, code.y, bar.width, code.height)
    ctx.restore()
}

// A JPEG with the mark drawn on it, as a new JPEG (the last page of the pages file).
async function stampedJpeg(blob, text, boxFor) {
    const bitmap = await createImageBitmap(blob)
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const ctx = canvas.getContext('2d')
    ctx.drawImage(bitmap, 0, 0)
    const box = boxFor(bitmap.width, bitmap.height)
    if (box) drawMark(ctx, text, box)
    return canvasBlob(canvas)
}

// The ZIP goes to Storage by a signed address from /api/admin/print-send (same
// way the sales media is uploaded). XHR, because fetch cannot report progress.
function putFile(url, blob, contentType, onProgress) {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest()
        xhr.open('PUT', url)
        xhr.setRequestHeader('Content-Type', contentType)
        xhr.upload.onprogress = e => { if (e.lengthComputable) onProgress(e.loaded / e.total) }
        xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`ההעלאה נכשלה (${xhr.status})`)))
        xhr.onerror = () => reject(new Error('ההעלאה נכשלה. בדוק את החיבור לאינטרנט ונסה שוב'))
        xhr.send(blob)
    })
}

async function callPrintSend(payload) {
    const token = await getIdToken(auth.currentUser)
    const res = await fetch('/api/admin/print-send', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || `שגיאה ${res.status}`)
    return data
}

// Gmail's compose window of the owner's own account, the printer's address,
// subject and text already in it. He only presses send.
function composeUrl({ owner, to, subject, text }) {
    return `https://mail.google.com/mail/?authuser=${encodeURIComponent(owner)}&view=cm&fs=1&to=${encodeURIComponent(to)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`
}

// A captured cover turned into pixels at exactly the face's size (fill, cut the overflow evenly).
async function faceData(blob, width, height) {
    const bitmap = await createImageBitmap(blob)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    const scale = Math.max(width / bitmap.width, height / bitmap.height)
    const w = bitmap.width * scale
    const h = bitmap.height * scale
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, (width - w) / 2, (height - h) / 2, w, h)
    return ctx.getImageData(0, 0, width, height)
}

// The cover with its guide lines drawn on, for the eyes only: where it folds,
// where the spine goes, where the two faces are.
async function guidesBlob(wrap, spec) {
    const { geometry: g, foldPx, spineBox } = spec
    const k = 0.4
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(wrap.width * k)
    canvas.height = Math.round(wrap.height * k)
    const ctx = canvas.getContext('2d')
    const full = document.createElement('canvas')
    full.width = wrap.width
    full.height = wrap.height
    full.getContext('2d').putImageData(new ImageData(wrap.data, wrap.width, wrap.height), 0, 0)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(full, 0, 0, canvas.width, canvas.height)

    const px = v => v * k
    const dashed = (color, width = 3) => { ctx.setLineDash([14, 9]); ctx.strokeStyle = color; ctx.lineWidth = width }
    if (spec.type.id !== 'soft') {
        dashed('#00e5ff')
        ctx.strokeRect(px(foldPx), px(foldPx), px(g.width - foldPx * 2), px(g.height - foldPx * 2))
    }
    dashed('#ffd54a')
    ctx.strokeRect(px(g.leftX), px(g.face.top), px(g.face.width), px(g.face.height))
    ctx.strokeRect(px(g.rightX), px(g.face.top), px(g.face.width), px(g.face.height))
    ctx.setLineDash([])
    ctx.fillStyle = 'rgba(255, 70, 70, 0.28)'
    ctx.fillRect(px(g.spine.x), 0, px(g.spine.width), canvas.height)
    if (spineBox) {
        ctx.fillStyle = 'rgba(255, 70, 70, 0.55)'
        ctx.fillRect(px(spineBox.x), 0, px(spineBox.width), canvas.height)
    }
    ctx.fillStyle = '#fff'
    ctx.font = '700 44px Heebo, Assistant, sans-serif'
    ctx.textAlign = 'left'
    ctx.direction = 'rtl'
    ctx.shadowColor = 'rgba(0,0,0,.8)'
    ctx.shadowBlur = 8
    ctx.fillText('קווי הדרכה בלבד, לא להדפסה', 24, 60)
    ctx.fillText(spec.spineMm ? `שדרה ${spec.spineMm} מ"מ` : 'שדרה: לא מוגדרת לעמודים האלה', 24, 116)
    return canvasBlob(canvas, 0.85)
}

function readmeText({ spec, title, albumName, unit, pageCount, layout, spreads, includeCover, entryCount }) {
    const [pw, ph] = spec.cm.page
    const [sw, sh] = spec.cm.spread
    const [cw, ch] = spec.cm.cover
    const decorative = layout.pages.map((page, i) => (page._divider ? i + 1 : 0)).filter(Boolean)
    return [
        'Wedding Tales: print files',
        `אירוע: ${title}`,
        `שם מוצע: ${albumName}`,
        `הוכן: ${new Date().toISOString()}`,
        `ספק: ${SUPPLIER.name}`,
        '',
        `סוג: ${spec.type.label} (${spec.type.tagline})`,
        `גודל הספר: ${spec.cm.book[0]}×${spec.cm.book[1]} ס"מ · ${pageCount} עמודים`,
        `עובי שדרה: ${spec.spineMm ? `${spec.spineMm} מ"מ` : 'לא ידוע (יותר מהמקסימום של הסוג)'}`,
        '',
        includeCover
            ? `כריכה: cover.pdf = עמוד אחד, ${cw}×${ch} ס"מ (${spec.px.cover.width}×${spec.px.cover.height} px), פנים וגב מוכנים בעמוד אחד עם שדרה במרכז. cover_guides.pdf הוא אותה כריכה עם קווי הדרכה לעיניים בלבד, לא להדפסה: תכלת = קפל על הקרטון, צהוב = גבול הפנים, אדום = השדרה.`
            : 'כריכה: לא נכללה.',
        spec.type.foldNote ? `קפל: ${spec.type.foldNote}.` : '',
        '',
        unit === 'spreads'
            ? `פנים: interior.pdf = ${spreads.length} עמודי PDF, כל אחד כפולה, ${sw}×${sh} ס"מ (${spec.px.spread.width}×${spec.px.spread.height} px). הכפולה הראשונה והאחרונה עם חצי ריק (הצד הפנימי של הכריכה).`
            : `פנים: interior.pdf = ${pageCount} עמודי PDF, כל אחד עמוד אחד בספר לפי הסדר, ${pw}×${ph} ס"מ כולל גלישה (${spec.px.page.width}×${spec.px.page.height} px).`,
        `פורמט: PDF, גודל העמוד בדיוק כגודל ההדפסה, התמונות בתוכו ב-300 DPI (JPG באיכות ${JPEG_QUALITY * 100}%, בלי דחיסה נוספת). הגלישה כלולה בגודל מהטבלה של הספק.`,
        '',
        `ברכות בספר: ${entryCount} · עמודי קישוט: ${decorative.join(', ') || 'אין'} (${layout.added} נוספו להגיע למספר עמודים בקפיצות של ${PAGE_STEP})`,
        '',
        'הערה: גודל הקנבס של הכריכה לקוח כפי שהוא מהטבלה. לא ידוע אם הספק מרכז בעצמו את השדרה, אז כדאי לשלוח אליו קובץ כריכה אחד לאישור לפני שמזמינים.',
    ].filter(line => line !== '').join('\n')
}

const LEVEL_LOOK = {
    block: { color: '#b32424', bg: '#fff5f5', border: '#ffcdcd', Icon: AlertTriangle },
    warn: { color: '#8a5a12', bg: '#fff8e6', border: '#f0d899', Icon: AlertTriangle },
    info: { color: '#5b4a2e', bg: '#f7f1e3', border: '#e7dcc0', Icon: Info },
}

// What the window found out about this book, before anything is downloaded.
function ReadyBanner({ verdict, checks, blessings, pageCount, startNote }) {
    const ok = verdict === 'ready'
    const head = ok
        ? `הספר מוכן להדפסה: ${blessings} ברכות, ${pageCount} עמודים.`
        : verdict === 'blocked'
            ? 'יש דבר שעוצר את ההכנה:'
            : `${blessings} ברכות, ${pageCount} עמודים. כמה דברים לבדוק לפני שמדפיסים:`
    const tone = ok ? { color: '#2f5a22', bg: '#f1f8ec', border: '#cfe3c2' } : verdict === 'blocked' ? LEVEL_LOOK.block : LEVEL_LOOK.warn
    return (
        <div role='status' className='rounded-2xl px-4 py-3 space-y-2' style={{ background: tone.bg, border: `1px solid ${tone.border}`, color: tone.color }}>
            <p className='flex items-center gap-2 text-[13.5px] font-bold'>
                {ok ? <CheckCircle2 size={17} /> : <AlertTriangle size={17} />}
                {head}
            </p>
            {startNote && <p className='text-[12.5px] text-[#5b4a2e]'>{startNote}</p>}
            {checks.length > 0 && (
                <ul className='space-y-1.5'>
                    {checks.map(c => {
                        const look = LEVEL_LOOK[c.level]
                        return (
                            <li key={c.code} className='flex items-start gap-2 text-[12.5px] leading-relaxed' style={{ color: look.color }}>
                                <look.Icon size={14} className='mt-0.5 flex-shrink-0' />
                                <span>{c.text}</span>
                            </li>
                        )
                    })}
                </ul>
            )}
        </div>
    )
}

// Who sends the mail to the printer: the system (automatic, from the Wedding
// Tales address) or the owner (Gmail opens with the message filled in, he presses send).
// The second is for when the first lands in the printer's junk folder.
function SenderToggle({ value, onChange, disabled, owner }) {
    const options = [
        { id: 'system', label: 'אוטומטי', hint: 'נשלח מהמערכת (wedtales4u@gmail.com)' },
        { id: 'me', label: 'הודעה להעתקה', hint: `מכין הודעה עם קישור: להעתיק למייל חדש, או לפתוח בג'ימייל${owner ? ` של ${owner}` : ''}` },
    ]
    return (
        <span className='inline-flex items-center gap-2 text-[12px] text-[#7a6a52]'>
            <span>שליחה:</span>
            <span role='radiogroup' aria-label='מי שולח את המייל' className='inline-flex rounded-lg overflow-hidden' style={{ border: '1px solid #e1cd96' }}>
                {options.map(o => (
                    <button
                        key={o.id}
                        type='button'
                        role='radio'
                        aria-checked={value === o.id}
                        title={o.hint}
                        disabled={disabled}
                        onClick={() => onChange(o.id)}
                        className='px-3 h-8 text-[12px] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-[#aa8840] disabled:opacity-50'
                        style={{ background: value === o.id ? 'linear-gradient(180deg, #fffaf0 0%, #f9efd6 100%)' : '#fff', color: value === o.id ? '#2a1f10' : '#7a6a52' }}
                    >
                        {o.label}
                    </button>
                ))}
            </span>
        </span>
    )
}

const SMALL_BUTTON = 'inline-flex items-center gap-1.5 px-3 h-9 rounded-lg text-[12.5px] font-semibold text-[#7a5a1c] hover:bg-[#f6efdc] outline-none focus-visible:ring-2 focus-visible:ring-[#aa8840]'

function CopyButton({ value, label, doneLabel, promptLabel }) {
    const [done, setDone] = useState(false)
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(value)
            setDone(true)
            setTimeout(() => setDone(false), 2500)
        } catch {
            window.prompt(promptLabel, value)
        }
    }
    return (
        <button type='button' onClick={copy} className={SMALL_BUTTON} style={{ border: '1px solid #e1cd96' }}>
            {done ? <Check size={13} /> : <Copy size={13} />} {done ? doneLabel : label}
        </button>
    )
}

// Packages of this event that are already uploaded and still have a working
// link: the finished message to copy (or open in Gmail), without building again.
function SentPackages({ data }) {
    if (!data?.items?.length) return null
    const when = iso => (iso ? new Date(iso).toLocaleString('he-IL', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : '')
    return (
        <section className='rounded-2xl px-4 py-3 space-y-3' style={{ background: '#fff', border: '1px solid #e7d6a6' }} aria-label='חבילות שכבר הועלו'>
            <div>
                <h3 className='text-[14px] font-bold text-[#2a1f10]'>כבר הועלו לשליחה</h3>
                <p className='text-[11.5px] text-[#a89378]'>אפשר להעתיק את ההודעה והקישור שוב, בלי להכין את הספר מחדש.</p>
            </div>
            <ul className='space-y-3'>
                {data.items.map(item => (
                    <li key={item.id} className='space-y-1.5'>
                        <p className='text-[13px] font-bold text-[#2a1f10]'>{item.title}</p>
                        <p className='text-[11.5px] text-[#7a6a52]'>
                            הועלה {when(item.sentAt)} · {(item.bytes / (1024 * 1024)).toFixed(0)} MB · {item.downloads ? `נפתח ${item.downloads} ${item.downloads === 1 ? 'פעם' : 'פעמים'}` : 'עוד לא נפתח'} · תקף עד {new Date(item.expiresAt).toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric' })}
                        </p>
                        <div className='flex flex-wrap gap-2'>
                            <a href={composeUrl({ owner: data.owner, to: data.to, subject: item.subject, text: item.text })} target='_blank' rel='noopener noreferrer' className={SMALL_BUTTON} style={{ border: '1px solid #e1cd96' }}>
                                <Send size={13} /> פתח בג&apos;ימייל
                            </a>
                            <CopyButton value={item.text} label='העתק הודעה' doneLabel='ההודעה הועתקה' promptLabel='העתק את ההודעה:' />
                            <CopyButton value={item.subject} label='העתק נושא' doneLabel='הנושא הועתק' promptLabel='העתק את הנושא:' />
                            <CopyButton value={item.link} label='העתק קישור' doneLabel='הקישור הועתק' promptLabel='העתק את הקישור:' />
                        </div>
                    </li>
                ))}
            </ul>
        </section>
    )
}

function Section({ title, hint, children }) {
    return (
        <section className='space-y-2.5'>
            <div className='flex items-baseline gap-2'>
                <h3 className='text-[14px] font-bold text-[#2a1f10]'>{title}</h3>
                {hint && <span className='text-[11.5px] text-[#a89378]'>{hint}</span>}
            </div>
            {children}
        </section>
    )
}

function Choice({ selected, onClick, disabled, children, className = '' }) {
    return (
        <button
            type='button'
            onClick={onClick}
            disabled={disabled}
            aria-pressed={selected}
            className={`relative text-right transition-[box-shadow,background-color,border-color,transform] duration-150 outline-none focus-visible:ring-2 focus-visible:ring-[#aa8840] focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed ${className}`}
            style={{
                background: selected ? 'linear-gradient(180deg, #fffaf0 0%, #f9efd6 100%)' : '#fff',
                border: `1.5px solid ${selected ? '#b8893d' : '#ead9b3'}`,
                boxShadow: selected ? '0 10px 22px -14px rgba(170,136,64,.65), inset 0 0 0 1px rgba(211,180,106,.35)' : 'none',
            }}
        >
            {selected && (
                <span className='absolute top-2 left-2 w-5 h-5 rounded-full flex items-center justify-center' style={{ background: GOLD_GRADIENT }}>
                    <Check size={12} className='text-white' strokeWidth={3} />
                </span>
            )}
            {children}
        </button>
    )
}

// `preload` ({ wedding, entries }) skips the database read: for a preview or a test.
export default function PrintExportModal({ wedding: given, onClose, preload = null }) {
    const weddingId = given?.id
    const reduceMotion = useReducedMotion()
    const [wedding, setWedding] = useState(null)
    const [entries, setEntries] = useState([])
    const [loadState, setLoadState] = useState('loading')
    const [mounted, setMounted] = useState(false)
    useEffect(() => setMounted(true), [])

    const [typeId, setTypeId] = useState('hard')
    const [sizeKey, setSizeKey] = useState('20x20')
    const [unit, setUnit] = useState('pages')
    const [chosenCount, setChosenCount] = useState(null)
    const [keepLastPage, setKeepLastPage] = useState(true)
    // how many copies the order is for: printed in the supplier's mark inside the PDFs, so it is chosen here
    const [copies, setCopies] = useState(1)
    const copiesOk = Number.isInteger(copies) && copies >= 1 && copies <= MAX_COPIES
    // a multi-book order (30.12.2026, the owner): this book is item `itemNo` of `itemTotal`, all with one number.
    // Book 1 takes a new number; book 2, 3... take book 1's. Printed in the mark: Wd_<number>_<item>_<total>_<copies>.
    const [itemNo, setItemNo] = useState(1)
    const [itemTotal, setItemTotal] = useState(1)
    const itemsOk = Number.isInteger(itemNo) && Number.isInteger(itemTotal) && itemNo >= 1 && itemTotal >= 1 && itemNo <= itemTotal && itemTotal <= MAX_ITEMS
    const [includeCover, setIncludeCover] = useState(true)

    const [running, setRunning] = useState(false)
    const [progress, setProgress] = useState({ done: 0, total: 0, label: '' })
    const [done, setDone] = useState(false)
    const [downloaded, setDownloaded] = useState(false)
    // which copy button was pressed last: 'link' | 'text' | 'subject' | ''
    const [copied, setCopied] = useState('')
    // who sends the mail: the system's address (automatic) or the owner, from his own mailbox
    const [sendFrom, setSendFrom] = useState('system')
    // the quick send: idle | uploading | mailing | sent | error
    const [send, setSend] = useState({ phase: 'idle', pct: 0, msg: '' })
    // the order files: idle | uploading | saved | error. The cover and the pages go up as two
    // PDFs and the order screen (/admin/print-orders) takes it from there.
    const [order, setOrder] = useState({ phase: 'idle', pct: 0, msg: '' })
    const [error, setError] = useState('')
    const [stage, setStage] = useState(null)
    const [startNote, setStartNote] = useState('')
    const startedRef = useRef(false)

    const stageRef = useRef(null)
    const builtRef = useRef(null)
    const cancelRef = useRef(false)
    const dialogRef = useRef(null)
    const ordering = order.phase === 'uploading' || order.phase === 'building'
    const sending = send.phase === 'uploading' || send.phase === 'mailing' || ordering
    // packages of this event already uploaded (null until loaded; never blocks the window)
    const [previous, setPrevious] = useState(null)
    useEffect(() => {
        if (!weddingId || preload) return undefined
        let cancelled = false
        callPrintSend({ action: 'list', weddingId })
            .then(data => { if (!cancelled) setPrevious(data) })
            .catch(() => {})
        return () => { cancelled = true }
    }, [weddingId, preload, send.phase])

    // ── load the event ────────────────────────────────────────────────
    useEffect(() => {
        if (!weddingId) return undefined
        if (preload) {
            setWedding({ id: weddingId, ...preload.wedding })
            setEntries(preload.entries || [])
            setLoadState('ready')
            return undefined
        }
        let cancelled = false
        ;(async () => {
            try {
                const snap = await getDoc(doc(db, 'weddings', weddingId))
                if (cancelled) return
                if (!snap.exists()) { setLoadState('error'); setError('האירוע לא נמצא'); return }
                setWedding({ id: weddingId, ...snap.data() })
                const list = await getEntries(weddingId)
                if (cancelled) return
                setEntries(list)
                setLoadState('ready')
            } catch (err) {
                console.error('[print-export] load failed', err)
                if (!cancelled) { setLoadState('error'); setError('שגיאה בטעינת האירוע') }
            }
        })()
        return () => { cancelled = true }
    }, [weddingId, preload])

    // ── keyboard and focus ────────────────────────────────────────────
    useEffect(() => {
        const previous = document.activeElement
        dialogRef.current?.focus()
        const onKey = e => { if (e.key === 'Escape' && !running && !sending) onClose() }
        window.addEventListener('keydown', onKey)
        const scroll = document.body.style.overflow
        document.body.style.overflow = 'hidden'
        return () => {
            window.removeEventListener('keydown', onKey)
            document.body.style.overflow = scroll
            previous?.focus?.()
        }
    }, [onClose, running, sending])

    // ── what the book is ──────────────────────────────────────────────
    // The same resolution as the viewer and the Picabook export, so the print
    // matches the book on screen.
    const styleSettings = useMemo(() => {
        const fromWedding = wedding?.bookDesign || wedding?.book?.designSettings || {}
        return applyPresetClean(withNoCropOverride(fromWedding, wedding))
    }, [wedding])
    const coverDesign = useMemo(() => {
        const c = wedding?.coverDesign || wedding?.bookDesign || {}
        return { ...defaultStyle, ...c, locale: wedding?.locale || 'he' }
    }, [wedding])
    const rtl = ['he', 'ar'].includes(coverDesign.locale)

    const bookPages = useMemo(() => expandBookPages(entries, {
        autoSplit: styleSettings.autoSplit,
        splitThreshold: styleSettings.splitThreshold,
        entriesPerPage: styleSettings.entriesPerPage,
        photoLayout: styleSettings.photoLayout,
        padToSpread: true,
        spreadOffset: 1,
    }), [entries, styleSettings])

    // The window opens already set: the album, size and options used last on
    // this computer, moved to an album long enough for this book. Once per
    // opening, when the event has loaded (the page count itself is always
    // worked out from the blessings below).
    useEffect(() => {
        if (loadState !== 'ready' || startedRef.current) return
        startedRef.current = true
        const storage = typeof window !== 'undefined' ? window.localStorage : null
        const start = choosePrintDefaults({ saved: readPrintPrefs(storage), bookLength: bookLengthOf(bookPages) })
        setTypeId(start.typeId)
        setSizeKey(start.sizeKey)
        setUnit(start.unit)
        setKeepLastPage(start.keepLastPage)
        if (start.moved) setStartNote(`עברתי ל${typeById(start.typeId).label} כי הספר ארוך מדי לסוג ששימשת בפעם הקודמת.`)
        else if (start.remembered) setStartNote('נפתח על הסוג והגודל של ההדפסה הקודמת. אפשר לשנות.')
    }, [loadState, bookPages])

    const kind = typeById(typeId)
    const sizes = sizesFor(typeId)
    const maxPages = maxPagesFor(typeId)
    const layout = useMemo(
        () => picabookLayout(bookPages, { pageCount: chosenCount, keepLastPage, min: PAGE_MIN, max: maxPages, step: PAGE_STEP }),
        [bookPages, chosenCount, keepLastPage, maxPages],
    )
    const pageCount = layout.count
    const spec = printSpec({ type: typeId, size: sizeKey, pages: pageCount })
    const spreads = useMemo(() => spreadsOf(pageCount, { rtl }), [pageCount, rtl])
    const blessings = entries.filter(e => e?.kind !== 'blank').length

    const title = (() => {
        const b = wedding?.brideNameHe || wedding?.brideName || ''
        const g = wedding?.groomNameHe || wedding?.groomName || ''
        const c = wedding?.celebrantNameHe || wedding?.celebrantName || ''
        return (b && g) ? `${b} ו${g}` : (c || weddingId || '')
    })()
    const albumName = title ? `ספר הברכות של ${title}` : `ספר הברכות ${weddingId}`

    // the PDFs in the package: cover, its guide copy, and the pages' own
    const fileCount = includeCover ? 3 : 1
    const checks = loadState === 'ready' ? printChecks({ entries, layout, spec, typeId, sizeKey }) : []
    const verdict = printVerdict(checks)
    const canRun = loadState === 'ready' && !running && !layout.tooLong && !!spec && verdict !== 'blocked'

    const pickType = id => {
        if (running || sending) return
        setTypeId(id)
        setUnit(typeById(id).defaultUnit)
        // keep the size if the new type makes it, else the first one it does
        if (!sizesFor(id).some(s => s.key === sizeKey)) setSizeKey(sizesFor(id)[0]?.key)
        setDone(false)
    }
    const stepCount = delta => {
        const next = Math.min(maxPages, Math.max(layout.required, pageCount + delta * PAGE_STEP))
        setChosenCount(next)
        setDone(false)
    }

    // ── render ────────────────────────────────────────────────────────
    const capture = useCallback(async (width, height) => {
        if (!stageRef.current) throw new Error('אזור הצילום חסר')
        const imgs = stageRef.current.querySelectorAll('img')
        await Promise.all(Array.from(imgs).map(img => {
            if (img.complete && img.naturalWidth > 0) return Promise.resolve()
            return new Promise(resolve => {
                img.addEventListener('load', resolve, { once: true })
                img.addEventListener('error', resolve, { once: true })
                setTimeout(resolve, 8000)
            })
        }))
        await wait(350)
        const { default: html2canvas } = await import('html2canvas')
        const canvas = await html2canvas(stageRef.current, {
            useCORS: true,
            allowTaint: false,
            backgroundColor: '#ffffff',
            scale: 1,
            width,
            height,
            windowWidth: width,
            windowHeight: height,
            logging: false,
            x: 0,
            y: 0,
        })
        return canvasBlob(canvas)
    }, [])

    const show = async next => {
        setStage(next)
        await nextFrame()
        await wait(120)
    }

    // mode 'download': build the ZIP and save it on this computer.
    // mode 'send': build it, then mail the printer a link (the quick send).
    // mode 'order': build it, then keep the cover and the pages as two PDFs for an order
    // at the supplier (no ZIP is made). Needs the cover in.
    const run = async (mode = 'download') => {
        if (!canRun) return
        if (mode === 'order' && (!includeCover || !copiesOk || !itemsOk)) return
        builtRef.current = null
        setDownloaded(false)
        setSend({ phase: 'idle', pct: 0, msg: '' })
        // 'building' keeps the window on the order text from the end of the build to the end of
        // the upload, so no other buttons flash in between
        setOrder({ phase: mode === 'order' ? 'building' : 'idle', pct: 0, msg: '' })
        let sendAfter = false
        let orderAfter = false
        let coverPdf = null
        // remember this choice for the next event
        savePrintPrefs(typeof window !== 'undefined' ? window.localStorage : null, { typeId, sizeKey, unit, keepLastPage })
        cancelRef.current = false
        setRunning(true)
        setDone(false)
        setError('')

        const px = spec.px
        const coverSteps = includeCover ? 4 : 0
        const items = unit === 'spreads' ? spreads : layout.pages
        const total = coverSteps + items.length
        let step = 0
        const tick = label => { setProgress({ done: step, total, label }) }
        tick('מתחיל...')

        try {
            // The supplier's mark needs our order number, taken before the files are made.
            let mark = null
            if (mode === 'order') {
                tick(itemNo > 1 ? `לוקח את מספר ההזמנה של ספר 1 מתוך ${itemTotal}...` : 'מקצה מספר הזמנה...')
                let reserved
                try {
                    reserved = itemNo > 1
                        ? await callPrintSend({ action: 'continueOrderNumber', weddingId, item: itemNo, total: itemTotal })
                        : await callPrintSend({ action: 'reserveOrderNumber' })
                } catch (err) {
                    if (itemNo > 1) throw new Error(`לא נמצא ספר ${itemNo - 1} מתוך ${itemTotal} באירוע הזה. להכין קודם את הספרים לפי הסדר`)
                    throw err
                }
                const text = markText({ orderNumber: reserved.orderNumber, item: itemNo, total: itemTotal, copies })
                if (!text) throw new Error('הסימון של הספק לא תקין, בדוק את כמות העותקים ומספר הספר')
                mark = { text, orderNumber: reserved.orderNumber, copies, item: itemNo, total: itemTotal }
            }
            // Album-mode photos are sized from their own shape. A photo saved
            // without it is measured here first, so no page is captured before
            // its photo has its real slot (same fix as the Picabook export).
            if ((styleSettings.photoFit ?? 'cover') === 'contain') {
                const need = entries.filter(e => e.imageUrl && !(Number(e.imgAspect) > 0))
                if (need.length) {
                    tick(`מודד ${need.length} תמונות...`)
                    await Promise.all(need.map(e => measureAspect(e.imageUrl).catch(() => null)))
                }
            }
            if (document.fonts?.ready) await document.fonts.ready

            const JSZip = (await import('jszip')).default
            const zip = new JSZip()
            const [coverW, coverH] = spec.cm.cover

            if (includeCover) {
                const face = px.face
                tick('מצלם כריכה קדמית...')
                await show({ kind: 'cover', width: face.width, height: face.height })
                const front = await capture(face.width, face.height)
                step++

                if (cancelRef.current) throw new Error('בוטל')
                tick('מצלם כריכה אחורית...')
                await show({ kind: 'back', width: face.width, height: face.height })
                const back = await capture(face.width, face.height)
                step++

                tick('מחבר כריכה אחת עם שדרה...')
                await nextFrame()
                const frontPixels = await faceData(front, face.width, face.height)
                const backPixels = await faceData(back, face.width, face.height)
                // a Hebrew book has its front cover on the left of the flat wrap
                const wrap = buildCoverWrap(rtl ? frontPixels : backPixels, rtl ? backPixels : frontPixels, spec.geometry.height, spec.geometry)
                const wrapCanvas = document.createElement('canvas')
                wrapCanvas.width = wrap.width
                wrapCanvas.height = wrap.height
                wrapCanvas.getContext('2d').putImageData(new ImageData(wrap.data, wrap.width, wrap.height), 0, 0)
                if (mark) {
                    const box = markBox({ part: 'cover', width: wrap.width, height: wrap.height, geometry: spec.geometry, rtl })
                    drawMark(wrapCanvas.getContext('2d'), mark.text, box)
                    drawBarcode(wrapCanvas.getContext('2d'), mark.text, box)
                }
                const wrapJpeg = await canvasBlob(wrapCanvas)
                coverPdf = await pdfBlob([{ data: wrapJpeg, widthCm: coverW, heightCm: coverH }], `${albumName} - כריכה`)
                zip.file('cover.pdf', coverPdf)
                step++

                tick('מצייר קווי הדרכה...')
                await nextFrame()
                const guides = await guidesBlob(wrap, spec)
                zip.file('cover_guides.pdf', await pdfBlob([{ data: guides, widthCm: coverW, heightCm: coverH }], `${albumName} - קווי הדרכה`))
                step++
            }

            const interior = []
            for (let i = 0; i < items.length; i++) {
                if (cancelRef.current) throw new Error('בוטל')
                if (unit === 'spreads') {
                    const s = items[i]
                    tick(`מצלם כפולה ${i + 1} מתוך ${items.length}...`)
                    await show({
                        kind: 'spread',
                        width: px.spread.width,
                        height: px.spread.height,
                        left: s.left ? layout.pages[s.left - 1] : null,
                        right: s.right ? layout.pages[s.right - 1] : null,
                    })
                    interior.push({ data: await capture(px.spread.width, px.spread.height), widthCm: spec.cm.spread[0], heightCm: spec.cm.spread[1] })
                } else {
                    const num = String(i + 1).padStart(3, '0')
                    tick(`מצלם עמוד ${num}...`)
                    await show({ kind: 'page', width: px.page.width, height: px.page.height, entry: items[i] })
                    interior.push({ data: await capture(px.page.width, px.page.height), widthCm: spec.cm.page[0], heightCm: spec.cm.page[1] })
                }
                step++
            }

            // the mark goes on the last page of the pages file
            if (mark && interior.length) {
                const last = interior[interior.length - 1]
                last.data = await stampedJpeg(last.data, mark.text, (width, height) => markBox({ part: 'interior', width, height }))
            }

            tick('בונה קובץ PDF...')
            await nextFrame()
            const interiorPdf = await pdfBlob(interior, albumName)
            zip.file('interior.pdf', interiorPdf)

            zip.file('README.txt', readmeText({ spec, title, albumName, unit, pageCount, layout, spreads, includeCover, entryCount: blessings }))
            zip.file('manifest.json', JSON.stringify({
                supplier: SUPPLIER.id,
                type: spec.type.id,
                size: spec.size.w + 'x' + spec.size.h,
                pages: pageCount,
                added: layout.added,
                spineMm: spec.spineMm,
                unit,
                rtl,
                blessings,
                checks: checks.map(c => c.code),
                format: 'pdf',
                cover: includeCover ? { file: 'cover.pdf', guides: 'cover_guides.pdf' } : null,
                interior: {
                    file: 'interior.pdf',
                    pdfPages: items.length,
                    // PDF page n of interior.pdf is entry n here
                    pages: unit === 'spreads'
                        ? spreads.map(s => ({ pdfPage: s.index, label: s.label, pages: s.pages, left: s.left, right: s.right }))
                        : layout.pages.map((page, i) => ({
                            pdfPage: i + 1,
                            kind: page._divider ? 'decorative' : page._split ? `split-${page._split}` : 'page',
                        })),
                },
            }, null, 1))

            if (mode !== 'order') tick('אורז ZIP...')
            // an order needs the two PDFs as they are, not a ZIP of them
            const blob = mode === 'order' ? null : await zip.generateAsync({ type: 'blob', compression: 'STORE' })
            const safe = String(title || weddingId).replace(/[^a-zA-Z0-9א-ת_-]+/g, '_').slice(0, 60)
            const filename = `print-${safe}-${spec.type.id}-${spec.size.w}x${spec.size.h}-${pageCount}p-${unit}.zip`
            builtRef.current = {
                blob: blob ? new Blob([blob], { type: 'application/zip' }) : null,
                parts: { cover: coverPdf, interior: interiorPdf },
                book: { bookType: spec.type.id, pages: pageCount, unit, size: `${spec.size.w}x${spec.size.h}`, ...(mark ? { orderNumber: mark.orderNumber, copies: mark.copies, item: mark.item, total: mark.total } : {}) },
                filename,
                summary: {
                    title,
                    albumName,
                    typeLabel: kind.label,
                    size: sizeLabel(spec.size),
                    pages: pageCount,
                    format: 'pdf',
                    files: fileCount,
                    unit,
                    cover: includeCover,
                    spineMm: spec.spineMm,
                },
            }
            if (mode === 'send') sendAfter = true
            else if (mode === 'order') orderAfter = true
            else saveBuilt()
            setProgress({ done: total, total, label: 'מוכן' })
            setDone(true)
        } catch (err) {
            if (err?.message === 'בוטל') setError('')
            else {
                console.error('[print-export] failed', err)
                setError('ההכנה נכשלה: ' + (err?.message || 'שגיאה לא ידועה'))
            }
        } finally {
            setStage(null)
            setRunning(false)
        }
        // a build that failed or was cancelled leaves nothing to upload
        if (!orderAfter) setOrder({ phase: 'idle', pct: 0, msg: '' })
        if (sendAfter) await sendBuilt()
        if (orderAfter) await orderBuilt()
    }

    const saveBuilt = () => {
        const built = builtRef.current
        if (!built?.blob) return
        const a = document.createElement('a')
        const url = URL.createObjectURL(built.blob)
        a.href = url
        a.download = built.filename
        document.body.appendChild(a)
        a.click()
        a.remove()
        setTimeout(() => URL.revokeObjectURL(url), 2000)
        setDownloaded(true)
    }

    // For when the mail lands in the printer's junk folder: the same link, to paste into WhatsApp.
    const copyPart = async (key, value, label) => {
        if (!value) return
        try {
            await navigator.clipboard.writeText(value)
            setCopied(key)
        } catch {
            window.prompt(label, value)
        }
    }

    // Keeping the two PDFs for an order at the supplier: nothing is sent to anyone. They go to
    // Storage, the server keeps a link of ours for each, and /admin/print-orders picks them up
    // from the event (it never takes a link from the browser). The order itself is placed there.
    const orderBuilt = async () => {
        const built = builtRef.current
        if (!built?.parts?.cover || !built?.parts?.interior || order.phase === 'uploading') return
        setOrder({ phase: 'uploading', pct: 0, msg: '' })
        try {
            const prepared = await callPrintSend({ action: 'prepareOrderFiles', weddingId })
            const total = built.parts.cover.size + built.parts.interior.size
            const part = (name, before) => fraction => setOrder({ phase: 'uploading', pct: Math.round(((before + fraction * built.parts[name].size) / total) * 100), msg: '' })
            await putFile(prepared.files.cover.uploadUrl, built.parts.cover, prepared.contentType, part('cover', 0))
            await putFile(prepared.files.interior.uploadUrl, built.parts.interior, prepared.contentType, part('interior', built.parts.cover.size))
            await callPrintSend({ action: 'finishOrderFiles', weddingId, setId: prepared.setId, ...built.book })
            setOrder({ phase: 'saved', pct: 100, msg: '' })
        } catch (err) {
            console.error('[print-order-files] failed', err)
            setOrder({ phase: 'error', pct: 0, msg: err?.message || 'ההעלאה נכשלה' })
        }
    }

    // The ZIP is too big to attach (a 64-page book is about 100 MB), so it goes
    // to Storage and the printer gets a download link by e-mail, the owner a copy.
    // from: 'system' mails the printer from the system address; 'me' only makes the
    // message and link (to copy, or to open in the owner's own Gmail).
    const sendBuilt = async (from = sendFrom) => {
        const built = builtRef.current
        if (!built?.blob || sending) return
        setSend({ phase: 'uploading', pct: 0, msg: '' })
        try {
            const prepared = await callPrintSend({ action: 'prepare', weddingId, filename: built.filename })
            await putFile(prepared.uploadUrl, built.blob, prepared.contentType, fraction => setSend({ phase: 'uploading', pct: Math.round(fraction * 100), msg: '' }))
            setSend({ phase: 'mailing', pct: 100, msg: '' })
            const sent = await callPrintSend({ action: 'send', objectPath: prepared.objectPath, summary: built.summary, mode: from === 'me' ? 'compose' : 'mail' })
            if (sent.mode === 'compose') {
                const compose = composeUrl(sent)
                setSend({ phase: 'composed', pct: 100, msg: '', to: sent.to, linkDays: sent.linkDays, link: sent.link, compose, subject: sent.subject, text: sent.text })
                setCopied('')
                return
            }
            setSend({ phase: 'sent', pct: 100, msg: '', to: sent.to, linkDays: sent.linkDays, link: sent.link, subject: sent.subject, text: sent.text })
            setCopied('')
        } catch (err) {
            console.error('[print-send] failed', err)
            setSend({ phase: 'error', pct: 0, msg: err?.message || 'השליחה נכשלה' })
        }
    }

    // ── the screen ────────────────────────────────────────────────────
    const stageContent = (() => {
        if (!stage || !wedding) return null
        if (stage.kind === 'cover') {
            return <BookCoverTemplate fillImage wedding={wedding} styleSettings={coverDesign} scaledWidth={stage.width} scaledHeight={stage.height} />
        }
        if (stage.kind === 'back') return <BookBackCoverTemplate scaledWidth={stage.width} scaledHeight={stage.height} />
        if (stage.kind === 'page') {
            return <BookPageTemplate entry={stage.entry} styleSettings={styleSettings} scaledWidth={stage.width} scaledHeight={stage.height} />
        }
        const half = stage.width / 2
        const cell = entry => (
            <div style={{ width: half, height: stage.height, direction: 'rtl', background: '#ffffff', overflow: 'hidden' }}>
                {entry && <BookPageTemplate entry={entry} styleSettings={styleSettings} scaledWidth={half} scaledHeight={stage.height} />}
            </div>
        )
        return <div style={{ display: 'flex', direction: 'ltr', width: stage.width, height: stage.height }}>{cell(stage.left)}{cell(stage.right)}</div>
    })()

    if (!mounted) return null

    const cmText = ([w, h]) => <><bdi dir='ltr'>{w}×{h}</bdi> ס&quot;מ</>

    return createPortal(
        <div
            className='fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-6'
            style={{ background: 'rgba(14, 10, 44, 0.58)', backdropFilter: 'blur(5px)' }}
            onMouseDown={e => { if (e.target === e.currentTarget && !running && !sending) onClose() }}
            dir='rtl'
        >
            <motion.div
                ref={dialogRef}
                tabIndex={-1}
                role='dialog'
                aria-modal='true'
                aria-labelledby='print-export-title'
                initial={reduceMotion ? false : { opacity: 0, y: 18, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: 0.22, ease: 'easeOut' }}
                className='relative w-full max-w-[980px] max-h-[94vh] flex flex-col rounded-[26px] overflow-hidden outline-none'
                style={{ background: '#fbf7ee', boxShadow: '0 40px 90px -30px rgba(10,6,40,.75), 0 0 0 1px rgba(236,212,156,.55)' }}
            >
                {/* ── header ── */}
                <header className='relative px-6 sm:px-8 pt-6 pb-5 text-[#fbeed0]' style={{ background: 'linear-gradient(180deg, #2c2473 0%, #171049 100%)' }}>
                    <div className='flex items-start gap-4'>
                        <div className='w-12 h-12 rounded-2xl flex items-center justify-center flex-shrink-0' style={{ background: GOLD_GRADIENT, boxShadow: '0 12px 24px -10px rgba(0,0,0,.5), inset 0 1px 0 rgba(255,255,255,.35)' }}>
                            <Printer size={21} className='text-[#2a1f10]' />
                        </div>
                        <div className='min-w-0 flex-1'>
                            <h2 id='print-export-title' className='text-[26px] leading-tight font-bold' style={{ fontFamily: SERIF, color: '#f6dfa0' }}>הכנת ספר להדפסה</h2>
                            <p className='text-[13px] mt-1 text-[#d9cba8]'>
                                {title ? <b className='text-[#fbeed0] font-semibold'>{title}</b> : null}
                                {loadState === 'ready' ? ` · ${blessings} ברכות` : ''}
                                {` · מידות של ${SUPPLIER.name}`}
                            </p>
                        </div>
                        <button
                            type='button'
                            onClick={onClose}
                            disabled={running || sending}
                            aria-label='סגור'
                            className='w-9 h-9 rounded-full flex items-center justify-center text-[#fbeed0] outline-none focus-visible:ring-2 focus-visible:ring-[#f6dfa0] disabled:opacity-40'
                            style={{ background: 'rgba(255,255,255,.1)', border: '1px solid rgba(236,212,156,.4)' }}
                        >
                            <X size={17} />
                        </button>
                    </div>
                    <div aria-hidden className='absolute inset-x-0 bottom-0 h-px' style={{ background: 'linear-gradient(90deg, transparent, #e9c97f 20%, #e9c97f 80%, transparent)' }} />
                </header>

                {/* ── body ── */}
                <div className='flex-1 overflow-y-auto'>
                    {loadState === 'loading' && (
                        <div className='flex items-center justify-center gap-2 py-24 text-[#7a6a52]'>
                            <Loader2 size={18} className='animate-spin' /> טוען את הספר...
                        </div>
                    )}
                    {loadState === 'error' && (
                        <div className='flex flex-col items-center justify-center gap-2 py-24 text-[#b32424]'>
                            <AlertTriangle size={28} /> <p className='text-[14px]'>{error}</p>
                        </div>
                    )}
                    {loadState === 'ready' && spec && (
                        <div className='grid gap-0 md:grid-cols-[minmax(0,1fr)_320px]'>
                            {/* choices */}
                            <div className='px-6 sm:px-8 py-6 space-y-7'>
                                <SentPackages data={previous} />
                                <ReadyBanner verdict={verdict} checks={checks} blessings={blessings} pageCount={pageCount} startNote={startNote} />

                                <Section title='איזה ספר?'>
                                    <div className='grid grid-cols-3 gap-2.5'>
                                        {BOOK_TYPES.map(t => (
                                            <Choice key={t.id} selected={typeId === t.id} onClick={() => pickType(t.id)} disabled={running || sending} className='rounded-2xl p-2.5 pt-3 flex flex-col items-center'>
                                                <div className='w-full h-[78px]'><BookTypeArt type={t.id} /></div>
                                                <span className='mt-2 text-[14px] font-bold text-[#2a1f10]'>{t.label}</span>
                                                <span className='text-[11px] text-[#7a6a52] text-center leading-snug mt-0.5 min-h-[30px]'>{t.blurb}</span>
                                            </Choice>
                                        ))}
                                    </div>
                                </Section>

                                <Section title='איזה גודל?'>
                                    <div className='flex flex-wrap items-center gap-2'>
                                        {sizes.map(s => (
                                            <Choice key={s.key} selected={sizeKey === s.key} onClick={() => { setSizeKey(s.key); setDone(false) }} disabled={running || sending} className='rounded-xl pl-10 pr-4 py-2.5'>
                                                <span dir='ltr' className='inline-block text-[15px] font-bold text-[#2a1f10] tabular-nums'>{sizeLabel(s)}</span>
                                                <span className='text-[11.5px] text-[#7a6a52] mr-1.5'>ס&quot;מ</span>
                                            </Choice>
                                        ))}
                                    </div>
                                    <p className='text-[11.5px] text-[#a89378]'>הספר שלנו ריבועי. גדלים מלבניים של הספק יתווספו כשיהיה להם עיצוב.</p>
                                </Section>

                                <Section title='כמה עמודים?' hint={`בקפיצות של ${PAGE_STEP}, עד ${maxPages}`}>
                                    <div className='flex flex-wrap items-center gap-4'>
                                        <div className='inline-flex items-center rounded-2xl overflow-hidden' style={{ background: '#fff', border: '1.5px solid #ead9b3' }}>
                                            <button type='button' onClick={() => stepCount(1)} disabled={running || pageCount >= maxPages} aria-label='עוד עמודים' className='w-11 h-12 flex items-center justify-center text-[#7a5a1c] outline-none focus-visible:bg-[#f9efd6] hover:bg-[#fbf2dc] disabled:opacity-35'><Plus size={17} /></button>
                                            <output aria-live='polite' className='w-[78px] text-center text-[22px] font-bold tabular-nums text-[#2a1f10]'>{pageCount}</output>
                                            <button type='button' onClick={() => stepCount(-1)} disabled={running || pageCount <= layout.required} aria-label='פחות עמודים' className='w-11 h-12 flex items-center justify-center text-[#7a5a1c] outline-none focus-visible:bg-[#f9efd6] hover:bg-[#fbf2dc] disabled:opacity-35'><Minus size={17} /></button>
                                        </div>
                                        <div className='text-[12.5px] text-[#5b4a2e] leading-relaxed'>
                                            {layout.tooLong ? (
                                                <span className='text-[#b32424] font-semibold'>הספר ארוך מדי: {kind.label} מגיע עד {maxPages} עמודים, צריך לקצר אותו.</span>
                                            ) : (
                                                <>
                                                    <b>{pageCount - layout.added}</b> עמודים של ברכות
                                                    {layout.added > 0 ? <>, ועוד <b>{layout.added}</b> עמודי קישוט כדי להגיע למספר עגול. אף ברכה לא זזה.</> : <>. בדיוק מספר עגול <span className='text-[#4f7a3e]'>✓</span></>}
                                                </>
                                            )}
                                        </div>
                                    </div>
                                    {layout.endsOnSingle && layout.added > 0 && (
                                        <label className='flex items-center gap-2 cursor-pointer text-[12.5px] text-[#3d2e1a]'>
                                            <input type='checkbox' checked={keepLastPage} onChange={e => setKeepLastPage(e.target.checked)} disabled={running || sending} style={{ accentColor: '#aa8840' }} />
                                            העמוד האחרון בספר נשאר אחרון (עמודי הקישוט נכנסים לפניו)
                                        </label>
                                    )}
                                </Section>

                                <Section title='איך להכין את הקבצים?'>
                                    <div className='grid sm:grid-cols-2 gap-2.5'>
                                        {UNITS.map(u => (
                                            <Choice key={u.id} selected={unit === u.id} onClick={() => { setUnit(u.id); setDone(false) }} disabled={running || sending} className='rounded-xl px-4 py-3'>
                                                <span className='block text-[14px] font-bold text-[#2a1f10]'>{u.label}</span>
                                                <span className='block text-[11.5px] text-[#7a6a52] mt-0.5'>{u.hint}</span>
                                            </Choice>
                                        ))}
                                    </div>
                                    <label className='flex items-start gap-2.5 cursor-pointer rounded-xl p-3' style={{ background: '#fff', border: '1px solid #f0e4c6' }}>
                                        <input type='checkbox' checked={includeCover} onChange={e => setIncludeCover(e.target.checked)} disabled={running || sending} className='mt-1' style={{ accentColor: '#aa8840' }} />
                                        <span>
                                            <span className='block text-[13px] font-bold text-[#2a1f10]'>כלול כריכה מוכנה</span>
                                            <span className='block text-[11.5px] text-[#7a6a52] leading-relaxed'>תמונה אחת לכל הכריכה (פנים, שדרה וגב) עם קווי הדרכה לבדיקה, ושני הצדדים גם בנפרד.</span>
                                        </span>
                                    </label>
                                </Section>
                            </div>

                            {/* what comes out */}
                            <aside className='px-6 md:px-6 py-6 md:border-r border-t md:border-t-0 border-[#eadcb8]' style={{ background: 'linear-gradient(180deg, #f7efdb 0%, #f3e8cc 100%)' }}>
                                <div className='md:sticky md:top-0 space-y-4'>
                                    <div>
                                        <p className='text-[12px] font-bold text-[#7a5a1c]'>מה ייצא</p>
                                        <p className='text-[17px] font-bold text-[#2a1f10] mt-0.5' style={{ fontFamily: SERIF }}>
                                            {kind.label} · <bdi dir='ltr'>{sizeLabel(spec.size)}</bdi> · {pageCount} עמודים
                                        </p>
                                    </div>

                                    <div className='rounded-xl p-2.5' style={{ background: '#fffdf7', border: '1px solid #e7d6a6' }}>
                                        <CoverDiagram spec={spec} />
                                        <p className='text-[11px] text-[#7a6a52] mt-2 leading-snug'>
                                            הכריכה פרושה: האפור מתקפל על הקרטון, הכחולים הם הפנים והגב, והפס הזהוב הוא השדרה.
                                        </p>
                                    </div>

                                    <dl className='text-[12.5px] divide-y divide-[#e8dab0]'>
                                        <div className='flex justify-between gap-3 py-1.5'>
                                            <dt className='text-[#7a6a52]'>כריכה</dt>
                                            <dd className='font-bold text-[#2a1f10] tabular-nums text-left'>{cmText(spec.cm.cover)}</dd>
                                        </div>
                                        <div className='flex justify-between gap-3 py-1.5'>
                                            <dt className='text-[#7a6a52]'>עובי שדרה</dt>
                                            <dd className='font-bold text-[#2a1f10] tabular-nums'>{spec.spineMm ? `${spec.spineMm} מ"מ` : 'לא ידוע'}</dd>
                                        </div>
                                        <div className='flex justify-between gap-3 py-1.5'>
                                            <dt className='text-[#7a6a52]'>{unit === 'spreads' ? 'כפולה' : 'עמוד'}</dt>
                                            <dd className='font-bold text-[#2a1f10] tabular-nums text-left'>{cmText(unit === 'spreads' ? spec.cm.spread : spec.cm.page)}</dd>
                                        </div>
                                        <div className='flex justify-between gap-3 py-1.5'>
                                            <dt className='text-[#7a6a52]'>איכות</dt>
                                            <dd className='font-bold text-[#2a1f10] tabular-nums'>300 DPI</dd>
                                        </div>
                                        <div className='flex justify-between gap-3 py-1.5'>
                                            <dt className='text-[#7a6a52]'>קבצי PDF</dt>
                                            <dd className='font-bold text-[#2a1f10] tabular-nums'>{fileCount}</dd>
                                        </div>
                                    </dl>

                                    <p className='text-[11.5px] text-[#7a5a1c] leading-relaxed rounded-lg px-3 py-2' style={{ background: 'rgba(211,180,106,.18)' }}>
                                        {kind.foldNote}.
                                        {unit === 'spreads' && ' בכפולה הראשונה והאחרונה חצי אחד ריק: הצד הפנימי של הכריכה.'}
                                    </p>
                                </div>
                            </aside>
                        </div>
                    )}
                </div>

                {/* ── footer ── */}
                <footer className='px-6 sm:px-8 py-4 flex items-center gap-3 flex-wrap' style={{ background: '#fffdf7', borderTop: '1px solid #eadcb8' }}>
                    {!running && !done && (
                        <>
                            <button
                                type='button'
                                onClick={() => run('download')}
                                disabled={!canRun}
                                className='inline-flex items-center justify-center gap-2 px-6 h-12 rounded-xl text-[15px] font-bold text-[#2a1f10] outline-none focus-visible:ring-2 focus-visible:ring-[#171049] focus-visible:ring-offset-2 disabled:opacity-45 disabled:cursor-not-allowed active:translate-y-px'
                                style={{ background: GOLD_GRADIENT, boxShadow: '0 12px 24px -12px rgba(170,136,64,.8), inset 0 1px 0 rgba(255,255,255,.4)' }}
                            >
                                <FileArchive size={17} /> הכן קבצים להדפסה
                            </button>
                            <button
                                type='button'
                                onClick={() => run('send')}
                                disabled={!canRun}
                                title={`הכנה ושליחת קישור להורדה אל ${SUPPLIER.email}`}
                                className='inline-flex items-center justify-center gap-2 px-5 h-12 rounded-xl text-[14px] font-bold text-[#fbeed0] outline-none focus-visible:ring-2 focus-visible:ring-[#171049] focus-visible:ring-offset-2 disabled:opacity-45 disabled:cursor-not-allowed active:translate-y-px'
                                style={{ background: 'linear-gradient(180deg, #2c2473 0%, #171049 100%)', boxShadow: '0 12px 24px -14px rgba(23,16,73,.8), inset 0 1px 0 rgba(255,255,255,.15)' }}
                            >
                                <Send size={16} /> {sendFrom === 'me' ? 'הכן הודעה להעתקה' : `הכן ושלח ל${SUPPLIER.name}`}
                            </button>
                            <label className='inline-flex items-center gap-2 text-[12.5px] text-[#7a6a52]' title='כמה עותקים ההזמנה: המספר מודפס בסימון בתוך הקבצים'>
                                עותקים
                                <input
                                    type='number'
                                    min={1}
                                    max={MAX_COPIES}
                                    value={copies}
                                    onChange={e => setCopies(e.target.value === '' ? '' : Number(e.target.value))}
                                    className='w-16 h-10 rounded-lg border border-[#d9c79c] bg-[#fffdf7] text-center text-[14px] text-[#2a1f10] outline-none focus-visible:ring-2 focus-visible:ring-[#aa8840]'
                                />
                            </label>
                            <label className='inline-flex items-center gap-2 text-[12.5px] text-[#7a6a52]' title='כמה ספרים בהזמנה אחת לספק, וזה הספר הכמה. ספר 1 מקבל מספר הזמנה חדש, והבאים את אותו מספר'>
                                ספר
                                <input
                                    type='number'
                                    min={1}
                                    max={MAX_ITEMS}
                                    value={itemNo}
                                    onChange={e => setItemNo(e.target.value === '' ? '' : Number(e.target.value))}
                                    aria-label='מספר הספר בהזמנה'
                                    className='w-14 h-10 rounded-lg border border-[#d9c79c] bg-[#fffdf7] text-center text-[14px] text-[#2a1f10] outline-none focus-visible:ring-2 focus-visible:ring-[#aa8840]'
                                />
                                מתוך
                                <input
                                    type='number'
                                    min={1}
                                    max={MAX_ITEMS}
                                    value={itemTotal}
                                    onChange={e => setItemTotal(e.target.value === '' ? '' : Number(e.target.value))}
                                    aria-label='כמה ספרים בהזמנה'
                                    className='w-14 h-10 rounded-lg border border-[#d9c79c] bg-[#fffdf7] text-center text-[14px] text-[#2a1f10] outline-none focus-visible:ring-2 focus-visible:ring-[#aa8840]'
                                />
                            </label>
                            <button
                                type='button'
                                onClick={() => run('order')}
                                disabled={!canRun || !includeCover || !copiesOk || !itemsOk}
                                title={includeCover ? 'מכין את הכריכה והעמודים כשני קבצי PDF ושומר אותם להזמנה. לא נשלח כלום לספק' : 'ההזמנה צריכה את הכריכה: סמן "כולל כריכה"'}
                                className='inline-flex items-center justify-center gap-2 px-5 h-12 rounded-xl text-[14px] font-bold text-[#7a5a1c] outline-none focus-visible:ring-2 focus-visible:ring-[#171049] focus-visible:ring-offset-2 disabled:opacity-45 disabled:cursor-not-allowed active:translate-y-px'
                                style={{ background: '#fffdf7', border: '1.5px solid #c9ab76' }}
                            >
                                <Printer size={16} /> הכן להזמנת הדפסה
                            </button>
                            <span className='text-[12.5px] text-[#7a6a52]'>
                                {loadState === 'ready' && spec ? `${fileCount} ${fileCount === 1 ? 'קובץ PDF' : 'קבצי PDF'} בחבילה אחת · השליחה אל ` : ''}
                                {loadState === 'ready' && spec && <bdi dir='ltr'>{SUPPLIER.email}</bdi>}
                            </span>
                            <SenderToggle value={sendFrom} onChange={setSendFrom} disabled={!canRun} />
                            <button type='button' onClick={onClose} className='ms-auto px-4 h-10 rounded-lg text-[13px] text-[#7a6a52] hover:bg-[#f6efdc] outline-none focus-visible:ring-2 focus-visible:ring-[#aa8840]'>סגור</button>
                        </>
                    )}
                    {running && (
                        <div className='flex-1 min-w-[260px]'>
                            <div className='flex items-center gap-2 mb-2'>
                                <Loader2 size={17} className='animate-spin text-[#aa8840]' />
                                <span className='text-[13px] font-bold text-[#2a1f10]'>{progress.label}</span>
                                <span className='text-[12px] text-[#a89378] ms-auto tabular-nums'>{progress.done}/{progress.total}</span>
                                <button type='button' onClick={() => { cancelRef.current = true }} className='px-3 h-8 rounded-lg text-[12px] font-semibold text-[#7a6a52] hover:bg-[#f6efdc] outline-none focus-visible:ring-2 focus-visible:ring-[#aa8840]'>בטל</button>
                            </div>
                            <div className='h-2 rounded-full overflow-hidden' style={{ background: '#f0e8d4' }} role='progressbar' aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done}>
                                <div className='h-full rounded-full transition-[width] duration-300' style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%`, background: 'linear-gradient(90deg, #d3b46a 0%, #aa8840 100%)' }} />
                            </div>
                        </div>
                    )}
                    {done && !running && order.phase !== 'idle' && (
                        <>
                            {order.phase === 'error' ? <AlertTriangle size={22} className='text-[#b32424]' /> : ordering ? <Loader2 size={22} className='animate-spin text-[#aa8840]' /> : <CheckCircle2 size={22} className='text-[#4f7a3e]' />}
                            <div className='flex-1 min-w-[220px]'>
                                <p className='text-[14px] font-bold text-[#2a1f10]'>
                                    {order.phase === 'saved' ? 'הקבצים מוכנים להזמנה'
                                        : order.phase === 'error' ? 'שמירת הקבצים לא הצליחה'
                                            : `מעלה את הכריכה והעמודים... ${order.pct}%`}
                                </p>
                                <p className='text-[12px] leading-relaxed' style={{ color: order.phase === 'error' ? '#b32424' : '#7a6a52' }}>
                                    {order.phase === 'saved'
                                        ? 'נשמרו שני קבצי PDF, כריכה ועמודים. לא נשלח כלום לספק. ההזמנה עצמה נעשית במסך "הזמנות דפוס", שם ממלאים כתובת ואיש קשר ומאשרים בשם ההזמנה.'
                                        : order.phase === 'error'
                                            ? `${order.msg}. הקבצים עדיין אצלך בדפדפן, אפשר לנסות שוב בלי להכין מחדש.`
                                            : 'אל תסגור את החלון עד שזה נגמר.'}
                                </p>
                                {ordering && (
                                    <div className='h-1.5 rounded-full overflow-hidden mt-2' style={{ background: '#f0e8d4' }} role='progressbar' aria-valuemin={0} aria-valuemax={100} aria-valuenow={order.pct}>
                                        <div className='h-full rounded-full transition-[width] duration-300' style={{ width: `${order.pct}%`, background: 'linear-gradient(90deg, #d3b46a 0%, #aa8840 100%)' }} />
                                    </div>
                                )}
                            </div>
                            {order.phase === 'saved' && (
                                <a href={`/admin/print-orders?event=${encodeURIComponent(weddingId)}`} className='inline-flex items-center gap-1.5 px-4 h-10 rounded-lg text-[13px] font-bold text-[#fbeed0] outline-none focus-visible:ring-2 focus-visible:ring-[#171049] focus-visible:ring-offset-2' style={{ background: 'linear-gradient(180deg, #2c2473 0%, #171049 100%)' }}>
                                    <Printer size={14} /> פתח את מסך ההזמנה
                                </a>
                            )}
                            {order.phase === 'error' && (
                                <button type='button' onClick={orderBuilt} className='inline-flex items-center gap-1.5 px-4 h-10 rounded-lg text-[13px] font-bold text-[#fbeed0] outline-none focus-visible:ring-2 focus-visible:ring-[#171049] focus-visible:ring-offset-2' style={{ background: 'linear-gradient(180deg, #2c2473 0%, #171049 100%)' }}>
                                    <Send size={14} /> נסה שוב
                                </button>
                            )}
                            {!ordering && (
                                <>
                                    <button type='button' onClick={() => { setDone(false); setOrder({ phase: 'idle', pct: 0, msg: '' }) }} className='px-4 h-10 rounded-lg text-[13px] font-semibold text-[#7a5a1c] hover:bg-[#f6efdc] outline-none focus-visible:ring-2 focus-visible:ring-[#aa8840]' style={{ border: '1px solid #e1cd96' }}>הכן שוב</button>
                                    <button type='button' onClick={onClose} className='px-4 h-10 rounded-lg text-[13px] text-[#7a6a52] hover:bg-[#f6efdc] outline-none focus-visible:ring-2 focus-visible:ring-[#aa8840]'>סגור</button>
                                </>
                            )}
                        </>
                    )}
                    {done && !running && order.phase === 'idle' && (
                        <>
                            {send.phase === 'error' ? <AlertTriangle size={22} className='text-[#b32424]' /> : sending ? <Loader2 size={22} className='animate-spin text-[#aa8840]' /> : <CheckCircle2 size={22} className='text-[#4f7a3e]' />}
                            <div className='flex-1 min-w-[220px]'>
                                <p className='text-[14px] font-bold text-[#2a1f10]'>
                                    {send.phase === 'sent' ? `נשלח אל ${SUPPLIER.name}`
                                        : send.phase === 'composed' ? 'הקישור והמייל מוכנים'
                                        : send.phase === 'uploading' ? `מעלה את החבילה... ${send.pct}%`
                                            : send.phase === 'mailing' ? 'שולח את המייל...'
                                                : send.phase === 'error' ? 'השליחה לא הצליחה'
                                                    : downloaded ? 'החבילה ירדה למחשב' : 'החבילה מוכנה'}
                                </p>
                                <p className='text-[12px] leading-relaxed' style={{ color: send.phase === 'error' ? '#b32424' : '#7a6a52' }}>
                                    {send.phase === 'composed'
                                        ? <>ההודעה אל <bdi dir='ltr'>{send.to}</bdi> מוכנה, עם הקישור בפנים: "העתק הודעה" ו"העתק נושא" להדבקה במייל חדש, או "פתח בג'ימייל" והיא כתובה שם ומחכה ללחיצת שליחה. הקישור תקף {send.linkDays} ימים.</>
                                        : send.phase === 'sent'
                                        ? <>קישור להורדה נשלח אל <bdi dir='ltr'>{send.to}</bdi>, ועותק של המייל הגיע אליך. הקישור תקף {send.linkDays} ימים. אם הוא לא הגיע, בדוק שם בג'אנק, או העתק את הקישור ושלח בוואטסאפ.</>
                                        : send.phase === 'error'
                                            ? `${send.msg}. החבילה עדיין אצלך בדפדפן, אפשר לנסות שוב בלי להכין מחדש.`
                                            : sending
                                                ? 'אל תסגור את החלון עד שזה נגמר.'
                                                : 'בתוכה README עם כל הפרטים. מומלץ לשלוח לספק את cover.pdf לאישור לפני שמזמינים.'}
                                </p>
                                {sending && (
                                    <div className='h-1.5 rounded-full overflow-hidden mt-2' style={{ background: '#f0e8d4' }} role='progressbar' aria-valuemin={0} aria-valuemax={100} aria-valuenow={send.pct}>
                                        <div className='h-full rounded-full transition-[width] duration-300' style={{ width: `${send.pct}%`, background: 'linear-gradient(90deg, #d3b46a 0%, #aa8840 100%)' }} />
                                    </div>
                                )}
                            </div>
                            {send.phase === 'composed' && send.compose && (
                                <a href={send.compose} target='_blank' rel='noopener noreferrer' className='inline-flex items-center gap-1.5 px-4 h-10 rounded-lg text-[13px] font-bold text-[#fbeed0] outline-none focus-visible:ring-2 focus-visible:ring-[#171049] focus-visible:ring-offset-2' style={{ background: 'linear-gradient(180deg, #2c2473 0%, #171049 100%)' }}>
                                    <Send size={14} /> פתח בג&apos;ימייל
                                </a>
                            )}
                            {(send.phase === 'sent' || send.phase === 'composed') && send.link && (
                                <>
                                    {send.text && (
                                        <button type='button' onClick={() => copyPart('text', send.text, 'העתק את ההודעה:')} className='inline-flex items-center gap-1.5 px-4 h-10 rounded-lg text-[13px] font-semibold text-[#7a5a1c] hover:bg-[#f6efdc] outline-none focus-visible:ring-2 focus-visible:ring-[#aa8840]' style={{ border: '1px solid #e1cd96' }}>
                                            {copied === 'text' ? <Check size={14} /> : <Copy size={14} />} {copied === 'text' ? 'ההודעה הועתקה' : 'העתק הודעה'}
                                        </button>
                                    )}
                                    {send.subject && (
                                        <button type='button' onClick={() => copyPart('subject', send.subject, 'העתק את הנושא:')} className='inline-flex items-center gap-1.5 px-4 h-10 rounded-lg text-[13px] font-semibold text-[#7a5a1c] hover:bg-[#f6efdc] outline-none focus-visible:ring-2 focus-visible:ring-[#aa8840]' style={{ border: '1px solid #e1cd96' }}>
                                            {copied === 'subject' ? <Check size={14} /> : <Copy size={14} />} {copied === 'subject' ? 'הנושא הועתק' : 'העתק נושא'}
                                        </button>
                                    )}
                                    <button type='button' onClick={() => copyPart('link', send.link, 'העתק את הקישור:')} className='inline-flex items-center gap-1.5 px-4 h-10 rounded-lg text-[13px] font-semibold text-[#7a5a1c] hover:bg-[#f6efdc] outline-none focus-visible:ring-2 focus-visible:ring-[#aa8840]' style={{ border: '1px solid #e1cd96' }}>
                                        {copied === 'link' ? <Check size={14} /> : <Copy size={14} />} {copied === 'link' ? 'הקישור הועתק' : 'העתק קישור'}
                                    </button>
                                </>
                            )}
                            {!sending && send.phase !== 'sent' && send.phase !== 'composed' && builtRef.current && (
                                <>
                                    <button type='button' onClick={() => sendBuilt('me')} className='inline-flex items-center gap-1.5 px-4 h-10 rounded-lg text-[13px] font-bold text-[#fbeed0] outline-none focus-visible:ring-2 focus-visible:ring-[#171049] focus-visible:ring-offset-2' style={{ background: 'linear-gradient(180deg, #2c2473 0%, #171049 100%)' }}>
                                        <Copy size={14} /> הכן הודעה להעתקה
                                    </button>
                                    <button type='button' onClick={() => sendBuilt('system')} className='inline-flex items-center gap-1.5 px-4 h-10 rounded-lg text-[13px] font-semibold text-[#7a5a1c] hover:bg-[#f6efdc] outline-none focus-visible:ring-2 focus-visible:ring-[#aa8840]' style={{ border: '1px solid #e1cd96' }}>
                                        <Send size={14} /> {send.phase === 'error' ? 'נסה לשלוח שוב' : `שלח ל${SUPPLIER.name} מהמערכת`}
                                    </button>
                                </>
                            )}
                            {!sending && !downloaded && builtRef.current && (
                                <button type='button' onClick={saveBuilt} className='inline-flex items-center gap-1.5 px-4 h-10 rounded-lg text-[13px] font-semibold text-[#7a5a1c] hover:bg-[#f6efdc] outline-none focus-visible:ring-2 focus-visible:ring-[#aa8840]' style={{ border: '1px solid #e1cd96' }}>
                                    <Download size={14} /> הורד למחשב
                                </button>
                            )}
                            {!sending && (
                                <>
                                    <button type='button' onClick={() => setDone(false)} className='px-4 h-10 rounded-lg text-[13px] font-semibold text-[#7a5a1c] hover:bg-[#f6efdc] outline-none focus-visible:ring-2 focus-visible:ring-[#aa8840]' style={{ border: '1px solid #e1cd96' }}>הכן שוב</button>
                                    <button type='button' onClick={onClose} className='px-4 h-10 rounded-lg text-[13px] text-[#7a6a52] hover:bg-[#f6efdc] outline-none focus-visible:ring-2 focus-visible:ring-[#aa8840]'>סגור</button>
                                </>
                            )}
                        </>
                    )}
                    {error && loadState === 'ready' && (
                        <div className='basis-full px-3 py-2 rounded-lg text-[12.5px]' style={{ background: '#fff5f5', border: '1px solid #ffcdcd', color: '#b32424' }}>{error}</div>
                    )}
                </footer>
            </motion.div>

            {/* hidden capture stage, sized per item */}
            {stage && (
                <div
                    ref={stageRef}
                    aria-hidden
                    style={{
                        position: 'fixed', top: 0, left: -99999, width: stage.width, height: stage.height,
                        overflow: 'hidden', backgroundColor: '#ffffff', pointerEvents: 'none', direction: 'rtl',
                    }}
                >
                    {stageContent}
                </div>
            )}
        </div>,
        document.body,
    )
}
