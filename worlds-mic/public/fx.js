// micro-interactions: haptics, number bumps, a soft two-note chime when the microphone changes hands
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const haptic = (p = 10) => { try { navigator.vibrate?.(p); } catch { /* unsupported */ } };
export function bump(el) { if (!el || reduce) return; el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
export function setNum(el, v) { const t = String(v); if (el && el.textContent !== t) { const first = el.textContent === ''; el.textContent = t; if (!first) bump(el); } }
export function chime(ctx, kind = 'go') {
  if (!ctx || ctx.state !== 'running') return; const t = ctx.currentTime; const notes = kind === 'win' ? [784, 988, 1319] : [660, 990];
  notes.forEach((f, i) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = f; const s = t + i * 0.09;
    g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(0.045, s + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, s + 0.4); o.connect(g).connect(ctx.destination); o.start(s); o.stop(s + 0.42); });
}
