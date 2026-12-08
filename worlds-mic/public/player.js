// Synced playback: every client computes "where in the recording are we" from the SERVER clock, so a listener who joins at second 23 hears second 23.
import { serverNow, api, url } from './core.js';
export class Player {
  constructor() { this.ctx = null; this.enabled = false; this.cache = new Map(); this.current = null; this.src = null; this.analyser = null; this.level = 0; this.bins = null; this.hb = null; }
  async enable() {
    try { navigator.audioSession.type = 'playback'; } catch { /* older iOS: the ring/silent switch may mute us */ }   // keep playing with the silent switch on and in the background
    this.ctx ||= new (window.AudioContext || window.webkitAudioContext)();
    if (!this.analyser) { this.analyser = this.ctx.createAnalyser(); this.analyser.fftSize = 128; this.analyser.smoothingTimeConstant = 0.78; this.gain = this.ctx.createGain(); this.analyser.connect(this.gain); this.gain.connect(this.ctx.destination); this.bins = new Uint8Array(this.analyser.frequencyBinCount); }
    await this.ctx.resume(); this.enabled = true;
  }
  disable() { this.enabled = false; this.stop(); clearInterval(this.hb); this.hb = null; }
  stop() { try { this.src?.stop(); } catch {} try { this.src?.disconnect(); } catch {} this.src = null; this.current = null; }
  get playing() { return !!this.src; }
  position() { return this.src ? this.startedOff + (this.ctx.currentTime - this.startCtx) : null; }   // seconds into the recording (for tests / diagnostics)
  async load(id) {
    if (this.cache.has(id)) return this.cache.get(id);
    const p = fetch(url('/media/rec/' + id)).then((r) => { if (!r.ok) throw new Error('media ' + r.status); return r.arrayBuffer(); }).then((b) => this.ctx.decodeAudioData(b));
    this.cache.set(id, p); p.catch(() => this.cache.delete(id)); if (this.cache.size > 8) this.cache.delete(this.cache.keys().next().value); return p;
  }
  // called on every state; decides what should be audible right now
  async sync(now) {
    const want = this.enabled && now.status === 'live' && now.recording ? { slotIdx: now.idx, recId: now.recording.id, startsAt: now.startsAt, endsAt: now.endsAt } : null;
    if (!want) { if (this.current) this.stop(); return; }
    if (this.current && this.current.slotIdx === want.slotIdx && this.current.recId === want.recId) return;
    this.stop(); this.current = want;
    let buf; try { buf = await this.load(want.recId); } catch { if (this.current === want) this.current = null; return 'failed'; }
    if (this.current !== want) return;            // the world moved on while we were fetching
    const off = (serverNow() - want.startsAt) / 1000;   // measured AFTER the download: this is what makes late joiners and slow phones line up
    if (off >= buf.duration - 0.05) return 'over';
    const src = this.ctx.createBufferSource(); src.buffer = buf; src.connect(this.analyser);
    src.onended = () => { if (this.src === src) this.src = null; };
    src.start(0, Math.max(0, off)); this.src = src; this.startedOff = Math.max(0, off); this.startCtx = this.ctx.currentTime;
    const stopIn = (want.endsAt - serverNow()) / 1000; if (stopIn > 0) try { src.stop(this.ctx.currentTime + stopIn); } catch {}
    return 'playing';
  }
  heartbeat(getIdx) {
    clearInterval(this.hb); const beat = () => { const i = getIdx(); if (i != null && this.playing) api('/api/listen', { method: 'POST', body: { slotIdx: i } }); };
    beat(); this.hb = setInterval(beat, 8000);
  }
  // 0..1 level + 48 bins for the ring
  read() {
    if (!this.analyser || !this.src) { this.level = this.level * 0.9; return null; }
    this.analyser.getByteFrequencyData(this.bins); let s = 0; for (let i = 0; i < 24; i++) s += this.bins[i]; this.level = s / (24 * 255); return this.bins;
  }
}
