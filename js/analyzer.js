// Audio analysis: extracts tone features from a recording and turns them into
// effect-chain suggestions with explanations. Everything here is heuristic
// signal analysis (no ML model), so every suggestion carries a confidence and a reason.

import { fft, hann, BANDS, BAND_EDGES, percentile, mean, std, median, movingAverage, nextPow2, norm, clamp, gainToDb } from './dsp.js';

// ---------------------------------------------------------------------------
// Pre-filtering: approximate the instrument's band when the file is a full mix.

export function filterSpec(instrument, isolated) {
  if (instrument === 'bass') return isolated ? { hp: 28, lp: 0 } : { hp: 35, lp: 1400 };
  return isolated ? { hp: 70, lp: 0 } : { hp: 180, lp: 7000 };
}

/** Band-filter and downmix a region of an AudioBuffer (or raw samples) to mono. */
export async function prepare(source, { start = 0, end, spec, sampleRate } = {}) {
  let buffer = source;
  if (source instanceof Float32Array) {
    buffer = new AudioBuffer({ length: source.length, numberOfChannels: 1, sampleRate });
    buffer.copyToChannel(source, 0);
  }
  const sr = buffer.sampleRate;
  const stop = Math.min(end ?? buffer.duration, buffer.duration);
  const len = Math.max(1, Math.floor((stop - start) * sr));
  const off = new OfflineAudioContext(1, len, sr);
  const src = off.createBufferSource();
  src.buffer = buffer;
  let node = src;
  const add = (type, f) => {
    for (let k = 0; k < 2; k++) {
      const b = off.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = 0.707;
      node.connect(b); node = b;
    }
  };
  if (spec?.hp) add('highpass', spec.hp);
  if (spec?.lp) add('lowpass', spec.lp);
  node.connect(off.destination);
  src.start(0, start, stop - start);
  const out = await off.startRendering();
  return out.getChannelData(0);
}

// ---------------------------------------------------------------------------
// Feature extraction.

export function extractFeatures(x, sr, instrument, { full = true } = {}) {
  const N = 2048, hop = 1024, win = hann(N);
  const nFrames = Math.max(0, Math.floor((x.length - N) / hop) + 1);
  const fr = sr / hop;
  const binHz = sr / N;
  const [lo, hi] = instrument === 'bass' ? [30, 4000] : [80, 8000];
  const hiCut = instrument === 'bass' ? 700 : 2500;
  const k0 = Math.max(1, Math.ceil(lo / binHz)), k1 = Math.min(N / 2 - 1, Math.floor(hi / binHz));
  const kHi = Math.round(hiCut / binHz);
  const bandBins = BAND_EDGES.map(([a, b], i) => {
    let s = Math.ceil(a / binHz), e = Math.floor(b / binHz);
    if (e < s) { s = e = Math.round(BANDS[i] / binHz); }
    return [Math.max(1, s), Math.min(N / 2 - 1, e)];
  });
  const nb = BANDS.length;

  const rms = new Float64Array(nFrames), peak = new Float64Array(nFrames);
  const cent = new Float64Array(nFrames), flat = new Float64Array(nFrames);
  const hiR = new Float64Array(nFrames), flux = new Float64Array(nFrames);
  const shapeFlux = new Float64Array(nFrames), move = new Float64Array(nFrames);
  const bandPow = new Float64Array(nFrames * nb);
  const re = new Float64Array(N), im = new Float64Array(N);
  const m2 = new Float64Array(N / 2), prev = new Float64Array(N / 2), prevShape = new Float64Array(N / 2);

  for (let f = 0; f < nFrames; f++) {
    const off = f * hop;
    let sumSq = 0, pk = 0;
    for (let i = 0; i < N; i++) {
      const s = x[off + i];
      sumSq += s * s;
      const a = s < 0 ? -s : s;
      if (a > pk) pk = a;
      re[i] = s * win[i]; im[i] = 0;
    }
    rms[f] = Math.sqrt(sumSq / N); peak[f] = pk;
    fft(re, im);
    let fl = 0, tot = 0, cw = 0, logSum = 0, cnt = 0, hs = 0, magSum = 0, dot = 0, nA = 0, nB = 0;
    for (let k = 1; k < N / 2; k++) {
      const p = re[k] * re[k] + im[k] * im[k];
      m2[k] = p;
      const mag = Math.sqrt(p);
      const d = mag - prev[k];
      if (d > 0) fl += d;
      if (k >= k0 && k <= k1) {
        tot += p; cw += k * binHz * p; logSum += Math.log(p + 1e-20); cnt++; magSum += mag;
        dot += mag * prev[k]; nA += p; nB += prev[k] * prev[k];
        if (k >= kHi) hs += p;
      }
      prev[k] = mag;
    }
    // Shape flux: change of the level-normalised spectrum (ignores pure volume changes).
    let sf = 0;
    for (let k = k0; k <= k1; k++) {
      const v = magSum > 0 ? Math.sqrt(m2[k]) / magSum : 0;
      const d = v - prevShape[k];
      if (d > 0) sf += d;
      prevShape[k] = v;
    }
    shapeFlux[f] = sf;
    move[f] = nA > 0 && nB > 0 ? 1 - dot / Math.sqrt(nA * nB) : 0;
    flux[f] = fl;
    cent[f] = tot > 0 ? cw / tot : 0;
    flat[f] = tot > 0 ? 10 * Math.log10(Math.exp(logSum / cnt) / (tot / cnt) + 1e-20) : -100;
    hiR[f] = tot > 0 ? hs / tot : 0;
    for (let b = 0; b < nb; b++) {
      const [s, e] = bandBins[b];
      let acc = 0;
      for (let k = s; k <= e; k++) acc += m2[k];
      bandPow[f * nb + b] = acc / (e - s + 1);
    }
  }

  // Active (non-silent) frames.
  let rmsMax = 0;
  for (const r of rms) rmsMax = Math.max(rmsMax, r);
  const thr = Math.max(rmsMax * Math.pow(10, -30 / 20), 1e-4);
  const active = new Uint8Array(nFrames);
  const actIdx = [];
  for (let f = 0; f < nFrames; f++) if (rms[f] > thr) { active[f] = 1; actIdx.push(f); }

  const pick = (arr) => actIdx.map((i) => arr[i]);
  const rmsDb = pick(rms).map(gainToDb);
  let sq = 0;
  for (const i of actIdx) sq += rms[i] * rms[i];
  const level = actIdx.length ? Math.sqrt(sq / actIdx.length) : 0;
  const crest = level > 0 ? gainToDb(percentile(pick(peak), 0.99) / level) : 0;
  // Waveform crest inside each frame: clipping flattens it, slow compression does not.

  const ltas = new Array(nb).fill(0);
  for (const i of actIdx) for (let b = 0; b < nb; b++) ltas[b] += bandPow[i * nb + b];
  for (let b = 0; b < nb; b++) ltas[b] = 10 * Math.log10(ltas[b] / Math.max(1, actIdx.length) + 1e-20);

  // Held-note frames: active and away from note attacks.
  const shapeOnsets = findOnsets(shapeFlux, active, 1.0);
  const held = Uint8Array.from(active);
  for (const o of shapeOnsets) for (let k = o - 1; k <= o + Math.round(0.09 * fr); k++) if (k >= 0 && k < nFrames) held[k] = 0;

  // Waveform crest inside held frames (after the attack, where a compressor is
  // in steady state): clipping flattens it, compression does not.
  const heldList = [];
  for (let i = 0; i < nFrames; i++) if (held[i]) heldList.push(i);
  const clipFrames = heldList.length >= 10 ? heldList : actIdx;
  const frameCrest = clipFrames.map((i) => gainToDb(peak[i] / (rms[i] + 1e-12)));

  const logCent = pick(cent).filter((c) => c > 0).map(Math.log);
  const feat = {
    sr, fr, nFrames, activeRatio: actIdx.length / Math.max(1, nFrames), instrument,
    level, levelDb: gainToDb(level), crest, clip: median(frameCrest),
    lra: percentile(rmsDb, 0.95) - percentile(rmsDb, 0.1),
    floor: percentile(rmsDb, 0.1) - percentile(rmsDb, 0.9),
    flatness: median(pick(flat)), hiRatio: median(pick(hiR)), centroid: median(pick(cent)),
    centroidVar: std(logCent), ltas,
  };
  if (!full || actIdx.length < 20) return feat;

  const onsets = findOnsets(flux, active, 0.8);
  const heldIdx = [];
  for (let i = 0; i < nFrames; i++) if (held[i]) heldIdx.push(i);
  feat.heldRatio = heldIdx.length / Math.max(1, actIdx.length);
  feat.movement = heldIdx.length ? mean(heldIdx.map((i) => move[i])) : 0;
  feat.tempo = estimateTempo(flux, fr);
  const envDb = Array.from(rms, (r) => gainToDb(r));
  feat.tremolo = segmentPeriodicity(envDb, held, fr, 3, 12, 0.2);
  feat.modulation = segmentPeriodicity(Array.from(cent, (c) => Math.log(c + 1)), held, fr, 0.5, 6, 0.3);
  feat.echo = detectEchoCepstrum(x, sr, instrument);
  feat.reverb = estimateReverb(envDb, active, onsets, fr, gainToDb(thr));
  feat.envCorr = envelopeCentroidCorr(rms, cent, actIdx);
  return feat;
}

function findOnsets(series, active, k) {
  const act = [];
  for (let i = 0; i < series.length; i++) if (active[i]) act.push(series[i]);
  const thr = mean(act) + k * std(act);
  const out = [];
  for (let i = 2; i < series.length - 2; i++) {
    const v = series[i];
    if (active[i] && v > thr && v >= series[i - 1] && v >= series[i + 1] && v >= series[i - 2] && v >= series[i + 2]) out.push(i);
  }
  return out;
}

/**
 * Periodicity of a control signal measured only inside held-note segments
 * (each linearly detrended), so note rhythm does not masquerade as modulation.
 */
function segmentPeriodicity(series, held, fr, fLo, fHi, minSegSec) {
  const minLen = Math.max(4, Math.round(minSegSec * fr));
  const lagMin = Math.max(1, Math.floor(fr / fHi)), lagMax = Math.ceil(fr / fLo);
  const num = new Float64Array(lagMax + 1), cnt = new Float64Array(lagMax + 1);
  let energy = 0, eCount = 0, covered = 0;
  let i = 0;
  while (i < series.length) {
    if (!held[i]) { i++; continue; }
    let j = i;
    while (j < series.length && held[j]) j++;
    const len = j - i;
    if (len >= minLen) {
      // Linear detrend.
      let sx = 0, sy = 0, sxx = 0, sxy = 0;
      for (let k = 0; k < len; k++) { const y = series[i + k]; sx += k; sy += y; sxx += k * k; sxy += k * y; }
      const slope = (len * sxy - sx * sy) / (len * sxx - sx * sx || 1);
      const icpt = (sy - slope * sx) / len;
      const v = new Float64Array(len);
      for (let k = 0; k < len; k++) v[k] = series[i + k] - (icpt + slope * k);
      for (let k = 0; k < len; k++) { energy += v[k] * v[k]; }
      eCount += len; covered += len;
      for (let l = 1; l <= Math.min(lagMax, len - 2); l++) {
        let acc = 0;
        for (let k = 0; k + l < len; k++) acc += v[k] * v[k + l];
        num[l] += acc; cnt[l] += len - l;
      }
    }
    i = j;
  }
  const none = { rate: 0, strength: 0, depth: 0, coverage: 0 };
  if (!eCount || energy <= 0) return none;
  const var0 = energy / eCount;
  let best = -1, bestL = 0;
  const r = new Float64Array(lagMax + 1);
  for (let l = 1; l <= lagMax; l++) r[l] = cnt[l] >= 2 * l ? num[l] / cnt[l] / var0 : 0;
  // First prominent local maximum in range: autocorrelation peaks at the period.
  for (let l = Math.max(2, lagMin); l < lagMax; l++) {
    if (r[l] > r[l - 1] && r[l] >= r[l + 1] && r[l] > best) { best = r[l]; bestL = l; }
  }
  if (!bestL) return { ...none, depth: Math.sqrt(var0), coverage: covered / series.length };
  // Parabolic refinement of the lag.
  const a = r[bestL - 1], b = r[bestL], c = r[bestL + 1];
  const shift = (a - 2 * b + c) !== 0 ? (0.5 * (a - c)) / (a - 2 * b + c) : 0;
  return { rate: fr / (bestL + clamp(shift, -0.5, 0.5)), strength: best, depth: Math.sqrt(var0), coverage: covered / series.length };
}

function estimateTempo(flux, fr) {
  const m = mean(flux);
  const x = Array.from(flux, (v) => v - m);
  const lagLo = Math.round((fr * 60) / 180), lagHi = Math.round((fr * 60) / 65);
  let best = -Infinity, bestLag = lagLo;
  for (let l = lagLo; l <= lagHi && l < x.length / 2; l++) {
    let acc = 0;
    for (let i = 0; i + l < x.length; i++) acc += x[i] * x[i + l];
    acc /= x.length - l;
    const bpm = (60 * fr) / l;
    const w = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 110) / 0.6, 2));
    if (acc * w > best) { best = acc * w; bestLag = l; }
  }
  return Math.round((60 * fr) / bestLag);
}

/**
 * Echo detection with the cepstrum of the average log spectrum: a delayed copy
 * of the signal adds a ripple across the spectrum whose period is 1/delay, which
 * shows up as a cepstral peak at the delay time. Musical repetition does not.
 */
function detectEchoCepstrum(x, sr, instrument) {
  const y = new Float32Array(Math.floor(x.length / 2));
  for (let i = 0; i < y.length; i++) y[i] = 0.5 * (x[2 * i] + x[2 * i + 1]);
  const sr2 = sr / 2;
  let N = 65536;
  while (N > 8192 && N > y.length) N >>= 1;
  const hop = N / 2;
  const win = hann(N);
  const binHz = sr2 / N;
  const [fLo, fHi] = instrument === 'bass' ? [60, 3000] : [150, 6000];
  const kLo = Math.ceil(fLo / binHz), kHi = Math.min(N / 2 - 1, Math.floor(fHi / binHz));
  const avg = new Float64Array(kHi - kLo + 1);
  const re = new Float64Array(N), im = new Float64Array(N);
  let frames = 0;
  for (let off = 0; off === 0 || off + N <= y.length; off += hop) {
    re.fill(0); im.fill(0);
    for (let i = 0; i < N && off + i < y.length; i++) re[i] = y[off + i] * win[i];
    fft(re, im);
    for (let k = kLo; k <= kHi; k++) avg[k - kLo] += Math.log(re[k] * re[k] + im[k] * im[k] + 1e-12);
    frames++;
  }
  for (let k = 0; k < avg.length; k++) avg[k] /= frames;
  const trend = movingAverage(avg, Math.round(40 / binHz));
  const P = nextPow2(avg.length * 2);
  const cr = new Float64Array(P), ci = new Float64Array(P);
  const w2 = hann(avg.length);
  for (let k = 0; k < avg.length; k++) cr[k] = (avg[k] - trend[k]) * w2[k];
  fft(cr, ci);
  const cep = new Float64Array(P / 2);
  for (let q = 0; q < P / 2; q++) cep[q] = Math.hypot(cr[q], ci[q]);
  const lagOf = (q) => q / (P * binHz);
  const maxLag = Math.min(1.4, (N / sr2) * 0.45);
  const qLo = Math.ceil(0.06 * P * binHz), qHi = Math.min(P / 2 - 2, Math.floor(maxLag * P * binHz));
  if (qHi <= qLo + 4) return { ms: 0, prom: 0, fb: 0 };
  let best = 0, bq = qLo;
  const vals = [];
  for (let q = qLo; q <= qHi; q++) { vals.push(cep[q]); if (cep[q] > best) { best = cep[q]; bq = q; } }
  const base = median(vals) || 1e-9;
  const q2 = Math.round(bq * 2);
  const fb = q2 < P / 2 - 1 ? Math.max(cep[q2 - 1], cep[q2], cep[q2 + 1]) / best : 0;
  return { ms: Math.round(lagOf(bq) * 1000), prom: best / base, fb };
}

/** Free-decay events (level falling >= 15 dB without a new note): the steepest
 * 6 dB fall in the tail of each tells how fast notes die away -> RT60 estimate. */
function estimateReverb(envDb, active, onsets, fr, floorDb) {
  const sm = movingAverage(envDb, 3);
  const n = sm.length;
  const isOnset = new Uint8Array(n);
  for (const o of onsets) for (let k = o - 1; k <= o + 1; k++) if (k >= 0 && k < n) isOnset[k] = 1;
  const rates = [];
  for (let i = 1; i < n - 2; i++) {
    if (!active[i] || sm[i] < sm[i - 1] || sm[i] < sm[i + 1]) continue;
    let j = i;
    while (j + 1 < n && sm[j + 1] <= sm[j] + 1.5 && !isOnset[j + 1] && sm[j + 1] > floorDb && j - i < 4 * fr) j++;
    if (j + 1 < n && sm[j + 1] <= floorDb && !isOnset[j + 1]) j++; // include the fall into silence
    const end = Math.max(sm[j], floorDb - 12);
    if (sm[i] - end >= 15) {
      // Skip the first 8 dB (dominated by the dry note's own release) and time the tail.
      let k0 = i;
      while (k0 < j && sm[k0] > sm[i] - 8) k0++;
      let best = 0;
      let m = k0;
      for (let k = k0; k < j; k++) {
        if (m < k) m = k;
        while (m < j && sm[k] - Math.max(sm[m], floorDb - 12) < 6) m++;
        const fall = sm[k] - Math.max(sm[m], floorDb - 12);
        if (fall >= 6) best = Math.max(best, fall / ((m - k) / fr));
      }
      if (best > 0) rates.push(best);
      i = j;
    }
  }
  if (!rates.length) return { rt: 0, conf: 0, events: 0 };
  const rate = percentile(rates, 0.75);
  // The dry note's own release steepens the measured fall, so scale up (calibrated on synthetic reverbs).
  const rt = clamp(84 / rate, 0.15, 8);
  // One measured note ending is weaker evidence than several.
  return { rt, conf: norm(rt, 0.9, 2.5) * Math.min(1, 0.6 + 0.2 * rates.length), events: rates.length };
}

function envelopeCentroidCorr(rms, cent, idx) {
  if (idx.length < 10) return 0;
  const a = idx.map((i) => gainToDb(rms[i])), b = idx.map((i) => Math.log(cent[i] + 1));
  const ma = mean(a), mb = mean(b);
  let num = 0, da = 0, dbb = 0;
  for (let i = 0; i < a.length; i++) { num += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; dbb += (b[i] - mb) ** 2; }
  return num / Math.sqrt(da * dbb + 1e-12);
}

// ---------------------------------------------------------------------------
// Scores and suggestions.

export function scores(f) {
  const bass = f.instrument === 'bass';
  // Clipping lowers the waveform crest inside each frame; distortion also fills the spectrum.
  // (Spectral fill is unreliable for bass, whose highs are mostly string noise.)
  const drive = bass
    ? norm(9.3 - f.clip, 0, 1.8)
    : clamp(0.7 * norm(9.7 - f.clip, 0, 2.3) + 0.3 * norm(f.flatness, -28, -12), 0, 1);
  const echo = f.echo ? norm(f.echo.prom, 45, 90) : 0;
  // Delay repeats also look like slow decays, so discount reverb when echoes are clear.
  const verb = f.reverb ? f.reverb.conf * (1 - 0.6 * echo) : 0;
  const tails = Math.max(echo, verb);
  // Delay/reverb tails even out levels and smear held notes; discount those effects.
  const comp = clamp(norm(5.5 - f.lra, 0, 4) * (1 - drive * 0.7) * (1 - 0.5 * tails), 0, 1);
  const trem = f.tremolo ? norm(f.tremolo.strength, 0.4, 0.8) * norm(f.tremolo.depth, 0.8, 2.5) : 0;
  const mod = f.movement !== undefined ? norm(f.movement, 0.045, 0.08) * (1 - drive * 0.8) * (1 - 0.7 * tails) : 0;
  // Brightness that tracks loudness; distortion does this too, so discount it.
  const wah = clamp(norm(f.envCorr ?? 0, 0.6, 0.85) * norm(f.centroidVar, 0.15, 0.35) * (1 - drive), 0, 1);
  return { drive, comp, trem, mod, echo, verb, wah };
}

const NOTE_VALUES = [[0.25, '1/16'], [1 / 3, '1/8 triplet'], [0.5, '1/8'], [2 / 3, '1/4 triplet'], [0.75, 'dotted 1/8'],
  [1, '1/4'], [1.5, 'dotted 1/4'], [2, '1/2']];

export function noteValue(ms, bpm) {
  if (!bpm) return '';
  const beat = 60000 / bpm, r = ms / beat;
  let best = null, err = Infinity;
  for (const [v, name] of NOTE_VALUES) {
    const e = Math.abs(r / v - 1);
    if (e < err) { err = e; best = name; }
  }
  return err < 0.07 ? `${best} note at ${bpm} BPM` : '';
}

const pct = (x) => `${Math.round(x * 100)}%`;
const r1 = (x) => Math.round(x * 10) / 10;

export function suggest(f) {
  const bass = f.instrument === 'bass';
  const s = scores(f);
  const out = [];
  const bright = norm(f.centroid, bass ? 250 : 1000, bass ? 1200 : 3200);
  const toneKnob = r1(2.5 + bright * 6);

  // Drive -------------------------------------------------------------------
  const driveWhy = `Waveform crest inside held notes is ${r1(f.clip)} dB (clean playing sits near 10 dB, clipping pushes it down)${bass ? '' : `, spectral fill ${r1(f.flatness)} dB`}.`;
  const alt = ' If it sounds woollier or buzzier than this, swap in the Fuzz.';
  if (bass) {
    if (s.drive >= 0.35) out.push({ type: 'bassdrive', conf: 0.35 + s.drive * 0.6, why: `Clipped, harmonically richer notes suggest a bass drive, blended with clean lows. ${driveWhy}${alt}`, values: { drive: r1(2 + s.drive * 7), tone: toneKnob, blend: r1(clamp(7 - s.drive * 5, 2, 7)), level: 5 } });
    else out.push({ type: 'bassdrive', conf: 0.2, optional: true, why: `Tone reads mostly clean; a low-gain drive can add grit if wanted. ${driveWhy}`, values: { drive: 1.5, tone: toneKnob, blend: 7, level: 5 } });
  } else if (s.drive < 0.35) {
    out.push({ type: 'overdrive', conf: 0.2, optional: true, why: `Tone reads clean. A light overdrive adds edge-of-breakup warmth if wanted. ${driveWhy}`, values: { drive: 1.5, tone: toneKnob, level: 5 } });
  } else if (s.drive < 0.65 || f.flatness < -13) {
    out.push({ type: 'overdrive', conf: 0.35 + s.drive * 0.55, why: `Notes are clipped but keep some dynamics: an overdrive or a crunchy amp. ${driveWhy}${alt}`, values: { drive: r1(clamp(2 + (s.drive - 0.35) * 12, 2, 8)), tone: toneKnob, level: 5 } });
  } else {
    out.push({ type: 'distortion', conf: 0.4 + s.drive * 0.55, why: `Hard-clipped, densely filled spectrum: a distortion pedal or high-gain amp. ${driveWhy}${alt}`, values: { drive: r1(clamp(4 + (s.drive - 0.65) * 12, 4, 9)), tone: toneKnob, level: 5 } });
  }

  // Compressor ----------------------------------------------------------------
  const compWhy = `Loudness range ${r1(f.lra)} dB, crest factor ${r1(f.crest)} dB.`;
  if (bass || s.comp > 0.4) {
    out.push({ type: 'compressor', conf: bass ? Math.max(0.5, s.comp) : s.comp, optional: !bass && s.comp < 0.5,
      why: `${s.comp > 0.5 ? 'Very even note levels without much clipping point to a compressor.' : 'Some level control is typical here.'} ${compWhy}`,
      values: { threshold: Math.round(-14 - s.comp * 20), ratio: r1(2 + s.comp * (bass ? 6 : 4)), attack: bass ? 15 : 8, release: 180, makeup: Math.round(3 + s.comp * 6) } });
  }

  // Envelope filter (mostly bass/funk guitar) ---------------------------------
  if (s.wah > (bass ? 0.35 : 0.65)) {
    out.push({ type: 'envfilter', conf: s.wah,
      why: `Brightness swings strongly with picking dynamics (variation ${r1(f.centroidVar)}, correlation ${r1(f.envCorr)}), the signature of an auto-wah.`,
      values: { sens: r1(4 + s.wah * 5), freq: bass ? 250 : 400, q: 5, mode: 'Lowpass', level: 5 } });
  }

  // Amp ------------------------------------------------------------------------
  const ltasShape = shape(f);
  out.push({ type: 'amp', conf: 0.9, core: true,
    why: `Base amp voicing. Spectrum reads ${ltasShape.text}.`,
    values: { gain: bass ? r1(1.5 + s.drive * 2.5) : r1(1.5 + s.drive * 3.5), bass: ltasShape.bass, mid: ltasShape.mid, treble: ltasShape.treble, master: 6,
      cab: bass ? 'Bass 8x10' : (s.drive > 0.6 ? 'Guitar 4x12' : 'Guitar 1x12') } });

  out.push({ type: 'eq', conf: 0.9, core: true, why: 'Starts flat. Press "Match EQ" to fit the reference spectrum automatically.', values: {} });

  // Modulation -------------------------------------------------------------------
  if (s.trem > 0.25) {
    out.push({ type: 'tremolo', conf: s.trem, why: `Held notes pulse in volume at ${r1(f.tremolo.rate)} Hz (${r1(f.tremolo.depth)} dB swings, periodicity ${r1(f.tremolo.strength)}).`,
      values: { rate: r1(f.tremolo.rate), depth: r1(clamp(2 + f.tremolo.depth * 1.5, 2, 10)), shape: 'Sine' } });
  }
  const modRate = f.modulation && f.modulation.rate > 0 && f.modulation.strength > 0.3 ? r1(f.modulation.rate) : 0.8;
  if (s.mod > 0.25) {
    out.push({ type: 'chorus', conf: s.mod,
      why: `Held notes keep shimmering instead of decaying smoothly (spectral movement ${r1(f.movement * 100)}%), typical of chorus. Phaser or flanger are close alternatives.`,
      values: { rate: modRate, depth: r1(clamp(3 + s.mod * 5, 3, 8)), mix: 5 } });
  } else if (!bass) {
    out.push({ type: 'chorus', conf: 0.1, optional: true, why: 'No clear modulation found. Add it for width if wanted.', values: { rate: 0.8, depth: 4, mix: 4 } });
  }

  // Delay ----------------------------------------------------------------------
  if (f.echo && f.echo.ms) {
    const nv = noteValue(f.echo.ms, f.tempo);
    const strong = s.echo > 0.3;
    out.push({ type: 'delay', conf: Math.max(0.1, s.echo), optional: !strong,
      why: strong
        ? `A delayed copy of the signal shows up ${f.echo.ms} ms later${nv ? ` (≈ ${nv})` : ''}${f.echo.fb > 0.25 ? ', with further repeats' : ''}.`
        : `No consistent echo detected. Strongest candidate is ${f.echo.ms} ms${nv ? ` (${nv})` : ''}.`,
      values: { time: f.echo.ms, feedback: r1(clamp(1.5 + f.echo.fb * 8, 1, 7)), tone: 5, mix: r1(clamp(f.echo.prom / 25, 1.5, 6)) } });
  }

  // Reverb -----------------------------------------------------------------------
  if (f.reverb) {
    const rt = f.reverb.rt;
    if (f.reverb.events >= 1) {
      const kind = rt < 1 ? 'room or spring' : rt < 2.5 ? 'plate' : 'hall / ambient';
      out.push({ type: 'reverb', conf: Math.max(0.15, s.verb), optional: s.verb < 0.3,
        why: `Measured ${f.reverb.events} note ending${f.reverb.events > 1 ? 's' : ''}: they fade over ~${r1(rt)} s (RT60 estimate), ${s.verb < 0.3 ? 'a fairly dry tone, maybe a small room' : `suggesting a ${kind} reverb`}.`,
        values: { decay: r1(clamp(rt, 0.4, 8)), predelay: rt > 2 ? 30 : 10, tone: 5, mix: r1(clamp(1 + s.verb * 4, 1, 6)) } });
    } else {
      out.push({ type: 'reverb', conf: 0.15, optional: true,
        why: 'Not enough gaps between notes to measure the room. Pick a section where notes stop and ring out to detect reverb.',
        values: { decay: 1.5, predelay: 10, tone: 5, mix: 2 } });
    }
  }

  const order = ['octave', 'envfilter', 'compressor', 'overdrive', 'bassdrive', 'distortion', 'fuzz', 'amp', 'eq', 'chorus', 'phaser', 'tremolo', 'delay', 'reverb'];
  out.sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
  for (const it of out) it.selected = it.core || (!it.optional && it.conf >= 0.3);
  return { scores: s, suggestions: out };
}

/** Coarse tonal balance from the long-term spectrum -> amp knob positions. */
function shape(f) {
  const bass = f.instrument === 'bass';
  const L = f.ltas;
  const avg = (lo, hi) => {
    const v = []; BANDS.forEach((c, i) => { if (c >= lo && c <= hi) v.push(L[i]); });
    return mean(v);
  };
  const lows = bass ? avg(40, 100) : avg(100, 250);
  const mids = bass ? avg(250, 800) : avg(400, 1600);
  const highs = bass ? avg(1250, 4000) : avg(2500, 6300);
  // Typical instrument spectra tilt downward; compare against that expectation.
  const tilt = bass ? [0, -12, -26] : [0, -6, -16];
  const dl = lows - tilt[0], dm = mids - tilt[1], dh = highs - tilt[2];
  const ref = (dl + dm + dh) / 3;
  const k = (d) => r1(clamp(5 + (d - ref) / 3, 1, 9));
  const midTxt = dm - ref < -3 ? 'scooped mids' : dm - ref > 3 ? 'forward mids' : 'balanced mids';
  const hiTxt = dh - ref > 3 ? 'bright' : dh - ref < -3 ? 'dark' : 'neutral treble';
  return { bass: k(dl), mid: k(dm), treble: k(dh), text: `${midTxt}, ${hiTxt}` };
}
