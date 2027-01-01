// Shared DSP helpers: FFT, math utilities, impulse responses, band tables.

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const dbToGain = (db) => Math.pow(10, db / 20);
export const gainToDb = (g) => 20 * Math.log10(Math.max(g, 1e-12));
/** Map v from [lo, hi] to [0, 1], clamped. */
export const norm = (v, lo, hi) => clamp((v - lo) / (hi - lo), 0, 1);

export function percentile(values, p) {
  if (!values.length) return 0;
  const s = Float64Array.from(values).sort();
  const idx = clamp((s.length - 1) * p, 0, s.length - 1);
  const lo = Math.floor(idx), hi = Math.ceil(idx);
  return lerp(s[lo], s[hi], idx - lo);
}

export function mean(values) {
  if (!values.length) return 0;
  let s = 0;
  for (const v of values) s += v;
  return s / values.length;
}

export function std(values) {
  if (values.length < 2) return 0;
  const m = mean(values);
  let s = 0;
  for (const v of values) s += (v - m) * (v - m);
  return Math.sqrt(s / (values.length - 1));
}

export function movingAverage(arr, w) {
  const n = arr.length, out = new Float64Array(n);
  const half = Math.max(1, Math.floor(w / 2));
  let sum = 0, count = 0, lo = 0, hi = -1;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - half), b = Math.min(n - 1, i + half);
    while (hi < b) { hi++; sum += arr[hi]; count++; }
    while (lo < a) { sum -= arr[lo]; lo++; count--; }
    out[i] = sum / count;
  }
  return out;
}

export function nextPow2(n) {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

/** In-place iterative radix-2 complex FFT. re/im lengths must be a power of two. */
export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < half; k++) {
        const a = i + k, b = a + half;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

const hannCache = new Map();
export function hann(n) {
  if (!hannCache.has(n)) {
    const w = new Float32Array(n);
    for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
    hannCache.set(n, w);
  }
  return hannCache.get(n);
}

/** Magnitude spectrum of a real series (zero-padded to a power of two). Returns {mag, binHz}. */
export function realSpectrum(series, rate) {
  const n = nextPow2(series.length);
  const re = new Float64Array(n), im = new Float64Array(n);
  re.set(series);
  fft(re, im);
  const mag = new Float64Array(n / 2);
  for (let k = 0; k < n / 2; k++) mag[k] = Math.hypot(re[k], im[k]);
  return { mag, binHz: rate / n };
}

// 1/3-octave band centres used for long-term spectra and matching.
export const BANDS = [31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800,
  1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000];
export const BAND_EDGES = BANDS.map((c) => [c / Math.pow(2, 1 / 6), c * Math.pow(2, 1 / 6)]);

/** Smoothly set an AudioParam (immediate in offline contexts). */
export function setP(param, value, ctx) {
  if (!Number.isFinite(value)) return;
  if (!ctx || ctx instanceof OfflineAudioContext || ctx.state !== 'running') {
    param.cancelScheduledValues(0);
    param.value = value;
  } else {
    param.cancelScheduledValues(ctx.currentTime);
    param.setTargetAtTime(value, ctx.currentTime, 0.015);
  }
}

/**
 * Synthetic stereo reverb impulse: decaying noise that darkens over time.
 * style: 'hall' (slow build-up), 'plate' (dense, bright), 'room' (early
 * reflections, short), 'spring' (metallic "drip" from a resonant chirp).
 */
export function makeImpulse(ctx, decay, tone, style = 'hall') {
  const sr = ctx.sampleRate;
  const len = Math.floor(Math.min(decay * 1.3, 12) * sr) + 1;
  const buf = ctx.createBuffer(2, len, sr);
  const brightStart = 0.12 + (tone / 10) * 0.85 + (style === 'plate' ? 0.05 : 0);
  const brightEnd = 0.03 + (tone / 10) * 0.35;
  const attack = style === 'hall' ? 0.025 : style === 'room' ? 0.002 : 0.004;
  const taps = style === 'room' ? [0.007, 0.013, 0.019, 0.027, 0.035].map((t) => Math.floor(t * sr)) : [];
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let y = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const a = Math.min(1, lerp(brightStart, brightEnd, i / len));
      y += a * (Math.random() * 2 - 1 - y);
      const fadeIn = Math.min(1, t / attack);
      let v = y * Math.exp((-6.9 * t) / decay) * fadeIn;
      if (style === 'spring') v += 0.35 * Math.sin(2 * Math.PI * (900 + 2500 * Math.exp(-t * 30)) * t) * Math.exp(-t * 9) * (ch ? -1 : 1);
      d[i] = v;
    }
    for (const [k, tap] of taps.entries()) if (tap < len) d[tap + ch * 37] += (0.9 - k * 0.15) * (ch ? 0.8 : 1);
  }
  return buf;
}

/** Shaper curves for the drive pedals and amp. drive is 0..10. */
export function shaperCurve(kind, drive, asym = 0.85) {
  const n = 4096, c = new Float32Array(n);
  let g;
  switch (kind) {
    case 'overdrive': g = Math.pow(10, drive * 0.16); break; // 1..40
    case 'distortion': g = 2 * Math.pow(10, drive * 0.22); break; // 2..330
    case 'fuzz': g = 4 * Math.pow(10, drive * 0.24); break; // 4..1000
    case 'bassdrive': g = Math.pow(10, drive * 0.18); break; // 1..63
    case 'boost': g = 0.4 + drive * 0.25; break; // nearly clean
    default: g = 0.3 + Math.pow(10, drive * 0.2) - 1; // amp: 0.3..99
  }
  const tg = Math.tanh(g);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    let y;
    if (kind === 'distortion') {
      y = clamp((2 / Math.PI) * Math.atan(g * x) * 1.08, -1, 1);
    } else if (kind === 'fuzz') {
      // Asymmetric, gated-sounding transistor fuzz.
      y = x >= 0 ? 1 - Math.exp(-g * x) : -(1 - Math.exp(g * x * 0.6)) * 0.8;
    } else if (kind === 'overdrive' || kind === 'bassdrive' || kind === 'boost') {
      y = x >= 0 ? Math.tanh(g * x) / tg : Math.tanh(g * x * asym) / Math.tanh(g * asym);
    } else {
      y = x >= 0 ? Math.tanh(g * x) / tg : (Math.tanh(g * x * 1.15) / Math.tanh(g * 1.15)) * 0.95;
    }
    c[i] = y;
  }
  return c;
}

export const ABS_CURVE = (() => {
  const n = 1025, c = new Float32Array(n);
  for (let i = 0; i < n; i++) c[i] = Math.abs((i * 2) / (n - 1) - 1);
  return c;
})();

export const median = (values) => percentile(values, 0.5);
