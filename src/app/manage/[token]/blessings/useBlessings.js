'use client'

// Everything the blessings page of a manage link does, shared by its two looks (./page.js and
// components/numa/Blessings.jsx). Photos go browser → Storage, and only the URL is sent to the API.

import { useCallback, useEffect, useRef, useState } from 'react'
import { ref as storageRef, uploadBytes, getDownloadURL } from 'firebase/storage'
import imageCompression from 'browser-image-compression'
import { storage } from '@/lib/firebaseClient'

const ORDER_SAVE_DELAY_MS = 900

const manageRequest = (token, payload) => fetch(`/api/manage/${encodeURIComponent(token)}`, payload
    ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }
    : { cache: 'no-store' })

function moveItem(list, from, to) {
    if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list
    const next = list.slice()
    const [item] = next.splice(from, 1)
    next.splice(to, 0, item)
    return next
}

export default function useBlessings(token, request = manageRequest) {
    const [status, setStatus] = useState('loading') // loading | invalid | error | ready
    const [wedding, setWedding] = useState(null)
    const [entries, setEntries] = useState([])
    const [editing, setEditing] = useState(null) // { id, name, text }
    const [busyId, setBusyId] = useState(null)
    const [confirmDelete, setConfirmDelete] = useState(null) // entry id
    const [trash, setTrash] = useState([]) // [{ entry, index }] deleted this visit, undoable
    const [toast, setToast] = useState(null) // { kind: 'ok' | 'err', text }
    const [orderState, setOrderState] = useState('idle') // idle | dirty | saving | saved | failed
    const orderTimer = useRef(null)
    const latestOrder = useRef([])
    const fileInput = useRef(null)
    const photoTarget = useRef(null)

    const api = useCallback(async (payload) => {
        const res = await request(token, payload)
        const data = await res.json().catch(() => ({}))
        if (res.status === 404 && data?.error === 'Link not found') { setStatus('invalid'); throw new Error('invalid') }
        if (!res.ok || !data?.ok) throw new Error(data?.error || `status ${res.status}`)
        return data
    }, [token, request])

    const load = useCallback(async () => {
        if (!token) return
        try {
            const res = await request(token)
            if (res.status === 404) { setStatus('invalid'); return }
            if (!res.ok) throw new Error(`status ${res.status}`)
            const json = await res.json()
            setWedding(json.wedding || null)
            const list = Array.isArray(json.entries) ? json.entries : []
            setEntries(list)
            latestOrder.current = list.map(e => e.id)
            // what was taken out on an earlier visit can still be put back
            setTrash((Array.isArray(json.removed) ? json.removed : []).map(entry => ({ entry })))
            setStatus('ready')
        } catch (err) {
            console.error('[manage] load failed', err)
            setStatus('error')
        }
    }, [token, request])

    useEffect(() => { load() }, [load])
    useEffect(() => () => { if (orderTimer.current) clearTimeout(orderTimer.current) }, [])
    useEffect(() => {
        if (!toast) return undefined
        const t = setTimeout(() => setToast(null), 3200)
        return () => clearTimeout(t)
    }, [toast])

    const say = (text, kind = 'ok') => setToast({ text, kind })

    // ── Order ───────────────────────────────────────────────────────
    const saveOrder = useCallback(async () => {
        const order = latestOrder.current
        setOrderState('saving')
        try {
            await api({ action: 'order', order })
            if (latestOrder.current !== order) return saveOrder()
            setOrderState('saved')
        } catch (err) {
            if (err.message !== 'invalid') setOrderState('failed')
        }
    }, [api])

    function applyOrder(next) {
        setEntries(next)
        latestOrder.current = next.map(e => e.id)
        setOrderState('dirty')
        if (orderTimer.current) clearTimeout(orderTimer.current)
        orderTimer.current = setTimeout(saveOrder, ORDER_SAVE_DELAY_MS)
    }

    function nudge(index, to) {
        if (to < 0 || to >= entries.length || to === index) return
        applyOrder(moveItem(entries, index, to))
    }

    // ── Edit ────────────────────────────────────────────────────────
    async function saveEdit() {
        if (!editing) return
        setBusyId(editing.id)
        try {
            const data = await api({ action: 'edit', entryId: editing.id, name: editing.name, text: editing.text })
            setEntries(prev => prev.map(e => (e.id === editing.id ? { ...e, name: data.name ?? e.name, text: data.text ?? e.text } : e)))
            setEditing(null)
            say('הברכה עודכנה')
        } catch (err) {
            if (err.message !== 'invalid') say('השמירה נכשלה, נסו שוב', 'err')
        } finally {
            setBusyId(null)
        }
    }

    // ── Photo ───────────────────────────────────────────────────────
    function pickPhoto(entryId) {
        photoTarget.current = entryId
        fileInput.current?.click()
    }

    async function onPhotoFile(file) {
        const entryId = photoTarget.current
        if (!file || !entryId || !wedding?.id) return
        setBusyId(entryId)
        try {
            const compressed = await imageCompression(file, { maxSizeMB: 4, maxWidthOrHeight: 3000, useWebWorker: true })
            const aspect = await new Promise(resolve => {
                const img = new Image()
                const url = URL.createObjectURL(compressed)
                img.onload = () => { resolve(img.naturalWidth / img.naturalHeight); URL.revokeObjectURL(url) }
                img.onerror = () => { resolve(null); URL.revokeObjectURL(url) }
                img.src = url
            })
            const path = `weddings/${wedding.id}/manage_${entryId}_${Date.now()}.jpg`
            const snap = await uploadBytes(storageRef(storage, path), compressed, { contentType: compressed.type || 'image/jpeg' })
            const url = await getDownloadURL(snap.ref)
            await api({ action: 'photo', entryId, imageUrl: url, imgAspect: aspect })
            setEntries(prev => prev.map(e => (e.id === entryId ? { ...e, imageUrl: url, photoReplaced: true, photoPosition: null, photoRotation: 0 } : e)))
            say('התמונה עודכנה')
        } catch (err) {
            if (err.message !== 'invalid') say('העלאת התמונה נכשלה, נסו שוב', 'err')
        } finally {
            setBusyId(null)
            photoTarget.current = null
            if (fileInput.current) fileInput.current.value = ''
        }
    }

    async function restorePhoto(entry) {
        setBusyId(entry.id)
        try {
            const data = await api({ action: 'restorePhoto', entryId: entry.id })
            setEntries(prev => prev.map(e => (e.id === entry.id ? { ...e, imageUrl: data.imageUrl || null, photoReplaced: false } : e)))
            say(entry.guestHadPhoto ? 'התמונה המקורית חזרה' : 'התמונה הוסרה')
        } catch (err) {
            if (err.message !== 'invalid') say('לא הצלחנו, נסו שוב', 'err')
        } finally {
            setBusyId(null)
        }
    }

    // ── Delete / undo ───────────────────────────────────────────────
    async function doDelete(entry) {
        const index = entries.findIndex(e => e.id === entry.id)
        setBusyId(entry.id)
        try {
            await api({ action: 'delete', entryId: entry.id })
            setEntries(prev => prev.filter(e => e.id !== entry.id))
            latestOrder.current = latestOrder.current.filter(id => id !== entry.id)
            setTrash(prev => [{ entry, index }, ...prev])
            setConfirmDelete(null)
        } catch (err) {
            if (err.message !== 'invalid') say('ההסרה נכשלה, נסו שוב', 'err')
        } finally {
            setBusyId(null)
        }
    }

    async function undoDelete(item) {
        setBusyId(item.entry.id)
        try {
            const data = await api({ action: 'undoDelete', entryId: item.entry.id })
            setTrash(prev => prev.filter(t => t.entry.id !== item.entry.id))
            // taken out on an earlier visit: only the server knows where it sat
            if (item.index === undefined) await load()
            else setEntries(prev => {
                const next = prev.slice()
                next.splice(Math.min(item.index, next.length), 0, data.entry || item.entry)
                latestOrder.current = next.map(e => e.id)
                return next
            })
            say('הברכה חזרה לספר')
        } catch (err) {
            if (err.message !== 'invalid') say('השחזור נכשל, נסו שוב', 'err')
        } finally {
            setBusyId(null)
        }
    }

    return {
        status, setStatus, wedding, entries, editing, setEditing, busyId, confirmDelete, setConfirmDelete,
        trash, toast, orderState, fileInput, load, nudge, applyOrder, saveOrder, saveEdit, pickPhoto, onPhotoFile,
        restorePhoto, doDelete, undoDelete,
    }
}
