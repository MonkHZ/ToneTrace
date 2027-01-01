// "My rig": which real gear the suggestions should use, and how a suggestion's
// sound intent is translated onto a specific model's knobs.

import { GEAR, SUBSTITUTES, standaloneModels, deviceModels, DEVICES, CATEGORY_LABEL } from './gear.js';
import { fromEngine, toEngine, ENGINES } from './pedals.js';

const KEY = 'tonetrace.rig.v1';

export const LEGACY_TYPE_TO_MODEL = {
  overdrive: 'ibanez-ts808', bassdrive: 'tech21-bddi', distortion: 'boss-ds1', fuzz: 'ehx-bigmuff', amp: 'fender-twin',
  eq: 'boss-ge7', chorus: 'boss-ce2', phaser: 'mxr-phase90', tremolo: 'boss-tr2', delay: 'mxr-carboncopy',
  reverb: 'ehx-holygrail', envfilter: 'mutron-3', compressor: 'mxr-dynacomp', octave: 'boss-oc2',
};

/** mode: 'iconic' (classic gear), 'pedals' (owned pedals/amps), 'device' (a multi-effects unit). */
export function loadRig() {
  try {
    const r = JSON.parse(localStorage.getItem(KEY));
    if (r && r.mode) return { owned: [], device: 'boss-gx100', strict: false, ...r, owned: (r.owned || []).filter((id) => GEAR[id]) };
  } catch { /* storage unavailable or corrupt */ }
  return { mode: 'iconic', owned: [], device: 'boss-gx100', strict: false };
}
export function saveRig(rig) {
  try { localStorage.setItem(KEY, JSON.stringify(rig)); } catch { /* storage unavailable */ }
}

export function rigLabel(rig) {
  if (rig.mode === 'device') { const d = DEVICES[rig.device]; return d ? `${d.brand} ${d.name}` : 'Multi-effects'; }
  if (rig.mode === 'pedals') return `My gear (${rig.owned.length})`;
  return 'Classic gear';
}

/** Models a user can pick from for a category under the current rig. */
export function choicesFor(category, rig, instrument) {
  let list;
  if (rig.mode === 'device') list = deviceModels(rig.device);
  else if (rig.mode === 'pedals') list = rig.owned.map((id) => GEAR[id]).filter((m) => m && !m.device);
  else list = standaloneModels();
  list = list.filter((m) => m.category === category);
  return sortForInstrument(list, instrument);
}

/** All models of a category regardless of rig (for "other gear" in the switcher). */
export function allFor(category, instrument) {
  return sortForInstrument(standaloneModels().filter((m) => m.category === category), instrument);
}

function sortForInstrument(list, instrument) {
  const bass = instrument === 'bass';
  return [...list].sort((a, b) => (bass ? (b.bass ? 1 : 0) - (a.bass ? 1 : 0) : (a.bass ? 1 : 0) - (b.bass ? 1 : 0))
    || (b.iconic ? 1 : 0) - (a.iconic ? 1 : 0));
}

// Drive and gain knobs are scaled per model, so carry the *effective* amount across.
function scaleOf(model) {
  if (model.engine === 'drive') return { key: 'drive', s: model.voicing?.driveScale ?? 1 };
  if (model.engine === 'amp') return { key: 'gain', s: model.voicing?.gainScale ?? 1 };
  return null;
}

/** Engine values of a pedal expressed as model-independent intent. */
export function intentOf(model, values) {
  const e = toEngine(model, values);
  const sc = scaleOf(model);
  if (sc) e[sc.key] = e[sc.key] * sc.s;
  return e;
}

/** Intent -> control values for `model`. */
export function valuesFor(model, intent) {
  const e = { ...ENGINES[model.engine].defaults, ...intent };
  if (model.engine === 'eq' && intent.eqCurve) Object.assign(e, eqFromCurve(model.voicing.bands, intent.eqCurve));
  const sc = scaleOf(model);
  if (sc && intent[sc.key] !== undefined) e[sc.key] = Math.min(10, intent[sc.key] / sc.s);
  return fromEngine(model, e);
}

/** Interpolate a {freq: dB} curve onto a model's EQ bands (log-frequency). */
function eqFromCurve(bands, curve) {
  const pts = Object.entries(curve).map(([f, d]) => [Math.log2(+f), d]).sort((a, b) => a[0] - b[0]);
  const out = {};
  bands.forEach(([f], i) => {
    const x = Math.log2(f);
    let d;
    if (x <= pts[0][0]) d = pts[0][1] * Math.max(0, 1 - (pts[0][0] - x) / 2);
    else if (x >= pts[pts.length - 1][0]) d = pts[pts.length - 1][1] * Math.max(0, 1 - (x - pts[pts.length - 1][0]) / 2);
    else {
      const k = pts.findIndex((p) => p[0] >= x);
      const [x0, y0] = pts[k - 1], [x1, y1] = pts[k];
      d = y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
    }
    out[`g${i}`] = Math.round(d * 2) / 2;
  });
  return out;
}

// Amp "heaviness" targets: effective gain -> preferred gain scale of the model.
function ampTarget(intent) {
  const g = intent.gain ?? 3;
  return g < 2.6 ? 0.5 : g < 3.8 ? 0.85 : g < 5 ? 1.1 : 1.35;
}

function pickFrom(list, category, intent, instrument) {
  if (!list.length) return null;
  const bass = instrument === 'bass';
  let pool = list.filter((m) => !!m.bass === bass);
  if (!pool.length) pool = list;
  if (category === 'amp') {
    const t = ampTarget(intent);
    return [...pool].sort((a, b) => Math.abs((a.voicing.gainScale ?? 1) - t) - Math.abs((b.voicing.gainScale ?? 1) - t))[0];
  }
  return pool.find((m) => m.iconic || GEAR[m.ref]?.iconic) || pool[0];
}

/** Does `m` stand for the model `id` (itself, a block modelled on it, or the same original)? */
function sameGear(m, id) {
  if (!id) return false;
  const ref = GEAR[id]?.ref ?? id;
  return m.id === id || m.id === ref || m.ref === ref;
}

/**
 * Choose a model for a suggested category. Returns {model, substituted, missing}
 * or null when strict mode excludes gear the user doesn't own.
 */
export function chooseModel(category, intent, rig, instrument, prefer) {
  const choices = choicesFor(category, rig, instrument);
  const preferred = prefer && (choices.find((m) => m.id === prefer) || choices.find((m) => sameGear(m, prefer)));
  if (preferred) return { model: preferred };
  const direct = pickFrom(choices, category, intent, instrument);
  if (direct) return { model: direct };
  for (const alt of SUBSTITUTES[category] || []) {
    const m = pickFrom(choicesFor(alt, rig, instrument), alt, intent, instrument);
    if (m) return { model: m, substituted: alt };
  }
  if (rig.mode !== 'iconic' && rig.strict) return null;
  const fallback = pickFrom(allFor(category, instrument), category, intent, instrument);
  return fallback ? { model: fallback, missing: rig.mode !== 'iconic' } : null;
}

/** Turn analyzer suggestions into a concrete board for the current rig. */
export function planBoard(suggestions, rig, instrument) {
  const board = [], skipped = [];
  for (const s of suggestions) {
    if (!s.selected) continue;
    const pick = chooseModel(s.type, s.values, rig, instrument, s.pick);
    if (!pick) { skipped.push(CATEGORY_LABEL[s.type]); continue; }
    board.push({ model: pick.model.id, enabled: true, values: valuesFor(pick.model, s.values), missing: pick.missing, substituted: pick.substituted });
  }
  return { board, skipped };
}
