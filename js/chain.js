// Ordered chain of pedals plus offline rendering for analysis and matching.

import { Pedal, WORKLET_URL } from './pedals.js';
import { GEAR } from './gear.js';
import { LEGACY_TYPE_TO_MODEL, valuesFor } from './rig.js';

export class Chain extends EventTarget {
  constructor(ctx) {
    super();
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.pedals = [];
    this.rewire();
  }

  emit(kind) { this.dispatchEvent(new CustomEvent('change', { detail: { kind } })); }

  add(modelId, values = {}, index = this.pedals.length, enabled = true) {
    const p = new Pedal(this.ctx, modelId, values, enabled);
    this.pedals.splice(index, 0, p);
    this.rewire();
    this.emit('structure');
    return p;
  }

  remove(uid) {
    const i = this.pedals.findIndex((p) => p.uid === uid);
    if (i < 0) return;
    const [p] = this.pedals.splice(i, 1);
    this.rewire();
    p.dispose();
    this.emit('structure');
  }

  move(uid, toIndex) {
    const i = this.pedals.findIndex((p) => p.uid === uid);
    if (i < 0) return;
    const [p] = this.pedals.splice(i, 1);
    this.pedals.splice(Math.min(toIndex, this.pedals.length), 0, p);
    this.rewire();
    this.emit('structure');
  }

  get(uid) { return this.pedals.find((p) => p.uid === uid); }

  /** Swap one pedal for another model in place. */
  replace(uid, modelId, values) {
    const i = this.pedals.findIndex((p) => p.uid === uid);
    if (i < 0) return null;
    const old = this.pedals[i];
    const p = new Pedal(this.ctx, modelId, values, old.enabled);
    this.pedals[i] = p;
    this.rewire();
    old.dispose();
    this.emit('structure');
    return p;
  }

  rewire() {
    this.input.disconnect();
    for (const p of this.pedals) p.output.disconnect();
    let prev = this.input;
    for (const p of this.pedals) { prev.connect(p.input); prev = p.output; }
    prev.connect(this.output);
  }

  toJSON() {
    return this.pedals.map((p) => ({ model: p.modelId, enabled: p.enabled, values: { ...p.values } }));
  }

  load(list) {
    for (const p of this.pedals) p.dispose();
    this.pedals = normalizeChain(list).map((it) => new Pedal(this.ctx, it.model, it.values, it.enabled !== false));
    this.rewire();
    this.emit('structure');
  }
}

/**
 * Render `buffer` (from `offset`, for `seconds`, plus `tail` seconds of effect
 * ring-out) through a serialized chain.
 * Returns a mono Float32Array at the buffer's sample rate.
 */
export async function renderChain(chainJSON, buffer, { seconds = 8, offset = 0, tail = 0 } = {}) {
  const sr = buffer.sampleRate;
  const dur = Math.min(seconds, buffer.duration - offset);
  const len = Math.max(1, Math.floor((dur + tail) * sr));
  const off = new OfflineAudioContext(1, len, sr);
  chainJSON = normalizeChain(chainJSON);
  if (chainJSON.some((p) => GEAR[p.model]?.engine === 'octave')) {
    await off.audioWorklet.addModule(WORKLET_URL);
  }
  const chain = new Chain(off);
  chain.load(chainJSON);
  const src = off.createBufferSource();
  src.buffer = buffer;
  src.connect(chain.input);
  chain.output.connect(off.destination);
  src.start(0, offset, dur);
  const out = await off.startRendering();
  return out.getChannelData(0);
}

/** Accept current ({model}) and legacy ({type}) chain entries; drop unknown models. */
export function normalizeChain(list) {
  return list
    .map((it) => {
      if (it.model) return it;
      const model = GEAR[LEGACY_TYPE_TO_MODEL[it.type]];
      return model ? { ...it, model: model.id, values: valuesFor(model, it.values || {}) } : it;
    })
    .filter((it) => GEAR[it.model]);
}
