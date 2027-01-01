(() => {
  'use strict';
  const samples = {
    bar: {
      name: 'אליה',
      text: 'אליה שלי,\nגם כשתהיה גבוה ממני, תמיד תתכופף קצת כדי שאוכל לנשק אותך.',
      from: 'אוהבת, אמא',
      image: 'אמא לוחשת ברכה לאליה'
    },
    bat: {
      name: 'מיה',
      text: 'מיה שלי,\nפעם החזקת לי אצבע אחת. היום את מחזיקה לי את כל הלב.',
      from: 'אוהבת, אמא',
      image: 'היד של מיה התינוקת אוחזת באצבע של אמא'
    },
    wedding: {
      name: 'מאי ואור',
      text: 'מאי ואור שלנו,\nבעוד עשר שנים, שימו את שיר החופה ותרקדו יחד במטבח.',
      from: 'אוהבים, אמא ואבא',
      image: 'מאי ואור ביום החתונה עם ההורים'
    }
  };
  const ident = document.documentElement.dataset.event;
  const event = Object.hasOwn(samples, ident) ? ident : 'bar';
  const sample = samples[event];
  const dialog = document.createElement('dialog');
  dialog.id = 'wtX';
  dialog.dir = 'rtl';
  dialog.lang = 'he';
  dialog.dataset.kind = event;
  dialog.setAttribute('aria-labelledby', 'wtX-heading');
  dialog.setAttribute('aria-describedby', 'wtX-note');
  dialog.innerHTML = `
    <div class="wtX-main">
      <button type="button" class="wtX-close" aria-label="סגירה">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path stroke-linecap="round" d="M5 5l14 14M5 19 19 5"/></svg>
      </button>
      <h2 id="wtX-heading" tabindex="-1"></h2>
      <p id="wtX-note">זו הדגמה בלבד. הברכה והתמונה נשארות במכשיר ונמחקות מההדגמה בסגירה.</p>
      <form class="wtX-compose" method="dialog" autocomplete="off">
        <div class="wtX-label"><label for="wtX-text">הברכה שלכם</label>
          <button type="button" class="wtX-clear">ניקוי השדות</button>
        </div>
        <textarea id="wtX-text" rows="3" maxlength="190" placeholder="כתבו כאן כמה מילים מהלב…" required spellcheck="false" dir="auto"></textarea>
        <div class="wtX-label"><label for="wtX-from">ממי הברכה?</label></div>
        <input id="wtX-from" type="text" maxlength="32" placeholder="למשל, סבא וסבתא" required dir="auto">
        <div class="wtX-photoBar">
          <input id="wtX-file" type="file" accept="image/jpeg,image/png,image/webp,image/avif" hidden>
          <button type="button" class="wtX-pick">
            <svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path stroke-linejoin="round" d="M3 6.5h4L9 3h6l2 3.5h4a1.5 1.5 0 0 1 1.5 1.5v11a1.5 1.5 0 0 1-1.5 1.5H3A1.5 1.5 0 0 1 1.5 19V8A1.5 1.5 0 0 1 3 6.5Z"/><circle cx="12" cy="13" r="4.1"/></svg>
            <span>הוספת תמונה</span>
          </button>
          <span class="wtX-hint">לא חובה</span>
          <img alt="" class="wtX-thumb" hidden>
          <button type="button" class="wtX-remove" hidden>הסרה</button>
        </div>
        <div class="wtX-status" role="status"></div>
        <button class="wtX-cta" type="submit">הציגו את הברכה בספר</button>
      </form>
      <div class="wtX-preview" hidden>
        <div class="wtX-window" data-focus="spread">
          <div class="wtX-book">
            <div class="wtX-photo">
              <img class="wtX-base" alt="">
              <div class="wtX-frame" hidden><img class="wtX-custom" alt="התמונה שבחרתם"></div>
            </div>
            <div class="wtX-page">
              <div class="wtX-ink">
                <div>
                  <p class="wtX-saying" dir="auto"></p>
                  <p class="wtX-credit" dir="auto"></p>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="wtX-zoom" role="group" aria-label="בחירת תצוגה">
          <button type="button" data-zone="text" aria-pressed="false">הברכה</button>
          <button type="button" data-zone="spread" aria-pressed="true">ספר פתוח</button>
          <button type="button" data-zone="image" aria-pressed="false">התמונה</button>
        </div>
        <div class="wtX-actions">
          <button type="button" class="wtX-edit">חזרה לעריכה</button>
          <a class="wtX-cta" href="#order">להזמנת הספר</a>
        </div>
      </div>
    </div>`;
  document.body.append(dialog);
  const find = selector => dialog.querySelector(selector);
  const compose = find('form');
  const preview = find('.wtX-preview');
  const file = find('#wtX-file');
  const body = find('#wtX-text');
  const from = find('#wtX-from');
  const clear = find('.wtX-clear');
  const status = find('.wtX-status');
  const book = find('.wtX-book');
  const win = find('.wtX-window');
  const ink = find('.wtX-ink');
  const heading = find('#wtX-heading');
  const zones = Array.from(dialog.querySelectorAll('[data-zone]'));
  let photo = null;
  let age = 0;
  let opener = null;
  let animation;
  const activeURLs = new Set();
  const drop = u => {
    if (!u || !activeURLs.delete(u)) return;
    URL.revokeObjectURL(u);
  };
  function setPhoto(next) {
    if (photo !== next) drop(photo);
    photo = next;
    for (const selector of ['.wtX-thumb', '.wtX-custom']) {
      const img = find(selector);
      if (next) img.src = next;
      else img.removeAttribute('src');
    }
    find('.wtX-pick span').textContent = next ? 'החלפת תמונה' : 'הוספת תמונה';
    find('.wtX-hint').hidden = !!next;
    for (const selector of ['.wtX-thumb', '.wtX-frame', '.wtX-remove']) find(selector).hidden = !next;
    file.value = '';
    status.textContent = '';
    find('button[type="submit"]').disabled = false;
  }
  function reset(useSample) {
    ++age;
    [...activeURLs].forEach(drop);
    setPhoto(null);
    body.value = useSample ? sample.text : '';
    from.value = useSample ? sample.from : '';
    find('.wtX-saying').textContent = '';
    find('.wtX-credit').textContent = '';
    clear.textContent = useSample ? 'ניקוי השדות' : 'החזרת הדוגמה';
    for (const field of [body,from]) field.setCustomValidity('');
  }
  function editor() {
    heading.textContent = 'ברכה ל' + sample.name;
    compose.hidden = false;
    preview.hidden = true;
    dialog.classList.remove('wtX-wide');
    dialog.scrollTop = 0;
  }
  function fit() {
    if (!dialog.open || preview.hidden || !ink.clientHeight) return;
    const txt = ink.firstElementChild;
    const initial = Math.max(14, ink.clientWidth * .081);
    let low = 5, high = initial;
    for (let i=0; i<9; i++) {
      const mid = (high + low)/2;
      txt.style.fontSize = mid + 'px';
      if (txt.scrollHeight > ink.clientHeight || txt.scrollWidth > ink.clientWidth + 1) high = mid;
      else low = mid;
    }
    txt.style.fontSize = low + 'px';
  }
  function bookView(zone) {
    win.dataset.focus = zone;
    for (const button of zones) button.setAttribute('aria-pressed', String(button.dataset.zone === zone));
    find('.wtX-photo').setAttribute('aria-hidden', String(zone === 'text'));
    find('.wtX-page').setAttribute('aria-hidden', String(zone === 'image'));
    fit();
    if (document.fonts) document.fonts.ready.then(fit);
  }
  if ('ResizeObserver' in window) {
    new ResizeObserver(() => {
      cancelAnimationFrame(animation);
      animation = requestAnimationFrame(fit);
    }).observe(ink);
  } else window.addEventListener('resize', fit);
  zones.forEach(button => button.addEventListener('click', () => bookView(button.dataset.zone)));
  find('.wtX-pick').addEventListener('click', () => file.click());
  file.addEventListener('change', async () => {
    const f = file.files[0];
    if (!f) return;
    const ticket = ++age;
    const notify = message => {
      file.value = '';
      status.textContent = message;
      find('button[type="submit"]').disabled = false;
    };
    if (!['image/jpeg','image/png','image/webp','image/avif'].includes(f.type) || f.size>20*1024*1024) {
      notify('בחרו תמונת JPG, PNG, WebP או AVIF עד 20 מגה־בייט.');
      return;
    }
    find('button[type="submit"]').disabled = true;
    const url = URL.createObjectURL(f);
    activeURLs.add(url);
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
      if (ticket !== age || !dialog.open) return drop(url);
      setPhoto(url);
    } catch {
      drop(url);
      if (ticket === age) notify('לא הצלחנו לפתוח את התמונה. אפשר לבחור תמונה אחרת.');
    }
  });
  find('.wtX-remove').addEventListener('click', () => { ++age; setPhoto(null);find('.wtX-pick').focus(); });
  clear.addEventListener('click', () => {reset(clear.textContent === 'החזרת הדוגמה');body.focus();});
  compose.addEventListener('input', e => {
    e.target.setCustomValidity('');
    if (body.value.trim() || from.value.trim() || photo) clear.textContent = 'ניקוי השדות';
    else clear.textContent = 'החזרת הדוגמה';
  });
  compose.addEventListener('submit', e => {
    e.preventDefault();
    for (const field of [body,from]) {
      if (!field.value.trim()) {
        field.setCustomValidity(field === body ? 'כתבו ברכה קצרה' : 'הוסיפו את שמכם');
        field.reportValidity();
        return;
      }
    }
    if (find('button[type="submit"]').disabled) return;
    find('.wtX-saying').textContent = body.value.trim().replace(/\s*\n\s*/g,'\n').replace(/\n/g, (v,i,s) => s.indexOf(v) === i ? v : ' ');
    find('.wtX-credit').textContent = from.value.trim();
    heading.textContent = 'כך הברכה נראית בספר';
    compose.hidden = true;
    preview.hidden = false;
    dialog.classList.add('wtX-wide');
    bookView('spread');
    heading.focus({preventScroll:true});
    dialog.scrollTop = 0;
  });
  find('.wtX-edit').addEventListener('click', () => {editor();heading.focus({preventScroll:true});});
  find('.wtX-close').addEventListener('click', () => dialog.close());
  find('a[href="#order"]').addEventListener('click', () => {
    opener = null;
    dialog.close();
  });
  dialog.addEventListener('click', e => {
    if (e.target !== dialog) return;
    const b = dialog.getBoundingClientRect();
    if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) dialog.close();
  });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    reset(false);
    if (opener) opener.focus({preventScroll:true});
    opener = null;
  });
  function open(trigger) {
    if (dialog.open) return;
    opener = trigger;
    reset(true);
    editor();
    const left = find('.wtX-base');
    if (!left.hasAttribute('src')) {
      left.src = '../media/' + event + '-open.webp';
      left.alt = sample.image;
    }
    dialog.showModal();
    heading.focus({preventScroll:true});
  }
  document.querySelectorAll('[data-try]').forEach(trigger => {
    trigger.setAttribute('aria-haspopup','dialog');
    trigger.setAttribute('aria-controls','wtX');
    trigger.addEventListener('click', e => { e.preventDefault();open(trigger); });
  });
})();
