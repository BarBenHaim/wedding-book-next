// Fetch and decode a picture before it is shown, so nothing appears half drawn. Browser only.

const seen = new Map()

export function preloadImage(url) {
    if (!seen.has(url)) {
        const img = new Image()
        img.src = url
        // a picture that fails is tried again next time
        seen.set(url, img.decode().catch(() => { seen.delete(url) }))
    }
    return seen.get(url)
}

/** Resolves when all are ready, or after `wait` ms: a slow line must not leave the screen empty. */
export function allLoaded(urls, wait = 4000) {
    return Promise.race([
        Promise.all(urls.filter(Boolean).map(preloadImage)),
        new Promise(done => setTimeout(done, wait)),
    ])
}
