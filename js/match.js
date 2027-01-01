// Compare your tone against the reference, auto-match EQ, and refine knob
// settings by rendering the chain offline and minimising the tone difference.

import { BANDS, clamp, mean } from './dsp.js';
import { extractFeatures, prepare } from './analyzer.js';
import { renderChain } from './chain.js';
import { GEAR, TUNABLE } from './gear.js';

export function bandRange(instrument, isolated) {
  if (instrument === 'bass') return isolated ? [31.5, 5000] : [40, 1250];
  return isolated ? [80, 10000] : [200, 6300];
}

/** Level-normalised long-term spectrum (dB) restricted to the comparison range. */
export function normalisedLtas(f, range) {
  const idx = BANDS.map((c, i) => (c >= range[0] && c <= range[1] ? i : -1)).filter((i) => i >= 0);
  const m = mean(idx.map((i) => f.ltas[i]));
  return BANDS.map((c, i) => (idx.includes(i) ? f.ltas[i] - m : null));
}

export function compare(ref, mine, range) {
  const a = normalisedLtas(ref, range), b = normalisedLtas(mine, range);
  const diffs = a.map((v, i) => (v === null ? null : v - b[i]));
  const valid = diffs.filter((d) => d !== null);
  const spec = mean(valid.map(Math.abs));
  const dCrest = Math.abs(ref.crest - mine.crest);
  const dLra = Math.abs(ref.lra - mine.lra);
  const dFlat = Math.abs(ref.flatness - mine.flatness);
  const penalty = spec * 4 + dCrest * 1.2 + dLra * 0.6 + dFlat * 1.2;
  return {
    score: Math.round(clamp(100 - penalty, 0, 100)), penalty,
    spec, dCrest, dLra, dFlat, ref: a, mine: b, diffs,
    gainTrim: mine.level > 0 ? ref.level / mine.level : 1,
  };
}

/** Render a chain through the source and extract comparable features. */
export async function measure(chainJSON, sourceBuffer, ctxInfo) {
  const { instrument, spec, seconds = 8 } = ctxInfo;
  const rendered = await renderChain(chainJSON, sourceBuffer, { seconds, tail: 1.5 });
  const filtered = await prepare(rendered, { spec, sampleRate: sourceBuffer.sampleRate });
  return { features: extractFeatures(filtered, sourceBuffer.sampleRate, instrument, { full: false }), rendered };
}

/** Iteratively set the EQ pedal's bands so the spectra line up. */
export async function matchEq(chainJSON, eqIndex, sourceBuffer, refFeatures, ctxInfo, onStep) {
  const json = structuredClone(chainJSON);
  const eq = json[eqIndex];
  const model = GEAR[eq.model];
  const bands = model.voicing.bands;
  const range = ctxInfo.range;
  let result;
  for (let iter = 0; iter < 4; iter++) {
    const { features } = await measure(json, sourceBuffer, ctxInfo);
    result = compare(refFeatures, features, range);
    onStep?.(iter, result);
    model.controls.forEach((c) => {
      const m = /^g(\d+)$/.exec(c.to || '');
      if (!m) return;
      const [f, type] = bands[+m[1]];
      const near = [];
      BANDS.forEach((cf, i) => {
        const d = result.diffs[i];
        if (d === null) return;
        const oct = Math.log2(cf / f);
        if ((type === 'lowshelf' && oct <= 0.5) || (type === 'highshelf' && oct >= -0.5) || Math.abs(oct) <= 0.6) near.push(d);
      });
      if (!near.length) return;
      const stepDb = mean(near) * (type === 'peaking' ? 0.6 : 0.5);
      // Control units map linearly onto dB for EQ bands.
      const perDb = (c.max - c.min) / (c.range[1] - c.range[0]);
      const v = (eq.values[c.key] ?? c.def) + stepDb * perDb;
      eq.values[c.key] = Math.round(clamp(v, c.min, c.max) * 2) / 2;
    });
  }
  const { features } = await measure(json, sourceBuffer, ctxInfo);
  result = compare(refFeatures, features, range);
  return { chain: json, result };
}

/**
 * Coordinate descent over every enabled pedal's tone-shaping knobs (drive, tone,
 * EQ, amp, compressor...). Time-based effects are left alone.
 */
export async function refine(chainJSON, sourceBuffer, refFeatures, ctxInfo, onProgress, shouldStop) {
  const json = structuredClone(chainJSON);
  const targets = [];
  json.forEach((p, pi) => {
    if (p.enabled === false) return;
    for (const c of GEAR[p.model].controls) if (c.type === 'knob' && TUNABLE.has(c.to)) targets.push({ pi, c });
  });
  const evalChain = async () => compare(refFeatures, (await measure(json, sourceBuffer, ctxInfo)).features, ctxInfo.range);
  let best = await evalChain();
  const start = best.score;
  const rounds = 3;
  let done = 0;
  const total = rounds * targets.length;
  for (let round = 0; round < rounds; round++) {
    const frac = [0.15, 0.08, 0.04][round];
    for (const { pi, c } of targets) {
      if (shouldStop?.()) return { chain: json, result: best, start };
      const vals = json[pi].values;
      const cur = vals[c.key] ?? c.def;
      const step = (c.max - c.min) * frac;
      const q = c.step || 0.1;
      for (const dir of [1, -1]) {
        const next = Math.round(clamp(cur + dir * step, c.min, c.max) / q) * q;
        if (next === cur) continue;
        vals[c.key] = +next.toFixed(3);
        const r = await evalChain();
        if (r.penalty < best.penalty - 0.05) { best = r; break; }
        vals[c.key] = cur;
      }
      done++;
      onProgress?.(done / total, best);
    }
  }
  return { chain: json, result: best, start };
}
