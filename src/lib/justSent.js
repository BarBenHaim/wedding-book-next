// The blessing the guest has just sent, kept in memory so the thank-you screen can show its
// page at once, without waiting for the upload. A reload loses it, and the screen reads the
// saved entry instead.

let last = null

export function keepSent({ id, name, text, image } = {}) {
    if (!id) return
    last = {
        id,
        name: (name || '').trim(),
        text: text || '',
        imageUrl: image && typeof URL !== 'undefined' && URL.createObjectURL ? URL.createObjectURL(image) : null,
    }
}

export function sentPage(id) {
    return id && last?.id === id ? last : null
}
