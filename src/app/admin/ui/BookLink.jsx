'use client'

// The one link of a book (/manage/[token]): send it to the owner, or change the cover through it.
// An event that has no link yet gets one the first time a button is pressed, never just by looking.

import { useEffect, useState } from 'react'
import { BookImage, Copy, MessageCircle } from 'lucide-react'
import { MANAGE_SCOPE, manageLinkMessage } from '@/lib/manageLinks'
import { adminApi } from './api'
import k from './kit.module.css'
import w from './windows.module.css'

export default function BookLink({ weddingId, ownerName, phone }) {
    const [link, setLink] = useState(undefined) // undefined = not read yet, null = none, else the address
    const [busy, setBusy] = useState(false)
    const [note, setNote] = useState('')
    const [tries, setTries] = useState(0)

    useEffect(() => {
        let alive = true
        setLink(undefined)
        setNote('')
        adminApi(`/api/admin/arrange-links?weddingId=${encodeURIComponent(weddingId)}&scope=${MANAGE_SCOPE}`)
            .then(data => { if (alive) setLink(data.links?.[0]?.link || null) })
            .catch(() => { if (alive) setNote('failed') })
        return () => { alive = false }
    }, [weddingId, tries])

    const message = url => manageLinkMessage({ ownerName, link: url })

    // The tab is opened on the press itself; a phone blocks one opened after waiting for the server.
    async function open(address) {
        if (busy) return
        const tab = window.open('', '_blank')
        setBusy(true)
        setNote('')
        try {
            let url = link
            if (!url) {
                url = (await adminApi('/api/admin/arrange-links', { weddingId, scope: MANAGE_SCOPE })).link
                setLink(url)
            }
            if (tab) {
                tab.opener = null
                tab.location.href = address(url)
            } else {
                window.location.assign(address(url))
            }
        } catch {
            tab?.close()
            setNote('failed')
        } finally {
            setBusy(false)
        }
    }

    const send = url => `https://wa.me/${phone || ''}?text=${encodeURIComponent(message(url))}`
    const copy = () => navigator.clipboard?.writeText(link).then(() => setNote('copied')).catch(() => {})
    const waiting = busy || link === undefined

    return (
        <div>
            <div className={w.actions}>
                <button type='button' className={k.button} disabled={waiting} onClick={() => open(send)}>
                    <MessageCircle size={19} aria-hidden='true' />לשלוח לו את הקישור
                </button>
                <button type='button' className={k.quiet} disabled={waiting} onClick={() => open(url => `${url}?cover=1`)}>
                    <BookImage size={17} aria-hidden='true' />כריכה
                </button>
                {link && (
                    <button type='button' className={k.quiet} onClick={copy}>
                        <Copy size={16} aria-hidden='true' />{note === 'copied' ? 'הועתק' : 'העתקה'}
                    </button>
                )}
                {note === 'failed' && (
                    <span data-ok='false' role='alert'>
                        לא הצליח. <button type='button' className={k.quiet} onClick={() => { setNote(''); setTries(n => n + 1) }}>לנסות שוב</button>
                    </span>
                )}
            </div>
        </div>
    )
}
