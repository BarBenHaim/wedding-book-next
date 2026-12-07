// micro-interactions: haptics, emoji bursts, confetti, a soft chime, press ripples and number bumps
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const haptic = (p = 10) => { try { navigator.vibrate?.(p); } catch { /* unsupported */ } };

export function bump(el) { if (!el || reduce) return; el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
export function setNum(el, v) { const t = String(v); if (el && el.textContent !== t) { const first = el.textContent === ''; el.textContent = t; if (!first) bump(el); } }

export function burst(x, y, emojis, n = 6, { spread = 70, rise = 140 } = {}) {
  if (reduce) return; const layer = document.getElementById('fx'); if (!layer) return;
  for (let i = 0; i < n; i++) {
    const p = document.createElement('span'); p.className = 'fx-p'; p.textContent = emojis[i % emojis.length];
    p.style.left = x + 'px'; p.style.top = y + 'px'; p.style.fontSize = (18 + Math.random() * 14) + 'px'; layer.append(p);
    const dx = (Math.random() - 0.5) * spread * 2, dy = -(rise * (0.6 + Math.random() * 0.7)), rot = (Math.random() - 0.5) * 70;
    p.animate([
      { transform: 'translate(-50%,-50%) scale(.3)', opacity: 0 },
      { transform: `translate(calc(-50% + ${dx * 0.4}px),calc(-50% + ${dy * 0.35}px)) scale(1.15) rotate(${rot * 0.5}deg)`, opacity: 1, offset: 0.25 },
      { transform: `translate(calc(-50% + ${dx}px),calc(-50% + ${dy}px)) scale(.9) rotate(${rot}deg)`, opacity: 0 },
    ], { duration: 900 + Math.random() * 500, easing: 'cubic-bezier(.2,.7,.3,1)' }).onfinish = () => p.remove();
  }
}

export function confetti(ms = 2400) {
  if (reduce) return; const c = document.createElement('canvas'); c.className = 'fx-confetti'; const dpr = Math.min(devicePixelRatio || 1, 2); const W = innerWidth, H = innerHeight;
  c.width = W * dpr; c.height = H * dpr; document.body.append(c); const g = c.getContext('2d'); g.scale(dpr, dpr);
  const cols = ['#ff375f', '#ff6a3d', '#ffd60a', '#30d158', '#0a84ff', '#bf5af2', '#ffffff'];
  const ps = Array.from({ length: 120 }, () => ({ x: W / 2 + (Math.random() - 0.5) * 80, y: H * 0.4, vx: (Math.random() - 0.5) * 12, vy: -6 - Math.random() * 11, r: 3 + Math.random() * 4, c: cols[(Math.random() * cols.length) | 0], a: Math.random() * 6, va: (Math.random() - 0.5) * 0.4, sq: Math.random() < 0.5 }));
  const t0 = performance.now();
  (function step(t) {
    const k = t - t0; g.clearRect(0, 0, W, H);
    for (const p of ps) { p.vy += 0.32; p.vx *= 0.992; p.x += p.vx; p.y += p.vy; p.a += p.va; g.globalAlpha = Math.max(0, 1 - k / ms); g.fillStyle = p.c; g.save(); g.translate(p.x, p.y); g.rotate(p.a); if (p.sq) g.fillRect(-p.r, -p.r / 2, p.r * 2, p.r); else { g.beginPath(); g.arc(0, 0, p.r / 1.5, 0, 7); g.fill(); } g.restore(); }
    if (k < ms) requestAnimationFrame(step); else c.remove();
  })(t0);
}

// a quiet two-note chime when the microphone changes hands (only if the listener already turned sound on)
export function chime(ctx, kind = 'go') {
  if (!ctx || ctx.state !== 'running') return; const t = ctx.currentTime; const notes = kind === 'win' ? [784, 988, 1319] : [660, 990];
  notes.forEach((f, i) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = f; const s = t + i * 0.09;
    g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(0.045, s + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, s + 0.4); o.connect(g).connect(ctx.destination); o.start(s); o.stop(s + 0.42); });
}

export function initRipples() {
  document.addEventListener('pointerdown', (e) => {
    if (reduce) return; const b = e.target.closest('.btn,.sw,.chip,.seg button,.cards-pick button'); if (!b || b.disabled) return;
    const r = b.getBoundingClientRect(); const d = Math.max(r.width, r.height) * 1.7; const s = document.createElement('span'); s.className = 'rip';
    s.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px`; b.append(s); setTimeout(() => s.remove(), 700);
  }, { passive: true });
}
