// src/lib/welcomeEmail.js — pure: the first e-mail after a paid order, and after a book opened free (`free`).
// No Firebase, no Next, no mailer.
//
// It goes to the owner of the book and carries one link, the book's management page
// (/manage/<token>): sending it to guests, the sign and the rest are inside. When that
// link could not be made (`manageUrl` is empty) the e-mail carries the separate links
// it had before, so a paid order is never left without a way in.
//
// 30.12 design: the brand's parchment, navy and gold (the Tales logo, the Jerusalem page theme's
// watercolour and the olive branch), for every kind of event. Built from tables and inline styles
// because mail clients ignore most of modern CSS: no background images (Outlook drops them), every
// picture a plain JPG/PNG from /email with its own colour behind it, a serif headline that falls
// back to the system Hebrew serif. The owner's approved words are kept as they were.

import { EMAIL_ASSET_BASE } from './brandAssets'

const NAVY = '#16245E' // headline and buttons
const BLUE = '#1E39A2' // the logo's blue
const GOLD = '#B8891C' // the logo's gold, a shade darker for text on parchment
const GOLD_LINE = '#DDBE7A'
const PAGE = '#F3E6C9' // around the card
const CARD = '#FDF1DA' // the card; the header picture fades into it
const SOFT = '#F8E7C3' // notes inside the card
const MUTED = '#5A5068'
const FONT = "Arial,'Segoe UI',Helvetica,sans-serif"
const SERIF = "'Frank Ruhl Libre','David Libre',David,'Times New Roman',serif"

export const SUPPORT_WHATSAPP = 'https://wa.me/972515350253'

export const escapeHtml = s =>
    String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

// A button that survives Outlook: a padded table cell with a link inside. `solid` is navy with a
// gold edge; `outline` is navy on the card.
function button(href, label, kind = 'solid') {
    const solid = kind === 'solid'
    const bg = solid ? NAVY : CARD
    const color = solid ? '#FFFFFF' : NAVY
    const border = solid ? `2px solid ${GOLD}` : `1.5px solid ${NAVY}`
    return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;"><tr><td align="center" bgcolor="${bg}" style="background:${bg};border-radius:999px;border:${border};mso-padding-alt:16px 40px;"><a href="${href}" style="display:inline-block;padding:16px 40px;font:700 17px/1.2 ${FONT};color:${color};text-decoration:none;border-radius:999px;">${label}</a></td></tr></table>`
}

const olive = (assets, width = 130) =>
    `<img src="${assets}/olive.png" width="${width}" alt="" style="display:block;margin:0 auto;width:${width}px;max-width:60%;height:auto;border:0;">`

// A thin gold rule with the olive branch on it, between parts of the card.
const divider = assets => `<tr><td style="padding:6px 40px 4px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
  <td width="36%" style="border-bottom:1px solid ${GOLD_LINE};font-size:1px;line-height:1px;">&nbsp;</td>
  <td align="center" style="padding:0 10px;">${olive(assets, 92)}</td>
  <td width="36%" style="border-bottom:1px solid ${GOLD_LINE};font-size:1px;line-height:1px;">&nbsp;</td>
</tr></table></td></tr>`

function stepCard({ n, title, text, thumb, action, extra }) {
    const img = thumb
        ? `<td width="104" valign="top" style="padding:0 0 0 16px;"><img src="${thumb.src}" width="104" alt="${escapeHtml(thumb.alt)}" style="display:block;width:104px;height:auto;border-radius:10px;border:1px solid ${GOLD_LINE};"></td>`
        : ''
    return `
<tr><td style="padding:0 22px 14px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFFDF8" style="background:#FFFDF8;border-radius:18px;border:1px solid ${GOLD_LINE};">
    <tr><td style="padding:20px 20px 22px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
        ${img}
        <td valign="top" style="text-align:right;">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 8px;"><tr>
            <td width="30" height="30" align="center" style="width:30px;height:30px;border-radius:15px;border:1.5px solid ${GOLD};font:700 15px/28px ${SERIF};color:${GOLD};">${n}</td>
            <td style="padding:0 10px 0 0;font:700 21px/1.25 ${SERIF};color:${NAVY};">${title}</td>
          </tr></table>
          <p style="margin:0;font:400 15px/1.65 ${FONT};color:${MUTED};">${text}</p>
        </td>
      </tr></table>
      ${extra || ''}
      <div style="margin-top:16px;">${action}</div>
    </td></tr>
  </table>
</td></tr>`
}

// What the one link opens, as the list in the e-mail names it.
const IN_THE_LINK = ['שליחה לאורחים בוואטסאפ', 'צפייה בספר', 'שינוי כריכה', 'תיקון ברכות ותמונות']
const ONE_LINK = 'הכול נמצא בקישור אחד: שולחים ממנו לאורחים, והם כותבים ברכה ומוסיפים תמונה.'
const KEEP_IT = 'הקישור נכנס בלי סיסמה. מי שמקבל אותו יכול לערוך את הספר, אז לא להעביר אותו לאורחים.'
const APP_TIP = 'טיפ: את הברכות הכי כיף לראות נכנסות בזמן אמת'
const KEEPSAKE = 'כל הברכות והתמונות בספר אחד, לקרוא שוב גם בעוד הרבה שנים.'

// What a depositor does now (the funnel audit, 30.12).
const nextSteps = deposit => [
    'שולחים את הקישור לקבוצת המשפחה בוואטסאפ',
    'עוקבים אחרי הברכות שנכנסות',
    `מאשרים את העמודים ומשלמים ${deposit.balanceDue ? `${deposit.balanceDue} ₪` : 'את היתרה'} לפני ההדפסה`,
]
const DELIVERY = 'האלבום מגיע עד הבית תוך כ־14 ימי עסקים מאישור ההדפסה.'

// The list of what is in the link: a gold check in its own cell, so the lines align in every client.
const oneLinkList = () => `
  <tr><td style="padding:8px 34px 4px;text-align:center;font:700 23px/1.3 ${SERIF};color:${NAVY};">מה יש בקישור</td></tr>
  <tr><td class="wt-pad" style="padding:8px 40px 6px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
      ${IN_THE_LINK.map(line => `<tr>
        <td width="30" valign="top" style="padding:9px 0;border-bottom:1px solid #EEDDB6;font:700 16px/1.5 ${FONT};color:${GOLD};">&#10003;</td>
        <td style="padding:9px 0;border-bottom:1px solid #EEDDB6;text-align:right;font:400 17px/1.5 ${FONT};color:${NAVY};">${line}</td>
      </tr>`).join('\n      ')}
    </table>
  </td></tr>
  <tr><td class="wt-pad" style="padding:18px 30px 8px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${SOFT}" style="background:${SOFT};border-radius:14px;border-right:4px solid ${GOLD};"><tr><td style="padding:14px 18px;text-align:right;font:700 15px/1.65 ${FONT};color:${NAVY};">${KEEP_IT}</td></tr></table>
  </td></tr>`

export function renderWelcomeEmail({
    baseUrl,
    assetBase,
    name,
    email,
    setPasswordUrl,
    bookTitle,
    guestUrl,
    whatsappUrl,
    posterUrl,
    loginUrl,
    viewerUrl,
    manageUrl,
    deposit,
    free = false,
    appUrl,
}) {
    const assets = `${String(assetBase || baseUrl || EMAIL_ASSET_BASE).replace(/\/+$/, '')}/email`
    const title = bookTitle ? `ספר הברכות של ${bookTitle}` : 'ספר הברכות שלכם'
    const subject = bookTitle
        ? `ספר הברכות של ${bookTitle} נפתח. שולחים לאורחים?`
        : 'ספר הברכות שלכם נפתח. שולחים לאורחים?'
    const preheader = manageUrl
        ? 'קישור אחד לניהול הספר: משם שולחים לאורחים, צופים בספר ומתקנים ברכות.'
        : 'הקישור לאורחים מוכן. שליחה אחת בוואטסאפ, והברכות מתחילות להיכנס.'

    // The headline: the event's name large in the navy serif, "ספר הברכות של" above it in gold.
    const headline = bookTitle
        ? `<tr><td align="center" style="padding:4px 28px 0;font:700 20px/1.3 ${SERIF};color:${GOLD};">ספר הברכות של</td></tr>
      <tr><td class="wt-name" align="center" style="padding:2px 24px 0;font:700 46px/1.12 ${SERIF};color:${NAVY};">${escapeHtml(bookTitle)}</td></tr>
      <tr><td align="center" style="padding:6px 28px 0;font:400 21px/1.3 ${SERIF};color:${NAVY};">נפתח</td></tr>`
        : `<tr><td align="center" style="padding:4px 24px 0;font:700 38px/1.15 ${SERIF};color:${NAVY};">${escapeHtml(title)}<br>נפתח</td></tr>`

    const depositBlock = deposit
        ? `<tr><td class="wt-pad" style="padding:4px 30px 14px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#EAF3EC" style="background:#EAF3EC;border-radius:14px;border-right:4px solid #2E7D57;"><tr><td style="padding:14px 18px;text-align:right;font:400 15px/1.6 ${FONT};color:#173F2C;"><b>שילמתם מקדמה.</b> ${deposit.balanceDue ? `את ${deposit.balanceDue} ₪ הנותרים` : 'את היתרה'} משלמים רק כשהספר מוכן ואישרתם אותו להדפסה.<ol style="margin:12px 0 8px;padding:0 18px 0 0;">${nextSteps(deposit).map(step => `<li style="padding:3px 0;">${step}</li>`).join('')}</ol>${DELIVERY}</td></tr></table>
</td></tr>`
        : ''

    // No password travels by e-mail: the button above signs the owner in, and for
    // the next time there is the login page (a link by e-mail) or a password they
    // choose themselves (the phone app asks for one).
    const credentials = `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${SOFT}" style="background:${SOFT};border-radius:12px;margin-top:14px;"><tr><td style="padding:12px 16px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
    <tr><td style="padding:4px 0;font:400 14px/1.4 ${FONT};color:${MUTED};text-align:right;">המייל שלכם</td><td style="padding:4px 0;font:700 15px/1.4 ${FONT};color:${NAVY};text-align:left;direction:ltr;">${escapeHtml(email)}</td></tr>
    <tr><td colspan="2" style="padding:8px 0 2px;font:400 14px/1.6 ${FONT};color:${MUTED};text-align:right;">בפעם הבאה נכנסים עם המייל הזה: מבקשים קישור במסך הכניסה, או <a href="${setPasswordUrl}" style="color:${BLUE};font-weight:700;">בוחרים סיסמה</a> (צריך אותה לאפליקציה בטלפון).</td></tr>
  </table>
</td></tr></table>`

    const lead = manageUrl
        ? `<tr><td class="wt-pad" align="center" style="padding:16px 40px 24px;font:400 17px/1.65 ${FONT};color:${MUTED};">${ONE_LINK}</td></tr>
      <tr><td style="padding:0 24px 30px;">${button(manageUrl, 'לניהול הספר')}</td></tr>`
        : `<tr><td class="wt-pad" align="center" style="padding:16px 36px 24px;font:400 17px/1.65 ${FONT};color:${MUTED};">עכשיו נשאר דבר אחד: לשלוח לאורחים את הקישור.<br>הם כותבים ברכה ומוסיפים תמונה, בשתי דקות מהטלפון.</td></tr>
      <tr><td style="padding:0 24px 12px;">${button(whatsappUrl, 'שליחה לאורחים בוואטסאפ')}</td></tr>
      <tr><td align="center" style="padding:6px 24px 28px;font:400 13px/1.5 ${FONT};color:${MUTED};direction:ltr;word-break:break-all;"><a href="${guestUrl}" style="color:${BLUE};text-decoration:underline;">${escapeHtml(guestUrl.replace(/^https?:\/\//, ''))}</a></td></tr>`

    const cards = manageUrl ? '' : `${divider(assets)}<tr><td style="padding:8px 26px 14px;text-align:center;font:700 23px/1.3 ${SERIF};color:${NAVY};">מה יש בפנים</td></tr>

  ${stepCard({
      n: 1,
      title: 'הקישור לאורחים',
      text: 'בלי אפליקציה ובלי הרשמה. אפשר לשלוח אותו כבר עכשיו, וגם אחרי האירוע.',
      thumb: { src: `${assets}/mail-guest.jpg`, alt: 'עמוד הברכה של האורחים' },
      action: button(guestUrl, 'פתיחת הקישור', 'outline'),
  })}

  ${stepCard({
      n: 2,
      title: 'האזור האישי',
      text: 'שם רואים כל ברכה שנכנסת, מעלים תמונה לכריכה, בוחרים עיצוב ומאשרים את העמודים לפני ההדפסה. הכפתור מכניס אתכם בלחיצה אחת.',
      extra: credentials,
      action: `${button(loginUrl, 'כניסה לאזור האישי')}<p style="margin:12px 0 0;text-align:center;font:400 14px/1.5 ${FONT};"><a href="${viewerUrl}" style="color:${BLUE};text-decoration:underline;">צפייה בספר, בלי להתחבר</a></p>`,
  })}`

    const html = `<!doctype html>
<html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="x-apple-disable-message-reformatting"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only"><title>${escapeHtml(title)}</title>
<style>
  @import url('https://fonts.googleapis.com/css2?family=Frank+Ruhl+Libre:wght@400;700&display=swap');
  body,table,td{-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;}
  img{-ms-interpolation-mode:bicubic;}
  @media (max-width:480px){ .wt-name{font-size:38px !important;} .wt-pad{padding-left:20px !important;padding-right:20px !important;} }
</style>
</head>
<body style="margin:0;padding:0;background:${PAGE};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:${PAGE};">${preheader}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${PAGE}" style="background:${PAGE};"><tr><td align="center" style="padding:20px 10px 28px;">
<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" align="center"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;direction:rtl;text-align:right;font-family:${FONT};color:${NAVY};">
  <tr><td>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${CARD}" style="background:${CARD};border-radius:22px;border:1px solid ${GOLD_LINE};overflow:hidden;">
      <tr><td style="padding:0;line-height:0;font-size:0;"><img src="${assets}/header-tales.jpg" width="600" alt="Wedding Tales" style="display:block;width:100%;max-width:600px;height:auto;border:0;font:700 22px ${SERIF};color:${BLUE};line-height:1.4;"></td></tr>

      <tr><td align="center" style="padding:6px 24px 14px;">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="border:1px solid ${GOLD};border-radius:999px;padding:7px 16px;font:700 13px/1 ${FONT};color:${GOLD};">${free ? 'מזל טוב!' : '&#10003;&nbsp; ההזמנה התקבלה'}</td></tr></table>
      </td></tr>
      ${headline}
      <tr><td align="center" style="padding:14px 0 0;">${olive(assets, 130)}</td></tr>
      ${lead}

      ${depositBlock}

      ${manageUrl ? `${divider(assets)}${oneLinkList()}` : cards}

      <tr><td class="wt-pad" style="padding:22px 30px 6px;">
        <img src="${assets}/keepsake.jpg" width="540" alt="מדפדפות בספר הברכות" style="display:block;width:100%;max-width:540px;height:auto;border:0;border-radius:16px;">
      </td></tr>
      <tr><td class="wt-pad" align="center" style="padding:12px 40px 24px;font:400 18px/1.6 ${SERIF};color:${NAVY};">${KEEPSAKE}</td></tr>

      ${appUrl ? `<tr><td class="wt-pad" align="center" style="padding:0 30px 10px;font:400 15px/1.7 ${FONT};color:${MUTED};">${APP_TIP} <a href="${appUrl}" style="color:${BLUE};font-weight:700;">באפליקציה שלנו</a>.</td></tr>` : ''}
      <tr><td class="wt-pad" align="center" style="padding:0 30px 30px;font:400 15px/1.7 ${FONT};color:${MUTED};">משהו לא ברור? עונים למייל הזה, או <a href="${SUPPORT_WHATSAPP}" style="color:${BLUE};font-weight:700;">כותבים לנו בוואטסאפ</a>.</td></tr>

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

    const depositText = deposit
        ? ['', `שילמתם מקדמה. ${deposit.balanceDue ? `את ${deposit.balanceDue} ₪ הנותרים` : 'את היתרה'} משלמים רק כשהספר מוכן ואישרתם אותו להדפסה.`, '', 'מה עכשיו:', ...nextSteps(deposit).map((step, i) => `${i + 1}. ${step}`), DELIVERY]
        : []
    const text = (manageUrl ? [
        `${name ? `${name}, ` : ''}${title} נפתח.`,
        '',
        ONE_LINK,
        `לניהול הספר: ${manageUrl}`,
        ...depositText,
        '',
        'מה יש בקישור:',
        ...IN_THE_LINK.map(line => `- ${line}`),
        '',
        KEEP_IT,
        '',
        ...(appUrl ? [`${APP_TIP} באפליקציה שלנו: ${appUrl}`, ''] : []),
        `משהו לא ברור? עונים למייל הזה או כותבים בוואטסאפ: ${SUPPORT_WHATSAPP}`,
    ] : [
        `${name ? `${name}, ` : ''}${title} נפתח.`,
        '',
        'עכשיו נשאר דבר אחד: לשלוח לאורחים את הקישור. הם כותבים ברכה ומוסיפים תמונה, בשתי דקות מהטלפון.',
        `שליחה בוואטסאפ: ${whatsappUrl}`,
        `הקישור לאורחים: ${guestUrl}`,
        ...depositText,
        '',
        `האזור האישי: ${loginUrl}`,
        `אימייל: ${email}`,
        `בפעם הבאה: מבקשים קישור כניסה במסך הכניסה, או בוחרים סיסמה: ${setPasswordUrl}`,
        `צפייה בספר בלי להתחבר: ${viewerUrl}`,
        '',
        `משהו לא ברור? עונים למייל הזה או כותבים בוואטסאפ: ${SUPPORT_WHATSAPP}`,
    ]).join('\n')

    return { subject, html, text }
}
