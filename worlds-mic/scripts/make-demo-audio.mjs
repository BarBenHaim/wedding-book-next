// Builds the demo recordings with espeak-ng + ffmpeg ("two-way radio" filter). Needs: espeak-ng, ffmpeg.
// Swap any demo-audio/<key>.mp3 for a better voice (e.g. ElevenLabs) and run `node scripts/make-demo-audio.mjs --durations`.
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync, unlinkSync, existsSync } from 'node:fs';
import { DEMO_SPEAKERS } from '../server/demo.js';

mkdirSync('demo-audio', { recursive: true });
const only = process.argv.includes('--durations');
const voices = { he: ['he', '150', '38'], en: ['en-us', '158', '30'] };
const durations = {};
const radio = 'highpass=f=280,lowpass=f=3300,acompressor=threshold=-24dB:ratio=6:attack=5:release=80,volume=2.4,alimiter=limit=0.9';
for (const s of DEMO_SPEAKERS) {
  const out = `demo-audio/${s.key}.mp3`;
  if (!only || !existsSync(out)) {
    const [v, sp, pit] = voices[s.lang];
    const wav = `demo-audio/${s.key}.wav`;
    execFileSync('espeak-ng', ['-v', v, '-s', sp, '-p', pit, '-g', '3', '-w', wav, s.text]);
    // radio chain + faint carrier hiss
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-f', 'lavfi', '-i', 'anoisesrc=color=pink:amplitude=0.012',
      '-filter_complex', `[0:a]${radio}[v];[v][1:a]amix=inputs=2:duration=first:weights=1 0.5[o]`, '-map', '[o]', '-t', '58', '-ac', '1', '-ar', '22050', '-b:a', '48k', out]);
    unlinkSync(wav);
  }
  const d = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', out]).toString().trim();
  durations[s.key] = Math.round(parseFloat(d) * 1000);
}
writeFileSync('demo-audio/durations.json', JSON.stringify(durations, null, 2));
console.log(durations);
