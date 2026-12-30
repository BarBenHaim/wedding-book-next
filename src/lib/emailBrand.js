// src/lib/emailBrand.js — pure: the brand's e-mail frame (parchment card, the Tales header picture, navy
// footer) and its parts, for the e-mails that use the 30.12 look. Tables and inline styles only: no
// background images (Outlook drops them), every picture a plain JPG/PNG from /email.

import { EMAIL_ASSET_BASE } from './brandAssets'

export const NAVY = '#16245E'
export const BLUE = '#1E39A2'
export const GOLD = '#B8891C'
export const GOLD_LINE = '#DDBE7A'
export const PAGE = '#F3E6C9'
export const CARD = '#FDF1DA'
export const SOFT = '#F8E7C3'
export const MUTED = '#5A5068'
export const FONT = "Arial,'Segoe UI',Helvetica,sans-serif"
export const SERIF = "'Frank Ruhl Libre','David Libre',David,'Times New Roman',serif"

export const esc = s =>
    String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

export const assetsOf = base => `${String(base || EMAIL_ASSET_BASE).replace(/\/+$/, '')}/email`

/** A button that survives Outlook. `solid`: navy with a gold edge; `outline`: navy on the card. */
export function brandButton(href, label, kind = 'solid') {
    const solid = kind === 'solid'
    const bg = solid ? NAVY : CARD
    const color = solid ? '#FFFFFF' : NAVY
    const border = solid ? `2px solid ${GOLD}` : `1.5px solid ${NAVY}`
    return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;"><tr><td align="center" bgcolor="${bg}" style="background:${bg};border-radius:999px;border:${border};mso-padding-alt:16px 40px;"><a href="${esc(href)}" style="display:inline-block;padding:16px 40px;font:700 17px/1.2 ${FONT};color:${color};text-decoration:none;border-radius:999px;">${label}</a></td></tr></table>`
}

export const olive = (assets, width = 130) =>
    `<img src="${assets}/olive.png" width="${width}" alt="" style="display:block;margin:0 auto;width:${width}px;max-width:60%;height:auto;border:0;">`

/** The gold pill above a headline. */
export const pill = text =>
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;"><tr><td style="border:1px solid ${GOLD};border-radius:999px;padding:7px 16px;font:700 13px/1 ${FONT};color:${GOLD};">${text}</td></tr></table>`

/** The whole e-mail: `rows` are the card's <tr> rows between the header picture and the footer. */
export function brandShell({ title, preheader = '', rows, assets }) {
    return `<!doctype html>
<html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="x-apple-disable-message-reformatting"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only"><title>${esc(title)}</title>
<style>
  @import url('https://fonts.googleapis.com/css2?family=Frank+Ruhl+Libre:wght@400;700&display=swap');
  body,table,td{-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;}
  img{-ms-interpolation-mode:bicubic;}
  @media (max-width:480px){ .wt-name{font-size:38px !important;} .wt-pad{padding-left:20px !important;padding-right:20px !important;} }
</style>
</head>
<body style="margin:0;padding:0;background:${PAGE};">
${preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:${PAGE};">${esc(preheader)}</div>` : ''}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${PAGE}" style="background:${PAGE};"><tr><td align="center" style="padding:20px 10px 28px;">
<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" align="center"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;direction:rtl;text-align:right;font-family:${FONT};color:${NAVY};">
  <tr><td>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${CARD}" style="background:${CARD};border-radius:22px;border:1px solid ${GOLD_LINE};overflow:hidden;">
      <tr><td style="padding:0;line-height:0;font-size:0;"><img src="${assets}/header-tales.jpg" width="600" alt="Wedding Tales" style="display:block;width:100%;max-width:600px;height:auto;border:0;font:700 22px ${SERIF};color:${BLUE};line-height:1.4;"></td></tr>
${rows}
      <tr><td align="center" bgcolor="${NAVY}" style="background:${NAVY};padding:24px 20px 22px;">
        <img src="${assets}/logo-tales-light.png" width="120" alt="Tales" style="display:block;margin:0 auto 10px;width:120px;height:auto;border:0;font:700 18px ${SERIF};color:#F7EBD3;">
        <div style="font:400 12px/1.6 ${FONT};color:#C9C3DE;">Wedding Tales · ספרי ברכות מהאירוע</div>
      </td></tr>
    </table>
  </td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body></html>`
}
