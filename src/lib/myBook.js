// Small rules of /api/auth/my-book, kept pure so they are testable.

/** A Firestore document id as this app makes them: letters, digits, - and _. */
export function isSafeBookId(id) {
    return typeof id === 'string' && /^[A-Za-z0-9_-]{6,64}$/.test(id)
}

/** The path of a manage link (`https://…/manage/<token>`), or null for anything else. */
export function managePathOf(url) {
    try {
        const { pathname } = new URL(url)
        return /^\/manage\/[A-Za-z0-9_-]+$/.test(pathname) ? pathname : null
    } catch {
        return null
    }
}

/** Where the browser goes with the answer: only a manage link or the list of books, never elsewhere. */
export function landingOf(answer) {
    const path = answer?.path
    if (path === '/my') return path
    return typeof path === 'string' && /^\/manage\/[A-Za-z0-9_-]+$/.test(path) ? path : null
}
