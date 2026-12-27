// What the Numa screens ask of the server. /numa/preview gives the same screens a pretend one (previewApi.js),
// so Firebase is loaded only when a real screen needs it.

const json = async (url, body) => {
    const res = await fetch(url, body
        ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
        : { cache: 'no-store' })
    const data = await res.json().catch(() => ({}))
    return { ...data, ok: res.ok && data.ok !== false, status: res.status }
}
const manage = token => `/api/manage/${encodeURIComponent(token)}`

export const liveApi = {
    openBook: input => json('/api/numa/open', input),
    keepPhone: (token, phone) => json('/api/numa/phone', { token, phone }),

    home: token => json(`${manage(token)}?home=1`),
    entries: token => json(manage(token)),
    hide: (token, entryId) => json(manage(token), { action: 'delete', entryId }),
    unhide: (token, entryId) => json(manage(token), { action: 'undoDelete', entryId }),
    stamp: (weddingId, event) => { json('/api/log-event', { weddingId, event }).catch(() => {}) },

    /** 'saved', 'pending' (slow line, still on its way) or 'failed'. */
    async sendBlessing(weddingId, { name, text, file }) {
        const [{ enqueue, genId }, { createGuestEditToken }, { sendBlessing }, { uploadQueuedEntry }] = await Promise.all([
            import('@/lib/offlineQueue'), import('@/lib/guestEditCapability'), import('@/lib/firstBlessing'), import('@/lib/uploadEntry'),
        ])
        let image = file || null
        if (file) {
            try {
                const compress = (await import('browser-image-compression')).default
                const small = await compress(file, { maxSizeMB: 1.5, maxWidthOrHeight: 2560, initialQuality: 0.92, useWebWorker: true, fileType: 'image/jpeg' })
                if (small.size < file.size) image = small
            } catch {
                // the original goes; the storage rule takes pictures up to 8 MB
            }
        }
        const entry = { id: genId(), editToken: createGuestEditToken(), weddingId, name, text, image }
        // a photo takes longer than the words alone
        let kept = false, error = null
        const how = await sendBlessing(entry, {
            budgetMs: image ? 30_000 : 8_000,
            keep: async e => { await enqueue(e); kept = true },
            upload: async e => {
                try { await uploadQueuedEntry(e) } catch (err) { error = err; throw err }
            },
        })
        // what the phone kept goes out later by itself: asking the guest to send again would put it in twice
        const refused = /permission|unauthor/i.test(error?.message || '')
        return how === 'failed' && kept && !refused ? 'pending' : how
    },

    /** Sends what an earlier visit could not. */
    async flush(weddingId) {
        const { flushQueue } = await import('@/lib/uploadEntry')
        await flushQueue(weddingId)
    },
}
