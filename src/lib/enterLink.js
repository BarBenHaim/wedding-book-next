// src/lib/enterLink.js — pure: a signed "enter my book" link. No Firebase, no Next, no mailer.
//
// The first e-mail and the login page's "send me a link" both carry one. It
// signs a customer in with one tap, with no password to type or remember.
// The link holds only the account id and an expiry, signed with a server
// secret; /api/auth/enter checks it and mints a Firebase custom token.
//
// It works like the password the first e-mail already carried: whoever holds
// the e-mail can enter. It expires, and it only ever opens that account.

import { createHmac, timingSafeEqual } from 'crypto'

export const ENTER_TTL_MS = 30 * 24 * 60 * 60 * 1000 // the first e-mail is read days later
export const LOGIN_LINK_TTL_MS = 60 * 60 * 1000 // a link asked for on the login page: an hour

const b64 = s => Buffer.from(s, 'utf8').toString('base64url')
const unb64 = s => Buffer.from(s, 'base64url').toString('utf8')
const sign = (data, secret) => createHmac('sha256', secret).update(data).digest('base64url')

/**
 * The signing secret: its own variable, on purpose. It used to fall back to the
 * WooCommerce webhook secret, but WordPress holds that one too, and whoever has
 * the signing secret can sign in as anyone. No secret means no links (the e-mail
 * then points at the login page and /login shows the password form).
 */
export function enterSecret(env = process.env) {
    return env.ENTER_LINK_SECRET || ''
}

/** A token for one account, or '' when there is no secret to sign with. */
export function signEnterToken(uid, { secret, now = Date.now(), ttlMs = ENTER_TTL_MS } = {}) {
    if (!uid || !secret) return ''
    const body = b64(JSON.stringify({ u: String(uid), e: now + ttlMs }))
    return `${body}.${sign(body, secret)}`
}

/** { ok: true, uid } for a good token; { ok: false, reason } otherwise. */
export function verifyEnterToken(token, { secret, now = Date.now() } = {}) {
    if (!secret) return { ok: false, reason: 'no-secret' }
    if (typeof token !== 'string' || token.length > 600) return { ok: false, reason: 'malformed' }
    const [body, sig, extra] = token.split('.')
    if (!body || !sig || extra !== undefined) return { ok: false, reason: 'malformed' }
    const want = Buffer.from(sign(body, secret))
    const got = Buffer.from(sig)
    if (want.length !== got.length || !timingSafeEqual(want, got)) return { ok: false, reason: 'bad-signature' }
    let data
    try {
        data = JSON.parse(unb64(body))
    } catch {
        return { ok: false, reason: 'malformed' }
    }
    if (!data || typeof data.u !== 'string' || !data.u || !Number.isFinite(data.e)) return { ok: false, reason: 'malformed' }
    if (now > data.e) return { ok: false, reason: 'expired' }
    return { ok: true, uid: data.u }
}

export function enterUrl(origin, token) {
    const base = String(origin || '').replace(/\/+$/, '')
    return `${base}/enter?t=${encodeURIComponent(token)}`
}

import { NAVY, GOLD, CARD, GOLD_LINE, SOFT, MUTED, FONT, SERIF, esc, assetsOf, brandButton, olive, pill, brandShell } from './emailBrand'

const KEEP_IT = 'הקישור נכנס בלי סיסמה. מי שמקבל אותו יכול לערוך את הספר, אז לא להעביר אותו לאורחים.'
const IN_THE_LINK = 'שולחים ממנו לאורחים, רואים כל ברכה שנכנסת, משנים כריכה ומתקנים ברכות ותמונות.'

const note = text => `<tr><td class="wt-pad" style="padding:6px 30px 10px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${SOFT}" style="background:${SOFT};border-radius:14px;border-right:4px solid ${GOLD};"><tr><td style="padding:14px 18px;text-align:right;font:700 15px/1.65 ${FONT};color:${NAVY};">${text}</td></tr></table>
      </td></tr>`

const ignore = extra => `<tr><td class="wt-pad" align="center" style="padding:10px 34px 28px;font:400 13.5px/1.6 ${FONT};color:${MUTED};">${extra ? `${extra} ` : ''}לא ביקשתם? אפשר להתעלם מהמייל.</td></tr>`

// The book starts with its blessings (the owner, 30.12: never a default cover before one is designed):
// its newest real blessings as quote cards, or a gentle line while it waits for the first one.
const countLine = n => (n === 1 ? 'ברכה אחת כבר בספר' : `${n} ברכות כבר בספר`)

function blessingCards(b, { small = false } = {}) {
    const list = (b.blessings || []).filter(x => x && x.text)
    if (!list.length) {
        return `<tr><td class="wt-pad" style="padding:${small ? '4px 8px 14px' : '18px 34px 4px'};">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px dashed ${GOLD_LINE};border-radius:16px;"><tr><td align="center" style="padding:18px 18px;font:400 ${small ? 15 : 16}px/1.65 ${SERIF};color:${MUTED};">הספר מחכה לברכה הראשונה.<br>שולחים לאורחים את הקישור מדף הניהול, והברכות יופיעו כאן.</td></tr></table>
      </td></tr>`
    }
    const n = Math.max(Number(b.count) || 0, list.length)
    const quotes = list.map(x => `<tr><td style="padding:0 0 12px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFFDF8" style="background:#FFFDF8;border-radius:16px;border:1px solid ${GOLD_LINE};"><tr><td style="padding:16px 20px 16px;text-align:right;">
            <div style="font:700 34px/0.6 ${SERIF};color:${GOLD};height:18px;">&#8221;</div>
            <div style="font:400 ${small ? 16 : 18}px/1.65 ${SERIF};color:${NAVY};">${esc(x.text)}</div>
            ${x.name ? `<div style="padding-top:8px;font:700 14px/1.4 ${FONT};color:${GOLD};">${esc(x.name)}</div>` : ''}
          </td></tr></table>
        </td></tr>`).join('\n')
    return `<tr><td class="wt-pad" style="padding:${small ? '4px 8px 6px' : '18px 30px 4px'};">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr><td align="center" style="padding:0 0 12px;font:700 14px/1.4 ${FONT};color:${GOLD};letter-spacing:.3px;">${countLine(n)}${small ? '' : ` · ${list.length > 1 ? 'האחרונות שנכנסו' : 'האחרונה שנכנסה'}`}</td></tr>
          ${quotes}
        </table>
      </td></tr>`
}

/**
 * { subject, html, text } — the e-mail the login page sends.
 *
 * `books`: the account's own books that have a manage link ({ title, manageUrl, count, blessings }). With one,
 * the e-mail is that book: its name, its newest blessings and the manage button. With several, a card for each. With none
 * (or when the links could not be made) it carries the sign-in link `url`, as before.
 */
export function enterLinkEmail({ email, url, books = [], assetBase } = {}) {
    const assets = assetsOf(assetBase)
    const mine = (books || []).filter(b => b && b.manageUrl)

    if (mine.length === 1) {
        const [b] = mine
        const title = b.title ? `ספר הברכות של ${b.title}` : 'ספר הברכות שלכם'
        const rows = `
      <tr><td align="center" style="padding:6px 24px 10px;">${pill('הקישור לספר שלכם')}</td></tr>
      ${b.title ? `<tr><td align="center" style="padding:14px 28px 0;font:700 20px/1.3 ${SERIF};color:${GOLD};">ספר הברכות של</td></tr>
      <tr><td class="wt-name" align="center" style="padding:2px 24px 0;font:700 46px/1.12 ${SERIF};color:${NAVY};">${esc(b.title)}</td></tr>`
        : `<tr><td align="center" style="padding:14px 24px 0;font:700 38px/1.15 ${SERIF};color:${NAVY};">ספר הברכות שלכם</td></tr>`}
      <tr><td align="center" style="padding:14px 0 0;">${olive(assets, 130)}</td></tr>
      ${blessingCards(b)}
      <tr><td class="wt-pad" align="center" style="padding:16px 40px 24px;font:400 17px/1.65 ${FONT};color:${MUTED};">ביקשתם להיכנס לספר. הכול בקישור אחד: ${IN_THE_LINK}</td></tr>
      <tr><td style="padding:0 24px 28px;">${brandButton(b.manageUrl, 'לניהול הספר')}</td></tr>
      ${note(KEEP_IT)}
      ${ignore('')}`
        const html = brandShell({ title, preheader: 'הקישור לניהול הספר: שולחים לאורחים, רואים ברכות ובוחרים עיצוב.', rows, assets })
        const text = [`ביקשתם להיכנס ל${title}.`, '', `לניהול הספר: ${b.manageUrl}`, '', KEEP_IT, 'לא ביקשתם? אפשר להתעלם מהמייל.'].join('\n')
        return { subject: b.title ? `הקישור לניהול ספר הברכות של ${b.title}` : 'הקישור לניהול ספר הברכות שלכם', html, text }
    }

    if (mine.length > 1) {
        const cards = mine.map(b => `<tr><td class="wt-pad" style="padding:0 26px 14px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${CARD}" style="background:${CARD};border-radius:18px;border:1px solid ${GOLD_LINE};"><tr><td style="padding:20px 18px 22px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
            <tr><td align="center" style="padding:4px 10px 0;font:700 15px/1.3 ${SERIF};color:${GOLD};">ספר הברכות של</td></tr>
            <tr><td align="center" style="padding:2px 10px 14px;font:700 30px/1.15 ${SERIF};color:${NAVY};">${esc(b.title || 'האירוע')}</td></tr>
            ${blessingCards({ ...b, blessings: (b.blessings || []).slice(0, 1) }, { small: true })}
            <tr><td>${brandButton(b.manageUrl, 'לניהול הספר')}</td></tr>
          </table>
        </td></tr></table>
      </td></tr>`).join('\n')
        const rows = `
      <tr><td align="center" style="padding:6px 24px 10px;">${pill('הקישורים לספרים שלכם')}</td></tr>
      <tr><td align="center" style="padding:4px 24px 0;font:700 36px/1.15 ${SERIF};color:${NAVY};">הספרים שלכם</td></tr>
      <tr><td align="center" style="padding:14px 0 0;">${olive(assets, 120)}</td></tr>
      <tr><td class="wt-pad" align="center" style="padding:14px 40px 22px;font:400 17px/1.65 ${FONT};color:${MUTED};">לכל ספר קישור משלו: ${IN_THE_LINK}</td></tr>
      ${cards}
      ${note(KEEP_IT)}
      ${ignore('')}`
        const html = brandShell({ title: 'הספרים שלכם', preheader: 'הקישורים לניהול הספרים שלכם.', rows, assets })
        const text = ['ביקשתם להיכנס לספרים שלכם ב-Wedding Tales.', '', ...mine.map(b => `${b.title || 'ספר'}: ${b.manageUrl}`), '', KEEP_IT, 'לא ביקשתם? אפשר להתעלם מהמייל.'].join('\n')
        return { subject: 'הקישורים לניהול הספרים שלכם', html, text }
    }

    const rows = `
      <tr><td align="center" style="padding:6px 24px 10px;">${pill('כניסה בלי סיסמה')}</td></tr>
      <tr><td align="center" style="padding:4px 24px 0;font:700 36px/1.15 ${SERIF};color:${NAVY};">הכניסה שלכם לספר</td></tr>
      <tr><td align="center" style="padding:14px 0 0;">${olive(assets, 120)}</td></tr>
      <tr><td class="wt-pad" align="center" style="padding:16px 40px 24px;font:400 17px/1.65 ${FONT};color:${MUTED};">ביקשתם קישור כניסה לחשבון <span dir="ltr">${esc(email)}</span>. לוחצים, ונכנסים. בלי סיסמה.</td></tr>
      <tr><td style="padding:0 24px 26px;">${brandButton(url, 'כניסה לספר שלי')}</td></tr>
      ${ignore('הקישור תקף לשעה.')}`
    const html = brandShell({ title: 'הכניסה שלכם ל-Wedding Tales', preheader: 'קישור כניסה לחשבון, בלי סיסמה.', rows, assets })
    const text = `ביקשתם קישור כניסה ל-Wedding Tales (${email}).\nלכניסה בלחיצה אחת: ${url}\nהקישור תקף לשעה. לא ביקשתם? אפשר להתעלם מהמייל.`
    return { subject: 'הכניסה שלכם ל-Wedding Tales', html, text }
}
