// src/lib/brandAssets.js — pure: where the brand pictures live, for e-mails (which need absolute URLs).

export const EMAIL_ASSET_BASE = 'https://app.weddingtales.co.il'

// The Tales logo (5_tales). A new file name, not /email/logo.png: Gmail and other clients cache a
// picture by its address, so an old address keeps showing the old wordmark for a while.
export const EMAIL_LOGO_URL = `${EMAIL_ASSET_BASE}/email/logo-tales.png`

/** The logo as an e-mail header cell's content. The alt text is the name, for clients that block images. */
export function emailLogoImg(width = 200) {
    return `<img src="${EMAIL_LOGO_URL}" width="${width}" alt="Wedding Tales" style="display:block;margin:0 auto;width:${width}px;max-width:100%;height:auto;border:0;font:800 22px Arial,sans-serif;color:#1E39A2;">`
}
