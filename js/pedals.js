// DSP engines (built from Web Audio nodes) and the Pedal wrapper that drives an
// engine from a real gear model's controls (see gear.js).

import { setP, dbToGain, makeImpulse, shaperCurve, ABS_CURVE, clamp } from './dsp.js';
import { GEAR, ENGINE_PARAMS, CATEGORY_LABEL, CATEGORY_COLOR } from './gear.js';

export const WORKLET_URL = new URL('./worklets/octave.js', import.meta.url).href;

function biquad(ctx, type, freq, q = 0.707, gain = 0) {
  const f = ctx.createBiquadFilter();
  f.type = type; f.frequency.value = freq; f.Q.value = q; f.gain.value = gain;
  return f;
}
function chainNodes(...nodes) { for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]); }
const toneHz = (t, lo, oct) => lo * Math.pow(2, (t / 10) * oct);
const eqDb = (v) => (v - 5) * 2.4;

// ---------------------------------------------------------------------------
// Engines: defaults are "engine intent" values (see ENGINE_PARAMS in gear.js).

export const ENGINES = {
  drive: {
    defaults: { drive: 5, tone: 5, level: 5, blend: 0, bass: 5, mid: 5, treble: 5 },
    mix: (v, vo) => {
      const b = (vo.hasBlend ? v.blend / 10 : 0) + (vo.dryBlend ? vo.dryBlend * (1 - v.drive / 12) : 0);
      return { dry: clamp(b, 0, 1) * 0.8, wet: 1 - clamp(b, 0, 1) * 0.35 };
    },
    build(ctx, inp, wet, vo) {
      const hp = biquad(ctx, 'highpass', vo.preHp ?? 100);
      const mid = biquad(ctx, 'peaking', vo.midHz ?? 800, 0.8, vo.midDb ?? 0);
      const ws = ctx.createWaveShaper(); ws.oversample = '4x';
      const dc = biquad(ctx, 'highpass', 25);
      const tone = biquad(ctx, 'lowpass', 4000, 0.6);
      const low = biquad(ctx, 'lowshelf', 120), mid2 = biquad(ctx, 'peaking', 800, 0.8), high = biquad(ctx, 'highshelf', 3000);
      const lvl = ctx.createGain();
      const nodes = [inp, hp, mid, ws, dc, tone, low, mid2, high, lvl, wet];
      if (vo.octUp) {
        // Octave-up fuzz: full-wave rectify before the clipper.
        const rect = ctx.createWaveShaper(); rect.curve = ABS_CURVE;
        const rhp = biquad(ctx, 'highpass', 60);
        nodes.splice(3, 0, rect, rhp);
      }
      chainNodes(...nodes);
      let lastDrive = null;
      return {
        update(v) {
          const d = clamp(v.drive * (vo.driveScale ?? 1), 0, 12);
          if (d !== lastDrive) { ws.curve = shaperCurve(vo.clip || 'overdrive', d, vo.asym); lastDrive = d; }
          setP(tone.frequency, toneHz(v.tone, vo.toneLo ?? 600, vo.toneOct ?? 4.5), ctx);
          setP(low.gain, eqDb(v.bass), ctx); setP(mid2.gain, eqDb(v.mid), ctx); setP(high.gain, eqDb(v.treble), ctx);
          setP(lvl.gain, dbToGain((v.level - 5) * 2.4) * (vo.out ?? 0.5), ctx);
        },
      };
    },
  },

  amp: {
    defaults: { gain: 4, bass: 5, mid: 5, treble: 5, presence: 5, master: 6 },
    mix: () => ({ dry: 0, wet: 1 }),
    build(ctx, inp, wet, vo) {
      const hp = biquad(ctx, 'highpass', vo.preHp ?? 70);
      const tight = biquad(ctx, 'highpass', vo.tight ? 90 + vo.tight * 30 : 20);
      const ws = ctx.createWaveShaper(); ws.oversample = '4x';
      const low = biquad(ctx, 'lowshelf', vo.lowHz ?? 120);
      const mid = biquad(ctx, 'peaking', vo.midHz ?? 700, vo.midQ ?? 0.8);
      const high = biquad(ctx, 'highshelf', vo.highHz ?? 3000);
      const pres = biquad(ctx, 'peaking', vo.presHz ?? 4500, 0.9);
      const sparkle = biquad(ctx, 'peaking', 6000, 1, vo.sparkle ?? 0);
      const [cH, cP, cPg, cL] = vo.cab ?? [80, 2000, 3, 5000];
      const cabHp = biquad(ctx, 'highpass', cH), cabPk = biquad(ctx, 'peaking', cP, 1, cPg), cabLp = biquad(ctx, 'lowpass', cL, 0.7);
      const master = ctx.createGain();
      chainNodes(inp, hp, tight, ws, low, mid, high, pres, sparkle, cabHp, cabPk, cabLp, master, wet);
      let lastGain = null;
      return {
        update(v) {
          const g = clamp(v.gain * (vo.gainScale ?? 1), 0, 13);
          if (g !== lastGain) { ws.curve = shaperCurve('amp', g); lastGain = g; }
          setP(low.gain, eqDb(v.bass), ctx); setP(mid.gain, eqDb(v.mid), ctx); setP(high.gain, eqDb(v.treble), ctx);
          setP(pres.gain, eqDb(v.presence) * 0.8, ctx);
          setP(master.gain, dbToGain((v.master - 6) * 3) * (vo.out ?? 0.7), ctx);
        },
      };
    },
  },

  eq: {
    defaults: { level: 0, g0: 0, g1: 0, g2: 0, g3: 0, g4: 0, g5: 0, g6: 0, g7: 0, g8: 0, g9: 0 },
    mix: () => ({ dry: 0, wet: 1 }),
    build(ctx, inp, wet, vo) {
      const filters = vo.bands.map(([f, t]) => biquad(ctx, t, f, 1.1));
      const lvl = ctx.createGain();
      chainNodes(inp, ...filters, lvl, wet);
      return { update(v) { filters.forEach((f, i) => setP(f.gain, v[`g${i}`] ?? 0, ctx)); setP(lvl.gain, dbToGain(v.level), ctx); } };
    },
  },

  compressor: {
    defaults: { threshold: -24, ratio: 4, attack: 10, release: 200, makeup: 6, blend: 0, tone: 5 },
    mix: (v) => ({ dry: v.blend / 10, wet: 1 - (v.blend / 10) * 0.5 }),
    build(ctx, inp, wet, vo) {
      const c = ctx.createDynamicsCompressor(); c.knee.value = vo.knee ?? 6;
      const tone = biquad(ctx, 'highshelf', 3000);
      const g = ctx.createGain();
      chainNodes(inp, c, tone, g, wet);
      return {
        update(v) {
          setP(c.threshold, v.threshold, ctx); setP(c.ratio, v.ratio, ctx);
          setP(c.attack, v.attack / 1000, ctx); setP(c.release, v.release / 1000, ctx);
          setP(tone.gain, eqDb(v.tone), ctx); setP(g.gain, dbToGain(v.makeup), ctx);
        },
      };
    },
  },

  envfilter: {
    defaults: { sens: 6, freq: 300, q: 5, mode: 'Lowpass', level: 5 },
    mix: () => ({ dry: 0, wet: 1 }),
    build(ctx, inp, wet) {
      const f = biquad(ctx, 'lowpass', 300, 5);
      const lvl = ctx.createGain();
      chainNodes(inp, f, lvl, wet);
      const rect = ctx.createWaveShaper(); rect.curve = ABS_CURVE;
      const smooth = biquad(ctx, 'lowpass', 12, 0.5);
      const sens = ctx.createGain();
      chainNodes(inp, rect, smooth, sens);
      sens.connect(f.frequency);
      return {
        update(v) {
          f.type = v.mode === 'Bandpass' ? 'bandpass' : 'lowpass';
          setP(f.frequency, v.freq, ctx); setP(f.Q, v.q, ctx);
          setP(sens.gain, (v.sens / 10) * 14000, ctx);
          setP(lvl.gain, dbToGain((v.level - 5) * 2.4) * (v.mode === 'Bandpass' ? 2.2 : 1), ctx);
        },
      };
    },
  },

  octave: {
    defaults: { sub: 6, sub2: 0, dry: 7, tone: 4 },
    mix: (v) => ({ dry: v.dry / 10, wet: 1 }),
    build(ctx, inp, wet) {
      const node = new AudioWorkletNode(ctx, 'octave-down', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
      const split = ctx.createChannelSplitter(2);
      const g1 = ctx.createGain(), g2 = ctx.createGain();
      const tone = biquad(ctx, 'lowpass', 400);
      inp.connect(node); node.connect(split);
      split.connect(g1, 0); split.connect(g2, 1);
      g1.connect(tone); g2.connect(tone); tone.connect(wet);
      return {
        update(v) {
          setP(g1.gain, (v.sub / 10) * 1.6, ctx); setP(g2.gain, (v.sub2 / 10) * 1.6, ctx);
          setP(tone.frequency, 120 * Math.pow(2, (v.tone / 10) * 4), ctx);
        },
      };
    },
  },

  chorus: {
    defaults: { rate: 0.8, depth: 5, mix: 5, tone: 5 },
    mix: (v) => ({ dry: 1 - (v.mix / 10) * 0.3, wet: (v.mix / 10) * 0.8 }),
    build(ctx, inp, wet) {
      const d = ctx.createDelay(0.05); d.delayTime.value = 0.012;
      const lfo = ctx.createOscillator(); const depth = ctx.createGain();
      const tone = biquad(ctx, 'lowpass', 6000);
      lfo.connect(depth); depth.connect(d.delayTime);
      chainNodes(inp, d, tone, wet);
      lfo.start();
      return {
        update(v) { setP(lfo.frequency, v.rate, ctx); setP(depth.gain, (v.depth / 10) * 0.006, ctx); setP(tone.frequency, toneHz(v.tone, 1500, 3.5), ctx); },
        dispose() { lfo.stop(); },
      };
    },
  },

  phaser: {
    defaults: { rate: 0.5, depth: 6, feedback: 3, mix: 7 },
    mix: (v) => ({ dry: 1 - (v.mix / 10) * 0.3, wet: (v.mix / 10) * 0.7 }),
    build(ctx, inp, wet, vo) {
      const sum = ctx.createGain();
      const stages = Array.from({ length: vo.stages ?? 4 }, () => biquad(ctx, 'allpass', 900, 0.5));
      const fb = ctx.createGain(); const fbDelay = ctx.createDelay(0.01); fbDelay.delayTime.value = 0.003;
      chainNodes(inp, sum, ...stages, wet);
      chainNodes(stages[stages.length - 1], fb, fbDelay, sum);
      const lfo = ctx.createOscillator(); const depth = ctx.createGain();
      lfo.connect(depth); stages.forEach((s) => depth.connect(s.frequency));
      lfo.start();
      return {
        update(v) { setP(lfo.frequency, v.rate, ctx); setP(depth.gain, (v.depth / 10) * 800, ctx); setP(fb.gain, (v.feedback / 10) * 0.7, ctx); },
        dispose() { lfo.stop(); },
      };
    },
  },

  flanger: {
    defaults: { rate: 0.3, depth: 5, manual: 3, feedback: 5, mix: 6 },
    mix: (v) => ({ dry: 1 - (v.mix / 10) * 0.3, wet: (v.mix / 10) * 0.75 }),
    build(ctx, inp, wet) {
      const d = ctx.createDelay(0.03);
      const fb = ctx.createGain();
      const lfo = ctx.createOscillator(); lfo.type = 'triangle';
      const depth = ctx.createGain();
      lfo.connect(depth); depth.connect(d.delayTime);
      chainNodes(inp, d, wet);
      chainNodes(d, fb, d);
      lfo.start();
      return {
        update(v) {
          const base = v.manual / 1000;
          setP(d.delayTime, base, ctx);
          setP(depth.gain, Math.min(base * 0.9, (v.depth / 10) * 0.004), ctx);
          setP(lfo.frequency, v.rate, ctx);
          setP(fb.gain, (v.feedback / 10) * 0.85, ctx);
        },
        dispose() { lfo.stop(); },
      };
    },
  },

  tremolo: {
    defaults: { rate: 5, depth: 6, shape: 'Sine' },
    mix: () => ({ dry: 0, wet: 1 }),
    build(ctx, inp, wet) {
      const vca = ctx.createGain();
      const lfo = ctx.createOscillator(); const depth = ctx.createGain();
      lfo.connect(depth); depth.connect(vca.gain);
      chainNodes(inp, vca, wet);
      lfo.start();
      return {
        update(v) {
          lfo.type = (v.shape || 'Sine').toLowerCase();
          setP(lfo.frequency, v.rate, ctx);
          const d = (v.depth / 10) * (v.shape === 'Square' ? 0.4 : 0.5);
          setP(vca.gain, 1 - d, ctx); setP(depth.gain, d, ctx);
        },
        dispose() { lfo.stop(); },
      };
    },
  },

  delay: {
    defaults: { time: 380, feedback: 3.5, tone: 6, mix: 3.5, mod: 0 },
    mix: (v) => ({ dry: 1, wet: v.mix / 10 }),
    build(ctx, inp, wet, vo) {
      const d = ctx.createDelay(2.1);
      const tone = biquad(ctx, 'lowpass', 4000, 0.5);
      const fb = ctx.createGain();
      const sat = ctx.createWaveShaper(); sat.curve = shaperCurve('overdrive', vo.analog ? 1.5 : 0);
      const lfo = ctx.createOscillator(); lfo.frequency.value = vo.tape ? 0.9 : 0.5;
      const wobble = ctx.createGain();
      lfo.connect(wobble); wobble.connect(d.delayTime);
      chainNodes(inp, d, wet);
      chainNodes(d, tone, sat, fb, d);
      lfo.start();
      return {
        update(v) {
          setP(d.delayTime, Math.min(2, v.time / 1000), ctx);
          setP(fb.gain, (v.feedback / 10) * 0.9, ctx);
          setP(tone.frequency, toneHz(v.tone, vo.analog ? 600 : 900, vo.analog ? 3.3 : 4), ctx);
          setP(wobble.gain, (v.mod / 10) * 0.003 + (vo.tape ? 0.0008 : 0), ctx);
        },
        dispose() { lfo.stop(); },
      };
    },
  },

  reverb: {
    defaults: { decay: 2, predelay: 10, tone: 5, mix: 2.5, style: 'hall' },
    mix: (v) => ({ dry: 1 - (v.mix / 10) * 0.25, wet: (v.mix / 10) * 1.2 }),
    build(ctx, inp, wet, vo) {
      const pre = ctx.createDelay(0.5);
      const conv = ctx.createConvolver(); conv.normalize = true;
      chainNodes(inp, pre, conv, wet);
      let key = '', timer = null;
      const regen = (v) => { conv.buffer = makeImpulse(ctx, v.decay, v.tone, v.style || vo.style || 'hall'); };
      return {
        update(v) {
          setP(pre.delayTime, v.predelay / 1000, ctx);
          const k = `${v.decay}|${v.tone}|${v.style || vo.style}`;
          if (k === key) return;
          key = k;
          if (ctx instanceof OfflineAudioContext || !conv.buffer) regen(v);
          else { clearTimeout(timer); timer = setTimeout(() => regen(v), 80); }
        },
      };
    },
  },
};

// ---------------------------------------------------------------------------
// Control <-> engine translation

function lin(c, v) {
  const t = clamp((v - c.min) / (c.max - c.min), 0, 1);
  const [a, b] = c.range;
  if (c.curve === 'log' && a > 0 && b > 0) return a * Math.pow(b / a, t);
  return a + t * (b - a);
}
function invLin(c, e) {
  const [a, b] = c.range;
  let t;
  if (c.curve === 'log' && a > 0 && b > 0) t = Math.log(Math.max(e, 1e-6) / a) / Math.log(b / a);
  else t = (e - a) / (b - a || 1);
  const v = c.min + clamp(t, 0, 1) * (c.max - c.min);
  const step = c.step || 0.1;
  return +clamp(Math.round(v / step) * step, c.min, c.max).toFixed(3);
}

export function modelDefaults(model) {
  const v = {};
  for (const c of model.controls) v[c.key] = c.def;
  return v;
}

/** Model control values -> engine parameter values. */
export function toEngine(model, values) {
  const e = { ...ENGINES[model.engine].defaults, ...(model.voicing?.style ? { style: model.voicing.style } : {}), ...(model.fixed || {}) };
  for (const c of model.controls) {
    const v = values[c.key] ?? c.def;
    if (c.type === 'select') Object.assign(e, c.set[v] || c.set[c.def] || {});
    else e[c.to] = lin(c, v);
  }
  return e;
}

/** Engine parameter values ("intent") -> this model's control values. */
export function fromEngine(model, engineValues) {
  const out = {};
  for (const c of model.controls) {
    if (c.type === 'knob') out[c.key] = engineValues[c.to] !== undefined ? invLin(c, engineValues[c.to]) : c.def;
  }
  // Selectors second, judged on the full engine result so options that change
  // nothing ("Bright: Off") compete fairly with ones that do.
  for (const c of model.controls) {
    if (c.type !== 'select') continue;
    const keys = [...new Set(c.options.flatMap((o) => Object.keys(c.set[o])))].filter((k) => engineValues[k] !== undefined);
    if (!keys.length) { out[c.key] = c.def; continue; }
    let best = c.def, bestErr = Infinity;
    for (const opt of c.options) {
      const e = toEngine(model, { ...out, [c.key]: opt });
      let err = 0;
      for (const k of keys) {
        const want = engineValues[k], got = e[k];
        if (typeof want === 'string' || typeof got === 'string') err += want === got ? 0 : 1;
        else { const [lo, hi] = ENGINE_PARAMS[k] || [0, 10]; err += Math.abs(got - want) / (hi - lo); }
      }
      if (err < bestErr - 1e-9) { bestErr = err; best = opt; }
    }
    out[c.key] = best;
  }
  return out;
}

export function modelInfo(model) {
  return {
    color: CATEGORY_COLOR[model.category], category: CATEGORY_LABEL[model.category],
    sub: model.basedOn ? `Models ${model.basedOn}` : CATEGORY_LABEL[model.category],
  };
}

let uidCounter = 0;

export class Pedal {
  constructor(ctx, modelId, values = {}, enabled = true) {
    const model = GEAR[modelId];
    if (!model) throw new Error(`Unknown gear model: ${modelId}`);
    this.ctx = ctx; this.model = model; this.modelId = modelId;
    this.engineDef = ENGINES[model.engine];
    this.uid = `p${++uidCounter}`;
    this.values = { ...modelDefaults(model), ...values };
    this.enabled = enabled;
    this.input = ctx.createGain(); this.output = ctx.createGain();
    this.dry = ctx.createGain(); this.wet = ctx.createGain();
    this.input.connect(this.dry); this.dry.connect(this.output);
    this.wet.connect(this.output);
    this.engine = this.engineDef.build(ctx, this.input, this.wet, model.voicing || {});
    this.apply();
  }

  get category() { return this.model.category; }
  engineValues() { return toEngine(this.model, this.values); }

  apply() {
    const e = this.engineValues();
    this.engine.update(e);
    const m = this.enabled ? this.engineDef.mix(e, this.model.voicing || {}) : { dry: 1, wet: 0 };
    setP(this.dry.gain, m.dry, this.ctx);
    setP(this.wet.gain, m.wet, this.ctx);
  }

  set(key, value) { this.values[key] = value; this.apply(); }
  setAll(values) { Object.assign(this.values, values); this.apply(); }
  setEnabled(on) { this.enabled = on; this.apply(); }

  dispose() {
    try { this.engine.dispose?.(); } catch { /* already stopped */ }
    this.input.disconnect(); this.output.disconnect();
  }
}
