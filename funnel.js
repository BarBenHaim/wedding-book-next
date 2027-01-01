/* Wedding Tales · campaign pages: name step before checkout.
   Uses the shop's existing contract (wt-site plugin): cookie wt_draft {ev,n1,n2,date,style,pack}
   and cookie wt_src {ref,src}. No personal data is sent anywhere from this page. */
'use strict';
(() => {
  const d = document, w = window, root = d.documentElement
  const EV = root.dataset.event
  if (!['bar', 'bat', 'wedding'].includes(EV)) return
  const STAGING = !!w.WT_STAGING
  const LIVE_CHECKOUT = 'https://weddingtales.co.il/checkout/?add-to-cart=6271&wt_dep=1'
  const KEEP = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'utm_id', 'fbclid', 'gclid']
  const TEXT = {
    bar: { q: 'איך קוראים לחתן בר המצווה?', l1: 'שם החתן', ph: 'למשל: אליה', go: 'להמשיך לתשלום · 190 ₪' },
    bat: { q: 'איך קוראים לכלת בת המצווה?', l1: 'שם הכלה', ph: 'למשל: מיה', go: 'להמשיך לתשלום · 190 ₪' },
    wedding: { q: 'איך קוראים לזוג?', l1: 'שם', ph: 'למשל: מאי', l2: 'ובן או בת הזוג', ph2: 'למשל: אור', go: 'להמשיך לתשלום · 190 ₪' }
  }[EV]
  const onShop = /(^|\.)weddingtales\.co\.il$/.test(location.hostname)
  const cookie = (k, v) => {
    try { d.cookie = k + '=' + encodeURIComponent(JSON.stringify(v)) + ';path=/;max-age=2592000;SameSite=Lax' + (location.protocol === 'https:' ? ';Secure' : '') + (onShop ? ';domain=.weddingtales.co.il' : '') } catch (e) { /* cookies off */ }
  }
  const read = k => { try { const m = d.cookie.match(new RegExp('(?:^|; )' + k + '=([^;]*)')); return m ? JSON.parse(decodeURIComponent(m[1])) : null } catch (e) { return null } }
  const track = (name, extra) => {
    try { if (typeof w.fbq === 'function') w.fbq('trackCustom', name, Object.assign({ event_type: EV }, extra || {})) } catch (e) {}
    try { if (typeof w.gtag === 'function') w.gtag('event', name, { event_type: EV }) } catch (e) {}
    try { if (typeof w.clarity === 'function') w.clarity('event', name) } catch (e) {}
    if (STAGING) { (w.WT_LOG = w.WT_LOG || []).push([name, EV, Date.now()]); console.log('[wt-track]', name, EV) }
  }

  /* 1. who sent the visitor: same format the shop already reads */
  const qs = new URLSearchParams(location.search)
  const src = (qs.get('utm_source') || '').toLowerCase()
  if (/^[a-z0-9_]{1,30}$/.test(src)) cookie('wt_src', { ref: '', src })
  try {
    if (!sessionStorage.getItem('wt_landing')) sessionStorage.setItem('wt_landing', JSON.stringify({ page: EV, content: qs.get('utm_content') || '', at: Date.now() }))
  } catch (e) {}

  /* 2. the checkout address, with the campaign keys and nothing else added */
  const checkoutUrl = () => {
    const u = new URL(STAGING ? new URL('../checkout-sim/index.html?add-to-cart=6271&wt_dep=1', location.href).href : LIVE_CHECKOUT)
    for (const k of KEEP) { const v = qs.get(k); if (v) u.searchParams.set(k, v) }
    if (STAGING) u.searchParams.set('from', EV)
    if (STAGING && w.WT_SIM_DRAFT) u.searchParams.set('sim', JSON.stringify(w.WT_SIM_DRAFT))
    return u.href
  }

  /* 3. the name step */
  const old = read('wt_draft') || {}
  const sheet = d.createElement('dialog')
  sheet.className = 'namestep'
  sheet.dir = 'rtl'
  sheet.setAttribute('aria-labelledby', 'ns-q')
  sheet.innerHTML = `
    <form method="dialog" novalidate>
      <button type="button" class="ns-x" aria-label="סגירה">×</button>
      <p class="ns-kick">צעד אחרון לפני התשלום</p>
      <h2 id="ns-q"></h2>
      <label class="ns-f"><span class="ns-l1"></span><input name="n1" type="text" maxlength="24" autocomplete="off" enterkeyhint="next" required></label>
      ${TEXT.l2 ? '<label class="ns-f"><span class="ns-l2"></span><input name="n2" type="text" maxlength="24" autocomplete="off" enterkeyhint="done"></label>' : ''}
      <p class="ns-err" role="alert" hidden>כתבו שם, כדי שהספר ייפתח על שמו</p>
      <button type="submit" class="cta ns-go"></button>
      <p class="ns-note">היום 190 ₪ לפתיחת הספר, מתוך 690 ₪. את 500 ₪ הנותרים משלמים רק אחרי שאישרתם את העמודים.</p>
    </form>`
  sheet.querySelector('#ns-q').textContent = TEXT.q
  sheet.querySelector('.ns-l1').textContent = TEXT.l1
  const n1 = sheet.querySelector('[name=n1]'); n1.placeholder = TEXT.ph
  const n2 = sheet.querySelector('[name=n2]')
  if (n2) { sheet.querySelector('.ns-l2').textContent = TEXT.l2; n2.placeholder = TEXT.ph2 }
  if (old.ev === EV && typeof old.n1 === 'string') { n1.value = old.n1.slice(0, 24); if (n2 && typeof old.n2 === 'string') n2.value = old.n2.slice(0, 24) }
  sheet.querySelector('.ns-go').textContent = TEXT.go
  d.body.appendChild(sheet)
  sheet.querySelector('.ns-x').onclick = () => sheet.close()
  sheet.addEventListener('click', ev => { if (ev.target === sheet) sheet.close() })

  let leaving = false
  sheet.querySelector('form').addEventListener('submit', ev => {
    ev.preventDefault()
    const a = n1.value.trim().slice(0, 24), b = n2 ? n2.value.trim().slice(0, 24) : ''
    const err = sheet.querySelector('.ns-err')
    if (!a) { err.hidden = false; n1.focus(); return }
    if (leaving) return
    leaving = true
    const same = old.ev === EV && old.n1 === a
    const draft = { ev: EV, n1: a, n2: EV === 'wedding' ? b : '', date: same ? old.date || '' : '', style: same ? old.style || '' : '', pack: 'print' }
    cookie('wt_draft', draft)
    if (STAGING) w.WT_SIM_DRAFT = Object.assign({ src: src || '' }, draft)
    try { localStorage.setItem('wt_book', JSON.stringify({ ev: EV, n1: a, n2: EV === 'wedding' ? b : '' })) } catch (e) {}
    track('WT_NameDone')
    sheet.querySelector('.ns-go').setAttribute('aria-busy', 'true')
    location.href = checkoutUrl()
  })

  let opened = false
  for (const a of d.querySelectorAll('[data-checkout]')) {
    a.href = checkoutUrl()
    a.addEventListener('click', ev => {
      ev.preventDefault()
      if (!opened) { opened = true; track('WT_OpenBook', { where: a.dataset.checkout || 'cta' }) }
      sheet.showModal()
      setTimeout(() => n1.focus(), 60)
    })
  }
  w.addEventListener('pageshow', e => { if (e.persisted) { leaving = false; sheet.querySelector('.ns-go').removeAttribute('aria-busy') } })
})()
