// Clean "DI" sources to feed the pedalboard: synthesized demo riffs
// (Karplus-Strong plucked strings), uploaded files, or live input.

const midiHz = (m) => 440 * Math.pow(2, (m - 69) / 12);

function pluck(out, sr, start, midi, dur, { bright = 0.6, decay = 0.997, amp = 0.4, pickPos = 0.18 } = {}) {
  const freq = midiHz(midi);
  const exact = sr / freq;
  const N = Math.max(2, Math.floor(exact));
  const frac = exact - N; // first-order allpass for tuning
  const c = (1 - frac) / (1 + frac);
  const buf = new Float32Array(N);
  let lp = 0;
  const a = 0.15 + bright * 0.85;
  for (let i = 0; i < N; i++) { lp += a * (Math.random() * 2 - 1 - lp); buf[i] = lp; }
  // Pick-position comb filter for a less synthetic tone.
  const p = Math.max(1, Math.floor(N * pickPos));
  const tmp = Float32Array.from(buf);
  let dc = 0;
  for (let i = 0; i < N; i++) { buf[i] = tmp[i] - 0.6 * tmp[(i + p) % N]; dc += buf[i]; }
  dc /= N;
  for (let i = 0; i < N; i++) buf[i] -= dc;

  const s0 = Math.floor(start * sr);
  const noteLen = Math.floor(dur * sr);
  const total = noteLen + Math.floor(0.06 * sr);
  let idx = 0, apX = 0, apY = 0;
  for (let n = 0; n < total && s0 + n < out.length; n++) {
    const j = (idx + 1) % N;
    const d = n < noteLen ? decay : 0.93; // fast damping on release
    const avg = d * 0.5 * (buf[idx] + buf[j]);
    const y = c * avg + apX - c * apY; // allpass fractional delay
    apX = avg; apY = y;
    const atk = Math.min(1, n / (0.0015 * sr));
    out[s0 + n] += buf[idx] * amp * atk;
    buf[idx] = y;
    idx = j;
  }
}

function strum(out, sr, t, notes, dur, opts, spread = 0.008) {
  notes.forEach((m, i) => pluck(out, sr, t + i * spread, m, dur - i * spread, { ...opts, amp: (opts.amp ?? 0.4) / Math.sqrt(notes.length) }));
}

function finish(out, sr) {
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  const g = peak > 0 ? 0.6 / peak : 1;
  for (let i = 0; i < out.length; i++) out[i] *= g;
  const buf = new AudioBuffer({ length: out.length, numberOfChannels: 1, sampleRate: sr });
  buf.copyToChannel(out, 0);
  return buf;
}

const E5 = [40, 47, 52], G5 = [43, 50, 55], A5 = [45, 52, 57], D5 = [50, 57, 62], C5 = [48, 55, 60];

export const DEMOS = {
  'demo-rock': {
    label: 'Demo · Rock riff (guitar)', instrument: 'guitar',
    make(sr) {
      const bpm = 112, b = 60 / bpm, bars = 4;
      const out = new Float32Array(Math.ceil((bars * 4 * b + 0.3) * sr));
      const mute = { bright: 0.45, decay: 0.99, amp: 0.5 };
      const ring = { bright: 0.7, decay: 0.9975, amp: 0.55 };
      for (let bar = 0; bar < bars - 1; bar++) {
        const t0 = bar * 4 * b;
        for (let k = 0; k < 4; k++) strum(out, sr, t0 + k * 0.5 * b, E5.slice(0, 2), 0.42 * b, mute, 0.004);
        if (bar % 2 === 0) { strum(out, sr, t0 + 2 * b, G5, 0.95 * b, ring); strum(out, sr, t0 + 3 * b, A5, 0.95 * b, ring); }
        else {
          strum(out, sr, t0 + 2 * b, D5, 0.45 * b, ring); strum(out, sr, t0 + 2.5 * b, C5, 0.45 * b, ring);
          [52, 55, 57, 59].forEach((m, i) => pluck(out, sr, t0 + 3 * b + i * 0.25 * b, m, 0.24 * b, { bright: 0.7, decay: 0.997, amp: 0.45 }));
        }
      }
      // Last bar: stabs with rests, so effects tails (reverb, delay) can be heard.
      const t3 = (bars - 1) * 4 * b;
      strum(out, sr, t3, E5, 0.3 * b, ring);
      strum(out, sr, t3 + 1.5 * b, G5, 0.3 * b, ring);
      strum(out, sr, t3 + 2 * b, A5, 0.35 * b, ring);
      return finish(out, sr);
    },
  },
  'demo-clean': {
    label: 'Demo · Clean arpeggio (guitar)', instrument: 'guitar',
    make(sr) {
      const bpm = 84, b = 60 / bpm;
      const chords = [[48, 52, 55, 59, 64], [45, 52, 55, 60, 64], [41, 48, 52, 57, 64], [43, 50, 55, 59, 62]];
      const out = new Float32Array(Math.ceil(((chords.length + 1) * 4 * b) * sr));
      chords.forEach((ch, ci) => {
        const order = [0, 2, 3, 4, 3, 2, 1, 2];
        order.forEach((n, i) => pluck(out, sr, ci * 4 * b + i * 0.5 * b, ch[n], (i === 7 ? 0.45 : 2.2) * b, { bright: 0.65, decay: 0.9985, amp: 0.35 }));
      });
      // Final chord, then silence for tails.
      strum(out, sr, chords.length * 4 * b, chords[0], 1.6 * b, { bright: 0.65, decay: 0.9985, amp: 0.5 }, 0.03);
      return finish(out, sr);
    },
  },
  'demo-bass': {
    label: 'Demo · Funk groove (bass)', instrument: 'bass',
    make(sr) {
      const bpm = 98, s = 60 / bpm / 4; // sixteenth
      // [step, midi, length in steps]
      const bar = [[0, 28, 2], [3, 28, 1], [4, 40, 1], [6, 38, 2], [8, 31, 2], [10, 33, 1], [11, 35, 1], [12, 28, 2], [14, 40, 1], [15, 38, 1]];
      const bars = 4;
      const out = new Float32Array(Math.ceil((bars * 16 * s + 0.5) * sr));
      for (let k = 0; k < bars; k++) {
        bar.forEach(([st, m, l]) => pluck(out, sr, (k * 16 + st) * s, m + (k === 3 && st >= 8 ? 2 : 0), l * s * 0.92,
          { bright: 0.35, decay: 0.9992, amp: 0.6, pickPos: 0.12 }));
      }
      return finish(out, sr);
    },
  },
  'demo-bass-rock': {
    label: 'Demo · Rock eighths (bass)', instrument: 'bass',
    make(sr) {
      const bpm = 120, e = 60 / bpm / 2;
      const roots = [28, 28, 31, 33];
      const out = new Float32Array(Math.ceil((roots.length * 8 * e + 0.5) * sr));
      roots.forEach((r, bi) => { for (let k = 0; k < 8; k++) pluck(out, sr, (bi * 8 + k) * e, r, e * 0.9, { bright: 0.5, decay: 0.999, amp: 0.6, pickPos: 0.1 }); });
      return finish(out, sr);
    },
  },
};

export async function decodeFile(ctx, file) {
  const data = await file.arrayBuffer();
  return ctx.decodeAudioData(data);
}

export async function openLiveInput(ctx) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, latency: 0 },
  });
  return { stream, node: ctx.createMediaStreamSource(stream) };
}
