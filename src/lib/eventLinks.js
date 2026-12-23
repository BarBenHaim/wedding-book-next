// Links to an event's own pages, built in one place so the first e-mail and
// the personal area point at the same address.

const SITE = 'https://app.weddingtales.co.il'

/** What the QR on the sign opens: the page where a guest writes. */
export function signGuestLink(weddingId, w) {
    return w?.slug ? `${SITE}/w/${w.slug}?go=photo` : `${SITE}/wedding/${weddingId}/photo`
}

// The printable "ברכו את" sign (portal/PosterSheet.jsx). It opens without
// signing in: the event document is publicly readable and the portal shows
// the sign before anything asks for a login.
export function eventSignUrl(baseUrl, weddingId) {
    const base = String(baseUrl || '').replace(/\/+$/, '')
    return `${base}/wedding/${encodeURIComponent(String(weddingId))}/portal?view=poster`
}
