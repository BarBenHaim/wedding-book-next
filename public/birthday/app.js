/* Wedding Tales, the birthday page.
   Same contract as the live one-goal page: the button opens a short name step, the choice is kept in localStorage and
   in the wt_draft cookie the shop reads, then the visitor goes to the deposit checkout.
   Events (Clarity and the Meta pixel, when the host page has them): book_opened, book_named, go_to_payment,
   and blessing_tried for the try-it page. Nothing the visitor writes or picks in the try-it page leaves the browser. */
(function () {
  'use strict';
  var d = document, w = window;
  var $ = function (s, c) { return (c || d).querySelector(s); };
  var $$ = function (s, c) { return Array.prototype.slice.call((c || d).querySelectorAll(s)); };

  /* One place for every figure on the page. */
  var CFG = {
    total: 990, deposit: 190, balance: 800, copy: 290,
    buy: 'https://weddingtales.co.il/checkout/?add-to-cart=6271&wt_dep=1',
    /* 3.12.2026: the buttons open WhatsApp, where the bot answers birthday leads with their own wording.
       Set toWhatsApp to false to put the name step and the checkout back. */
    toWhatsApp: true,
    wa: 'https://wa.me/972515350253?text=' + encodeURIComponent('היי, מעניין אותי ספר ברכות ליום הולדת'),
    printDays: 14
  };
  $$('[data-p]').forEach(function (el) { var v = CFG[el.getAttribute('data-p')]; if (v) el.textContent = v; });

  function track(name) { try { if (typeof w.clarity === 'function') w.clarity('event', name); } catch (e) { /* none */ } }
  function fb(name) { try { if (typeof w.fbq === 'function') w.fbq('trackCustom', name); } catch (e) { /* none */ } }
  function once(key, fn) {
    var k = 'wt_' + key;
    try { if (w.sessionStorage.getItem(k)) return; w.sessionStorage.setItem(k, '1'); } catch (e) { /* no storage */ }
    fn();
  }
  function clean(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }

  /* Who sent the visitor (a campaign, a book's thank-you page): the shop keeps it on the order. Same cookie as the
     live page's. */
  try {
    var qs = new URLSearchParams(location.search), qref = qs.get('ref') || '', qsrc = (qs.get('utm_source') || '').toLowerCase();
    var okRef = /^[A-Za-z0-9_-]{1,64}$/.test(qref), okSrc = /^[a-z0-9_]{1,30}$/.test(qsrc);
    if (okRef || okSrc) d.cookie = 'wt_src=' + encodeURIComponent(JSON.stringify({ ref: okRef ? qref : '', src: okSrc ? qsrc : '' })) + cookieTail();
  } catch (e) { /* cookies off */ }
  function cookieTail() {
    var dom = /(^|\.)weddingtales\.co\.il$/.test(location.hostname) ? ';domain=.weddingtales.co.il' : '';
    return ';path=/;max-age=2592000;SameSite=Lax' + (location.protocol === 'https:' ? ';Secure' : '') + dom;
  }

  /* ── the sample book, and the visitor's own page in it ── */
  var PAGES = [
    { src: 'img/cover.webp', alt: 'הכריכה: ספר הברכות של רות, 80', label: 'הכריכה' },
    { src: 'img/page-1.webp', alt: 'ברכה ממיכל, הבת', label: 'מיכל, הבת' },
    { src: 'img/page-2.webp', alt: 'ברכה מאבנר, הבן', label: 'אבנר, הבן' },
    { src: 'img/page-3.webp', alt: 'ברכה מנועה, הנכדה', label: 'נועה, הנכדה' },
    { src: 'img/page-4.webp', alt: 'ברכה מיואב, הנכד', label: 'יואב, הנכד' },
    { src: 'img/page-5.webp', alt: 'ברכה מצילה, חברה', label: 'צילה, חברה' },
    { src: 'img/page-6.webp', alt: 'ברכה מדנה, תלמידה לשעבר', label: 'דנה, תלמידה' }
  ];
  var leavesBox = $('[data-leaves]'), count = $('[data-count]'), prev = $('[data-prev]'), next = $('[data-next]'), book = $('[data-book]');
  var leaves = [], at = 0, mine = null;
  var draft = { name: '', text: '', photo: '', look: 'silk' };

  function makeLeaf(p) {
    var leaf = d.createElement('div');
    leaf.className = 'leaf';
    leaf.setAttribute('data-label', p.label);
    if (p.src) {
      var img = d.createElement('img');
      img.src = p.src; img.alt = p.alt; img.width = 900; img.height = 900;
      img.loading = leaves.length < 2 ? 'eager' : 'lazy';
      leaf.appendChild(img);
    }
    return leaf;
  }
  function show(i) {
    at = Math.max(0, Math.min(leaves.length - 1, i));
    leaves.forEach(function (l, k) {
      l.classList.toggle('is-turned', k < at);
      l.style.zIndex = String(leaves.length - k);
      l.setAttribute('aria-hidden', String(k !== at));
    });
    count.textContent = leaves[at].getAttribute('data-label');
    prev.disabled = at === 0;
    next.disabled = at === leaves.length - 1;
  }
  function drawMine() {
    if (!mine) return;
    var page = $('.mine', mine);
    page.setAttribute('data-look', draft.look);
    page.style.setProperty('--slice', draft.look === 'silk' ? FRAME.silk : FRAME.linen);
    $('.mine__name', page).textContent = clean(draft.name) || 'השם של מי שכותב';
    $('.mine__text', page).textContent = clean(draft.text) || 'כאן תופיע הברכה, בדיוק כמו שכתבו אותה.';
    var ph = $('.mine__photo', page);
    ph.style.backgroundImage = draft.photo ? 'url("' + draft.photo + '")' : '';
    ph.textContent = draft.photo ? '' : 'כאן התמונה';
    mine.setAttribute('data-label', 'העמוד שלכם');
  }
  /* slice of each art frame, as a share of its picture (measured in the app's photoFrames.js) */
  var FRAME = { silk: '9%', linen: '9.5%' };

  function ensureMine() {
    if (mine) return;
    mine = makeLeaf({ label: 'העמוד שלכם' });
    var page = d.createElement('div');
    page.className = 'mine';
    page.innerHTML = '<p class="mine__name"></p><div class="mine__photo"></div><p class="mine__text"></p>';
    mine.appendChild(page);
    /* the visitor's page sits right after the cover */
    leavesBox.insertBefore(mine, leaves[1]);
    leaves.splice(1, 0, mine);
    drawMine();
  }
  if (leavesBox) {
    PAGES.forEach(function (p) { var l = makeLeaf(p); leaves.push(l); leavesBox.appendChild(l); });
    show(0);
    prev.addEventListener('click', function () { show(at - 1); });
    next.addEventListener('click', function () { show(at + 1); });
    var downX = null, swiped = false;
    book.addEventListener('pointerdown', function (e) { downX = e.clientX; swiped = false; });
    book.addEventListener('pointerup', function (e) {
      if (downX === null) return;
      var dx = e.clientX - downX; downX = null;
      /* a Hebrew book turns forward by dragging the page to the right */
      if (Math.abs(dx) > 40) { swiped = true; show(at + (dx > 0 ? 1 : -1)); }
    });
    book.addEventListener('click', function () { if (!swiped) show(at === leaves.length - 1 ? 0 : at + 1); });
  }
  var tryForm = $('[data-try]');
  function typing() { ensureMine(); drawMine(); show(1); }
  if (tryForm) {
    ['name', 'text'].forEach(function (k) {
      $('[data-t="' + k + '"]', tryForm).addEventListener('input', function (e) { draft[k] = e.target.value; typing(); });
    });
    $('[data-t="photo"]', tryForm).addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0];
      if (!f) return;
      if (draft.photo) URL.revokeObjectURL(draft.photo);
      draft.photo = URL.createObjectURL(f);
      $('[data-file-label]', tryForm).textContent = 'להחליף תמונה';
      typing();
    });
    $$('input[name="look"]', tryForm).forEach(function (r) {
      r.addEventListener('change', function () { draft.look = r.value; typing(); });
    });
    tryForm.addEventListener('submit', function (e) {
      e.preventDefault();
      ensureMine(); drawMine();
      once('tried', function () { track('blessing_tried'); fb('BlessingTried'); });
      /* close the book, then open it on the new page: the page is seen going in */
      show(0);
      setTimeout(function () { show(1); $('[data-after]').hidden = false; }, 700);
      book.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
  }

  /* ── the message for the family group ── */
  var copyBtn = $('[data-copy]');
  if (copyBtn) copyBtn.addEventListener('click', function () {
    var text = $('[data-msg]').textContent;
    var done = function (ok) { copyBtn.textContent = ok ? 'ההודעה הועתקה' : 'סמנו את ההודעה והעתיקו'; };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { done(true); }, function () { done(false); });
    else done(false);
  });

  /* ── splitting the gift ── */
  var people = $('[data-people]');
  function split() {
    var n = Number(people.value) || 1;
    $('[data-people-out]').textContent = n;
    $('[data-each]').textContent = Math.ceil(CFG.total / n);
  }
  if (people) { people.addEventListener('input', split); split(); }

  /* ── the name step ── */
  var dlg = $('#ld'), nameIn = $('[data-n1]'), dateIn = $('[data-date]'), note = $('[data-note]');
  function save() {
    var keep = { ev: 'birthday', n1: clean(nameIn.value).slice(0, 24), n2: '', date: dateIn.value || '', style: 'gold', pack: 'print' };
    try { w.localStorage.setItem('wt_book', JSON.stringify(keep)); } catch (e) { /* private window */ }
    try { d.cookie = 'wt_draft=' + encodeURIComponent(JSON.stringify(keep)) + cookieTail(); } catch (e) { /* cookies off */ }
  }
  /* Business days left, counted the Israeli way (Sunday to Thursday), holidays not included. */
  function workDaysUntil(iso) {
    var end = new Date(iso + 'T12:00:00'), day = new Date(); day.setHours(12, 0, 0, 0);
    if (isNaN(end)) return null;
    var n = 0;
    while (day < end && n < 400) { day.setDate(day.getDate() + 1); if (day.getDay() < 5) n++; }
    return end < day && n === 0 ? -1 : n;
  }
  function timing() {
    var left = dateIn.value ? workDaysUntil(dateIn.value) : null;
    var msg = '';
    if (left !== null && left >= 0 && left < CFG.printDays + 5) {
      msg = left < CFG.printDays
        ? 'ההדפסה והמשלוח לוקחים כ-' + CFG.printDays + ' ימי עסקים מהאישור, ולכן הספר המודפס צפוי להגיע אחרי יום ההולדת. ביום עצמו אפשר להראות את הספר הדיגיטלי. יש גם מסלול אקספרס בתוספת תשלום.'
        : 'הזמן צפוף: ההדפסה והמשלוח לוקחים כ-' + CFG.printDays + ' ימי עסקים מהאישור. כדאי לשלוח את הקישור עוד היום.';
    }
    note.textContent = msg;
    note.hidden = !msg;
  }
  function openBook(from) {
    track('open_' + from);
    once('opened', function () { track('book_opened'); fb('BookOpened'); });
    if (CFG.toWhatsApp) {
      track('go_to_whatsapp'); fb('WhatsAppOpened');
      if (w.WT_PREVIEW) return;
      setTimeout(function () { location.href = CFG.wa; }, 140);
      return;
    }
    if (!dlg || typeof dlg.showModal !== 'function') { location.href = CFG.buy; return; }
    dlg.showModal();
    if (w.matchMedia && w.matchMedia('(min-width:900px)').matches) setTimeout(function () { nameIn.focus(); }, 60);
  }
  $$('[data-open]').forEach(function (b) { b.addEventListener('click', function () { openBook(b.getAttribute('data-open')); }); });
  if (dlg) {
    try {
      var k = JSON.parse(w.localStorage.getItem('wt_book') || 'null');
      if (k && k.ev === 'birthday') { nameIn.value = String(k.n1 || '').slice(0, 24); dateIn.value = String(k.date || ''); timing(); }
    } catch (e) { /* nothing saved */ }
    $('[data-close]').addEventListener('click', function () { dlg.close(); });
    dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
    dateIn.addEventListener('input', timing);
    $('[data-form]').addEventListener('submit', function (e) {
      e.preventDefault();
      save();
      if (clean(nameIn.value)) once('named', function () { track('book_named'); fb('BookNamed'); });
      track('go_to_payment');
      /* a review copy never sends anyone to the shop */
      if (w.WT_PREVIEW) { note.textContent = 'זו תצוגה לבדיקה. בדף החי הכפתור פותח את הקופה של ' + CFG.deposit + ' ₪.'; note.hidden = false; return; }
      setTimeout(function () { location.href = CFG.buy; }, 140);
    });
  }

  /* ── the phone's button appears once the first one has scrolled away ── */
  var bar = $('[data-bar]'), first = $('.hero__act .btn');
  if (bar && first && 'IntersectionObserver' in w) {
    new IntersectionObserver(function (es) {
      var gone = !es[0].isIntersecting;
      bar.classList.toggle('is-on', gone);
      bar.inert = !gone;
    }).observe(first);
  } else if (bar) bar.classList.add('is-on');
})();
