// ToneTrace app: wires the analyser, pedalboard, transport and comparison UI.

import { WORKLET_URL, modelDefaults } from './pedals.js';
import { Chain, normalizeChain } from './chain.js';
import { GEAR, CHAIN_ORDER, CATEGORY_LABEL, CATEGORY_COLOR, DEVICES, standaloneModels, deviceModels, modelLabel } from './gear.js';
import { loadRig, saveRig, rigLabel, choicesFor, allFor, chooseModel, valuesFor, intentOf, planBoard } from './rig.js';
import { DEMOS, decodeFile, openLiveInput } from './sources.js';
import { filterSpec, prepare, extractFeatures, suggest } from './analyzer.js';
import { compare, measure, matchEq, refine, bandRange } from './match.js';
import { PRESETS } from './presets.js';
import { createKnob, formatValue } from './knob.js';
import { BANDS, clamp } from './dsp.js';

const $ = (sel) => document.querySelector(sel);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const state = {
  instrument: 'guitar',
  isolated: false,
  ref: null, refName: '',
  region: null,
  refFeatures: null,
  analysis: null,
  sourceKey: 'demo-rock',
  sourceBuffers: {},
  diBuffers: {},
  live: null,
  playing: false,
  ab: 'B',
  comparison: null,
  undo: [],
  busy: false,
  rig: loadRig(),
  mix: null,            // the decoded song
  stems: null,          // {guitar, bass} AudioBuffers aligned with the song
  stemView: 'mix',
  server: null,         // /api/health reply, or null when separation is unavailable
};

const DRIVE_FAMILY = ['boost', 'overdrive', 'distortion', 'fuzz', 'bassdrive'];
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------------------------------------------------------------------------
// Audio graph

const ctx = new AudioContext({ latencyHint: 'interactive' });
const workletReady = ctx.audioWorklet.addModule(WORKLET_URL).catch((e) => console.warn('Octave worklet unavailable', e));
const chain = new Chain(ctx);
const bTrim = ctx.createGain();
const bGain = ctx.createGain();
const refHp = ctx.createBiquadFilter(); refHp.type = 'highpass';
const refLp = ctx.createBiquadFilter(); refLp.type = 'lowpass';
const aGain = ctx.createGain();
const master = ctx.createGain();
const limiter = ctx.createDynamicsCompressor();
limiter.threshold.value = -2; limiter.ratio.value = 20; limiter.attack.value = 0.002; limiter.release.value = 0.1; limiter.knee.value = 0;
const analyser = ctx.createAnalyser(); analyser.fftSize = 1024;
chain.output.connect(bTrim).connect(bGain).connect(master);
refHp.connect(refLp).connect(aGain).connect(master);
master.connect(limiter).connect(analyser).connect(ctx.destination);
master.gain.value = 0.8;
aGain.gain.value = 0;

let srcNode = null, refNode = null;

function sourceIsLive() { return state.sourceKey === 'live'; }

async function getSourceBuffer() {
  const k = state.sourceKey;
  if (DEMOS[k]) {
    if (!state.sourceBuffers[k]) state.sourceBuffers[k] = DEMOS[k].make(ctx.sampleRate);
    return state.sourceBuffers[k];
  }
  return state.diBuffers[k] || null;
}

function updateRefFilter() {
  const spec = filterSpec(state.instrument, state.isolated);
  const focus = $('#focus').checked;
  refHp.frequency.value = focus && spec.hp ? spec.hp : 10;
  refLp.frequency.value = focus && spec.lp ? spec.lp : 22000;
}

function updateAB() {
  const t = ctx.currentTime;
  const a = state.ab === 'A' && state.ref ? 1 : 0;
  aGain.gain.setTargetAtTime(a, t, 0.02);
  bGain.gain.setTargetAtTime(1 - a, t, 0.02);
  document.querySelectorAll('#ab button').forEach((b) => {
    const on = b.dataset.v === state.ab;
    b.classList.toggle('on', on); b.setAttribute('aria-checked', on);
  });
}

function updateTrim() {
  const g = $('#levelmatch').checked && state.comparison ? clamp(state.comparison.gainTrim, 0.05, 8) : 1;
  bTrim.gain.setTargetAtTime(g, ctx.currentTime, 0.05);
}

async function play() {
  await ctx.resume();
  stop(false);
  if (sourceIsLive()) {
    if (!state.live) await enableLive();
  } else {
    const buf = await getSourceBuffer();
    if (buf) {
      srcNode = ctx.createBufferSource();
      srcNode.buffer = buf; srcNode.loop = true;
      srcNode.connect(chain.input);
      srcNode.start();
    }
  }
  if (state.ref) {
    const { start, end } = state.region;
    refNode = ctx.createBufferSource();
    refNode.buffer = state.ref; refNode.loop = true;
    refNode.loopStart = start; refNode.loopEnd = end;
    refNode.connect(refHp);
    refNode.start(0, start);
    refNode.startedAt = ctx.currentTime;
  }
  state.playing = true;
  $('#play').textContent = '■'; $('#play').setAttribute('aria-label', 'Stop');
  updateAB();
}

function stop(updateBtn = true) {
  for (const n of [srcNode, refNode]) { if (n) { try { n.stop(); } catch { /* not started */ } n.disconnect(); } }
  srcNode = refNode = null;
  if (updateBtn) {
    state.playing = false;
    $('#play').textContent = '▶'; $('#play').setAttribute('aria-label', 'Play');
  }
}

async function enableLive() {
  try {
    state.live = await openLiveInput(ctx);
    state.live.node.connect(chain.input);
    toast('Live input on. Use headphones to avoid feedback.');
  } catch (e) {
    toast(`Couldn't open the audio input: ${e.message}`);
    state.sourceKey = 'demo-rock'; $('#source').value = 'demo-rock';
  }
}

function disableLive() {
  if (!state.live) return;
  state.live.node.disconnect();
  state.live.stream.getTracks().forEach((t) => t.stop());
  state.live = null;
}

// ---------------------------------------------------------------------------
// Reference file + waveform

const wave = $('#wave');
let wavePeaks = null;

async function loadReference(file) {
  setStatus('#analyze-status', `Decoding ${file.name}…`);
  try {
    state.mix = await decodeFile(ctx, file);
    state.ref = state.mix;
  } catch {
    setStatus('#analyze-status', 'Could not decode that file. Try MP3, WAV, FLAC or M4A.', true);
    return;
  }
  state.refName = file.name;
  const d = state.ref.duration;
  state.region = d > 45 ? { start: d * 0.25, end: Math.min(d, d * 0.25 + 30) } : { start: 0, end: d };
  state.refFeatures = null; state.comparison = null;
  state.stems = null; state.stemView = 'mix';
  $('#stem-view').hidden = true; setStatus('#sep-status', '');
  updateSeparateButton();
  $('#ref-name').textContent = `${file.name} · ${fmtTime(d)}`;
  $('#wave-empty').hidden = true;
  $('#analyze').disabled = false;
  computePeaks();
  drawWave();
  updateRegionLabel();
  setStatus('#analyze-status', 'Pick the section with the tone you want, then press Analyse.');
  drawSpectrum(); renderScore();
}

function computePeaks() {
  const ch = state.ref.getChannelData(0);
  const cols = 1200, per = Math.floor(ch.length / cols) || 1;
  wavePeaks = new Float32Array(cols * 2);
  for (let c = 0; c < cols; c++) {
    let mn = 0, mx = 0;
    const s = c * per;
    for (let i = s; i < s + per && i < ch.length; i += 4) { const v = ch[i]; if (v < mn) mn = v; if (v > mx) mx = v; }
    wavePeaks[c * 2] = mn; wavePeaks[c * 2 + 1] = mx;
  }
}

function drawWave() {
  const dpr = devicePixelRatio || 1;
  const w = wave.clientWidth, h = wave.clientHeight;
  wave.width = w * dpr; wave.height = h * dpr;
  const g = wave.getContext('2d');
  g.scale(dpr, dpr);
  g.clearRect(0, 0, w, h);
  if (!wavePeaks || !state.ref) return;
  const d = state.ref.duration;
  const { start, end } = state.region;
  const x0 = (start / d) * w, x1 = (end / d) * w;
  g.fillStyle = 'rgba(255,179,71,0.10)'; g.fillRect(x0, 0, x1 - x0, h);
  const cols = wavePeaks.length / 2;
  for (let x = 0; x < w; x++) {
    const c = Math.floor((x / w) * cols);
    const mn = wavePeaks[c * 2], mx = wavePeaks[c * 2 + 1];
    g.fillStyle = x >= x0 && x <= x1 ? '#ffb347' : '#4a5160';
    g.fillRect(x, h / 2 - mx * h * 0.46, 1, Math.max(1, (mx - mn) * h * 0.46));
  }
  g.fillStyle = '#ffb347'; g.fillRect(x0, 0, 2, h); g.fillRect(x1 - 2, 0, 2, h);
  if (state.playing && refNode && state.ab === 'A') {
    const len = end - start;
    const pos = start + ((ctx.currentTime - refNode.startedAt) % len);
    g.fillStyle = '#fff'; g.fillRect((pos / d) * w, 0, 1.5, h);
  }
}

let waveDrag = null;
wave.addEventListener('pointerdown', (e) => {
  if (!state.ref) return;
  wave.setPointerCapture(e.pointerId);
  const t = xToTime(e);
  waveDrag = { t0: t };
});
wave.addEventListener('pointermove', (e) => {
  if (!waveDrag) return;
  const t = xToTime(e);
  const a = Math.min(waveDrag.t0, t), b = Math.max(waveDrag.t0, t);
  if (b - a > 0.3) { state.region = { start: a, end: b }; updateRegionLabel(); drawWave(); }
});
wave.addEventListener('pointerup', () => {
  if (!waveDrag) return;
  waveDrag = null;
  if (state.playing) play();
});
function xToTime(e) {
  const r = wave.getBoundingClientRect();
  return clamp((e.clientX - r.left) / r.width, 0, 1) * state.ref.duration;
}
function updateRegionLabel() {
  const { start, end } = state.region;
  const len = end - start;
  $('#region-label').textContent = `Section ${fmtTime(start)} – ${fmtTime(end)} (${len.toFixed(1)} s)${len > 45 ? ' · first 45 s will be analysed' : ''}`;
}
const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// ---------------------------------------------------------------------------
// Analysis + suggestions

async function analyze() {
  if (!state.ref || state.busy) return;
  state.busy = true;
  $('#analyze').disabled = true;
  try {
    const spec = filterSpec(state.instrument, state.isolated);
    const start = state.region.start, end = Math.min(state.region.end, start + 45);
    setStatus('#analyze-status', state.isolated ? 'Reading the stem…' : `Focusing on the ${state.instrument} band…`);
    await sleep(20);
    const x = await prepare(state.ref, { start, end, spec });
    setStatus('#analyze-status', 'Measuring saturation, dynamics, modulation, echoes and room…');
    await sleep(20);
    const f = extractFeatures(x, state.ref.sampleRate, state.instrument);
    if (f.activeRatio < 0.1) {
      setStatus('#analyze-status', 'That section is almost silent in this band. Pick a louder part.', true);
      return;
    }
    state.refFeatures = f;
    state.analysis = suggest(f);
    renderMeters(f, state.analysis.scores);
    renderSuggestions();
    setStatus('#analyze-status', `Done. Tempo ≈ ${f.tempo} BPM. Review the suggestions, then load them onto the board.`);
    scheduleCompare(0);
  } catch (e) {
    console.error(e);
    setStatus('#analyze-status', `Analysis failed: ${e.message}`, true);
  } finally {
    state.busy = false;
    $('#analyze').disabled = !state.ref;
  }
}

function renderMeters(f, s) {
  const items = [
    ['Drive', s.drive, s.drive < 0.35 ? 'Clean' : s.drive < 0.65 ? 'Crunch' : 'Heavy'],
    ['Compression', s.comp, `${f.lra.toFixed(1)} dB range`],
    ['Modulation', Math.max(s.trem, s.mod), Math.max(s.trem, s.mod) > 0.25 ? (s.trem > s.mod ? `Tremolo ${f.tremolo.rate.toFixed(1)} Hz` : 'Chorus-like') : 'None found'],
    ['Echo', s.echo, s.echo > 0.3 ? `${f.echo.ms} ms` : 'None found'],
    ['Ambience', s.verb, f.reverb.events ? `RT ≈ ${f.reverb.rt.toFixed(1)} s` : 'No gaps to measure'],
  ];
  $('#meters').innerHTML = items.map(([n, v, t]) =>
    `<div class="meter"><b>${n}</b><div class="bar"><i style="width:${Math.round(v * 100)}%"></i></div><span>${t}</span></div>`).join('');
}

function settingsSummary(model, values) {
  const knobs = model.controls.filter((c) => c.type === 'knob');
  if (model.engine === 'eq') {
    const moved = knobs.filter((c) => /^g/.test(c.to) && Math.abs(values[c.key] ?? 0) >= 1);
    return moved.length ? moved.map((c) => `${c.label} ${formatValue(c, values[c.key])}`).join(' · ') : 'Flat (use Match EQ)';
  }
  return knobs.slice(0, 6).map((c) => `${c.label} ${formatValue(c, values[c.key] ?? c.def)}`)
    .concat(model.controls.filter((c) => c.type === 'select').map((c) => `${c.label} ${values[c.key] ?? c.def}`))
    .join(' · ');
}

/** Resolve each suggestion onto a real model for the current rig. */
function resolveSuggestions() {
  for (const s of state.analysis.suggestions) {
    const pick = chooseModel(s.type, s.values, state.rig, state.instrument);
    s.pickInfo = pick;
    if (pick) s.modelValues = valuesFor(pick.model, s.values);
  }
}

function renderSuggestions() {
  resolveSuggestions();
  const list = $('#suggestions');
  list.innerHTML = '';
  for (const s of state.analysis.suggestions) {
    const pick = s.pickInfo;
    const model = pick?.model;
    const li = document.createElement('li');
    li.className = 'sugg' + (s.selected ? ' sel' : '');
    const badges = !pick ? '<span class="badge miss">not in your rig</span>'
      : (pick.missing ? '<span class="badge miss">you don\'t own one</span>' : '')
        + (pick.substituted ? `<span class="badge warn">using your ${CATEGORY_LABEL[pick.model.category].toLowerCase()}</span>` : '')
        + (model.verified === false ? '<span class="badge warn">name unverified</span>' : '');
    li.innerHTML = `
      <input type="checkbox" ${s.selected ? 'checked' : ''} ${pick ? '' : 'disabled'} aria-label="Include ${CATEGORY_LABEL[s.type]}">
      <span class="stripe" style="background:${CATEGORY_COLOR[s.type]}"></span>
      <div>
        <h3>${CATEGORY_LABEL[s.type]}${model ? ` <small><span class="model">${esc(modelLabel(model))}</span>${model.basedOn ? ` · models ${esc(model.basedOn)}` : ''}</small>` : ''}${badges}</h3>
        <p>${s.why}</p>
        ${model ? `<div class="settings">${esc(settingsSummary(model, s.modelValues))}</div>` : ''}
      </div>
      <div class="conf">${s.core ? 'core' : `${Math.round(s.conf * 100)}% sure`}<div class="bar"><i style="width:${Math.round(s.conf * 100)}%"></i></div></div>`;
    li.querySelector('input').addEventListener('change', (e) => { s.selected = e.target.checked; li.classList.toggle('sel', s.selected); });
    list.appendChild(li);
  }
  $('#apply').disabled = false;
}

async function applySuggestions() {
  const { board, skipped } = planBoard(state.analysis.suggestions, state.rig, state.instrument);
  await loadChain(board);
  const missing = board.filter((p) => p.missing).length;
  toast(`Loaded ${board.length} pedals${missing ? ` (${missing} you don't own)` : ''}${skipped.length ? `; skipped ${skipped.join(', ')}` : ''}. Press ▶ and flip between A and B.`);
}

// ---------------------------------------------------------------------------
// Pedalboard UI

const pedalsEl = $('#pedals');
let dragUid = null;

function renderBoard() {
  pedalsEl.innerHTML = '';
  chain.pedals.forEach((p) => pedalsEl.appendChild(pedalCard(p)));
  $('#match-eq').disabled = !canCompare();
  $('#refine').disabled = !canCompare();
}

/** Model options for a card: rig choices first, then every other compatible model. */
function modelOptions(p) {
  const cats = p.model.engine === 'drive' ? DRIVE_FAMILY : [p.category];
  const mine = cats.flatMap((c) => choicesFor(c, state.rig, state.instrument));
  const others = state.rig.mode === 'iconic' ? [] : cats.flatMap((c) => allFor(c, state.instrument)).filter((m) => !mine.includes(m));
  if (!mine.includes(p.model) && !others.includes(p.model)) mine.unshift(p.model);
  const opt = (m) => `<option value="${m.id}" ${m.id === p.modelId ? 'selected' : ''}>${esc(m.device ? m.model : `${m.model} · ${m.brand}`)}${cats.length > 1 && m.category !== p.category ? ` (${CATEGORY_LABEL[m.category]})` : ''}</option>`;
  const label = state.rig.mode === 'device' ? `${DEVICES[state.rig.device].brand} ${DEVICES[state.rig.device].name}` : state.rig.mode === 'pedals' ? 'My gear' : 'Models';
  return `<optgroup label="${esc(label)}">${mine.map(opt).join('')}</optgroup>${others.length ? `<optgroup label="Other gear">${others.map(opt).join('')}</optgroup>` : ''}`;
}

async function swapModel(p, modelId) {
  const next = GEAR[modelId];
  if (!next || modelId === p.modelId) return;
  if (next.engine === 'octave') await workletReady;
  pushUndo();
  const values = valuesFor(next, intentOf(p.model, p.values));
  chain.replace(p.uid, modelId, values);
  renderBoard();
  chain.emit('param');
  toast(`Switched to ${modelLabel(next)}. Settings carried over.`);
}

function pedalCard(p) {
  const model = p.model;
  const el = document.createElement('div');
  el.className = 'pedal' + (p.enabled ? '' : ' off') + (model.engine === 'eq' ? ' wide' : '');
  el.style.setProperty('--c', CATEGORY_COLOR[model.category]);
  el.dataset.uid = p.uid;
  const name = esc(modelLabel(model));
  const brand = model.device ? `${model.brand} · ${CATEGORY_LABEL[model.category]}` : `${model.brand} · ${CATEGORY_LABEL[model.category]}`;
  el.innerHTML = `
    <div class="pedal-head" draggable="true" title="Drag to reorder">
      <div>
        <div class="pedal-brand">${esc(brand)}</div>
        <select class="model-sel" aria-label="Model: ${name}" title="${name} (click to switch model)">${modelOptions(p)}</select>
        ${model.basedOn ? `<div class="pedal-based">Models ${esc(model.basedOn)}${model.verified === false ? '<span class="badge warn" title="This block name could not be verified against the unit&#39;s manual">unverified</span>' : ''}</div>` : ''}
      </div>
      <span class="spacer"></span>
      <button class="x" title="Remove ${name}" aria-label="Remove ${name}">×</button>
    </div>
    <div class="knobs"></div>
    <div class="selects"></div>
    <div class="foot"><button class="footswitch" aria-pressed="${p.enabled}" title="Bypass on/off" aria-label="${name} on/off"></button></div>`;
  const knobs = el.querySelector('.knobs'), selects = el.querySelector('.selects');
  for (const c of model.controls) {
    if (c.type === 'knob') {
      knobs.appendChild(createKnob(c, p.values[c.key], (v) => { p.set(c.key, v); chain.emit('param'); }));
    } else {
      const lab = document.createElement('label');
      lab.textContent = c.label;
      const sel = document.createElement('select');
      sel.innerHTML = c.options.map((o) => `<option ${o === p.values[c.key] ? 'selected' : ''}>${esc(o)}</option>`).join('');
      sel.addEventListener('change', () => { p.set(c.key, sel.value); chain.emit('param'); });
      lab.appendChild(sel);
      selects.appendChild(lab);
    }
  }
  const msel = el.querySelector('.model-sel');
  msel.addEventListener('change', () => swapModel(p, msel.value));
  msel.addEventListener('pointerdown', (e) => e.stopPropagation());
  el.querySelector('.x').addEventListener('click', () => { pushUndo(); chain.remove(p.uid); renderBoard(); });
  el.querySelector('.footswitch').addEventListener('click', (e) => {
    p.setEnabled(!p.enabled);
    el.classList.toggle('off', !p.enabled);
    e.currentTarget.setAttribute('aria-pressed', p.enabled);
    chain.emit('param');
  });
  const head = el.querySelector('.pedal-head');
  head.addEventListener('dragstart', (e) => { if (e.target.closest('select')) { e.preventDefault(); return; } dragUid = p.uid; el.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', p.uid); });
  head.addEventListener('dragend', () => { dragUid = null; el.classList.remove('dragging'); clearDropMarks(); });
  return el;
}

function clearDropMarks() { pedalsEl.querySelectorAll('.drop-before').forEach((n) => n.classList.remove('drop-before')); }

function dropIndex(e) {
  const cards = [...pedalsEl.querySelectorAll('.pedal')];
  for (let i = 0; i < cards.length; i++) {
    const r = cards[i].getBoundingClientRect();
    if (e.clientX < r.left + r.width / 2) return i;
  }
  return cards.length;
}
pedalsEl.addEventListener('dragover', (e) => {
  if (!dragUid) return;
  e.preventDefault();
  clearDropMarks();
  const i = dropIndex(e);
  const cards = pedalsEl.querySelectorAll('.pedal');
  if (cards[i]) cards[i].classList.add('drop-before');
});
pedalsEl.addEventListener('drop', (e) => {
  if (!dragUid) return;
  e.preventDefault();
  let i = dropIndex(e);
  const from = chain.pedals.findIndex((p) => p.uid === dragUid);
  if (from < i) i--;
  clearDropMarks();
  if (from !== i) { pushUndo(); chain.move(dragUid, i); renderBoard(); }
});

function pushUndo() {
  state.undo.push(chain.toJSON());
  if (state.undo.length > 30) state.undo.shift();
  $('#undo').disabled = false;
}

async function loadChain(json, { undo = true } = {}) {
  json = normalizeChain(json);
  if (json.some((p) => GEAR[p.model].engine === 'octave')) await workletReady;
  if (undo) pushUndo();
  chain.load(json);
  renderBoard();
}

/** Apply new knob values without rebuilding audio nodes when the structure matches. */
function applyValues(json) {
  const same = json.length === chain.pedals.length && json.every((p, i) => p.model === chain.pedals[i].modelId);
  if (!same) return loadChain(json);
  pushUndo();
  json.forEach((p, i) => chain.pedals[i].setAll(p.values));
  renderBoard();
  chain.emit('param');
}

const CATEGORY_HINT = {
  boost: 'Clean boost, push the amp', overdrive: 'Blues, crunch, classic rock', distortion: 'Rock, punk, metal', fuzz: 'Stoner, shoegaze, garage',
  bassdrive: 'Bass grit and preamp', compressor: 'Even, sustained notes', envfilter: 'Funk auto-wah', octave: 'Sub octave',
  chorus: 'Shimmer, 80s clean', phaser: 'Swirl', flanger: 'Jet sweep', tremolo: 'Surf, vintage pulse', delay: 'Echoes, slapback',
  reverb: 'Room, spring, hall', eq: 'Fine tone shaping', amp: 'Amp + cabinet',
};

function buildAddMenu() {
  const menu = $('#add-menu');
  const render = () => {
    menu.innerHTML = CHAIN_ORDER.map((cat) => {
      const pick = chooseModel(cat, {}, state.rig, state.instrument);
      if (!pick) return '';
      return `<button data-id="${cat}"><span class="dot" style="background:${CATEGORY_COLOR[cat]}"></span><span>${CATEGORY_LABEL[cat]}<small>${esc(modelLabel(pick.model))} · ${CATEGORY_HINT[cat]}</small></span></button>`;
    }).join('') || '<p class="muted small" style="padding:8px">Your rig has no gear yet. Open "My rig" to add some.</p>';
  };
  menu.render = render;
  render();
  menu.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-id]');
    if (!b) return;
    menu.hidden = true;
    const cat = b.dataset.id;
    const pick = chooseModel(cat, {}, state.rig, state.instrument);
    if (!pick) return;
    if (pick.model.engine === 'octave') await workletReady;
    pushUndo();
    // Insert at its natural position in the chain.
    const rank = CHAIN_ORDER.indexOf(cat);
    let idx = chain.pedals.findIndex((p) => CHAIN_ORDER.indexOf(p.category) > rank);
    if (idx < 0) idx = chain.pedals.length;
    chain.add(pick.model.id, modelDefaults(pick.model), idx);
    renderBoard();
  });
}

function buildPresets() {
  const sel = $('#preset');
  const groups = { guitar: 'Guitar', bass: 'Bass' };
  sel.innerHTML = '<option value="">Presets…</option>' + Object.entries(groups).map(([k, label]) =>
    `<optgroup label="${label}">${PRESETS.map((p, i) => (p.instrument === k ? `<option value="${i}">${p.name}</option>` : '')).join('')}</optgroup>`).join('');
}

/** A preset is stored as intent per category; build it from the current rig. */
function presetBoard(preset) {
  return planBoard(preset.chain.map((c) => ({ ...c, selected: true })), state.rig, preset.instrument);
}

// ---------------------------------------------------------------------------
// Comparison

function canCompare() { return !!state.refFeatures && !sourceIsLive() && chain.pedals.length > 0; }

let compareTimer = null, comparing = false, compareAgain = false;
function scheduleCompare(delay = 500) {
  clearTimeout(compareTimer);
  compareTimer = setTimeout(runCompare, delay);
}

function ctxInfo() {
  return { instrument: state.instrument, spec: filterSpec(state.instrument, state.isolated), range: bandRange(state.instrument, state.isolated), seconds: 8 };
}

async function runCompare() {
  $('#match-eq').disabled = !canCompare();
  $('#refine').disabled = !canCompare();
  if (!state.refFeatures) return;
  if (sourceIsLive()) { setStatus('#match-status', 'Comparison needs a recorded source: pick a demo riff or upload a clean DI file for B.'); return; }
  if (comparing) { compareAgain = true; return; }
  comparing = true;
  try {
    const buf = await getSourceBuffer();
    if (!buf) return;
    const info = ctxInfo();
    const { features } = await measure(chain.toJSON(), buf, info);
    if (!state.refFeatures) return; // reference changed while rendering
    state.comparison = compare(state.refFeatures, features, info.range);
    renderScore(); drawSpectrum(); updateTrim();
  } catch (e) {
    console.error(e);
    setStatus('#match-status', `Comparison failed: ${e.message}`, true);
  } finally {
    comparing = false;
    if (compareAgain) { compareAgain = false; scheduleCompare(50); }
  }
}

function renderScore() {
  const c = state.comparison;
  $('#score').textContent = c ? c.score : '–';
  $('#score-detail').innerHTML = c ? `
    <dt>Spectrum gap</dt><dd>${c.spec.toFixed(1)} dB</dd>
    <dt>Saturation gap</dt><dd>${c.dFlat.toFixed(1)} dB</dd>
    <dt>Punch (crest) gap</dt><dd>${c.dCrest.toFixed(1)} dB</dd>
    <dt>Dynamics gap</dt><dd>${c.dLra.toFixed(1)} dB</dd>` : '';
  if (c) setStatus('#match-status', c.score >= 80 ? 'Very close. Fine-tune by ear.' : c.score >= 60 ? 'In the ballpark. Try Match EQ, then Auto-refine.' : 'Far off. Check the drive type, or try Match EQ and Auto-refine.');
  else if (!state.refFeatures) setStatus('#match-status', 'Analyse a reference to see how close your board gets.');
}

function drawSpectrum() {
  const cv = $('#spectrum');
  const dpr = devicePixelRatio || 1;
  const w = cv.clientWidth, h = cv.clientHeight;
  cv.width = w * dpr; cv.height = h * dpr;
  const g = cv.getContext('2d');
  g.scale(dpr, dpr);
  g.clearRect(0, 0, w, h);
  const padL = 34, padB = 20, padT = 10;
  const fx = (f) => padL + (Math.log(f / 25) / Math.log(18000 / 25)) * (w - padL - 8);
  const dbMin = -30, dbMax = 18;
  const fy = (d) => padT + (1 - (clamp(d, dbMin, dbMax) - dbMin) / (dbMax - dbMin)) * (h - padT - padB);
  g.font = '10px system-ui'; g.fillStyle = '#6b7385'; g.strokeStyle = '#232833'; g.lineWidth = 1;
  for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) {
    const x = fx(f); g.beginPath(); g.moveTo(x, padT); g.lineTo(x, h - padB); g.stroke();
    g.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, x - 8, h - 6);
  }
  for (let d = -30; d <= 15; d += 15) {
    const y = fy(d); g.beginPath(); g.moveTo(padL, y); g.lineTo(w - 8, y); g.stroke();
    g.fillText(`${d > 0 ? '+' : ''}${d}`, 4, y + 3);
  }
  const range = bandRange(state.instrument, state.isolated);
  g.fillStyle = 'rgba(255,255,255,0.025)';
  g.fillRect(fx(range[0] / 1.12), padT, fx(range[1] * 1.12) - fx(range[0] / 1.12), h - padT - padB);
  const c = state.comparison;
  const line = (vals, color) => {
    g.strokeStyle = color; g.lineWidth = 2.2; g.beginPath();
    let started = false;
    vals.forEach((v, i) => {
      if (v === null) return;
      const x = fx(BANDS[i]), y = fy(v);
      if (!started) { g.moveTo(x, y); started = true; } else g.lineTo(x, y);
    });
    g.stroke();
  };
  if (c) { line(c.ref, '#ffb347'); line(c.mine, '#4fd1c5'); }
  else {
    g.fillStyle = '#6b7385'; g.font = '12px system-ui';
    g.fillText(state.refFeatures ? 'Load some pedals to compare.' : 'Analyse a reference to compare spectra.', w / 2 - 110, h / 2);
  }
}

async function doMatchEq() {
  if (!canCompare() || state.busy) return;
  state.busy = true; setTuningButtons(true);
  try {
    let json = chain.toJSON();
    let eqIndex = json.findIndex((p) => GEAR[p.model].engine === 'eq' && p.enabled !== false);
    if (eqIndex < 0) {
      const rank = CHAIN_ORDER.indexOf('eq');
      eqIndex = json.findIndex((p) => CHAIN_ORDER.indexOf(GEAR[p.model].category) > rank);
      if (eqIndex < 0) eqIndex = json.length;
      // Use the rig's EQ if it has one; otherwise a graphic EQ is added anyway.
      const pick = chooseModel('eq', {}, { ...state.rig, strict: false }, state.instrument);
      json.splice(eqIndex, 0, { model: pick.model.id, enabled: true, values: modelDefaults(pick.model) });
    }
    setStatus('#match-status', 'Matching EQ…');
    const buf = await getSourceBuffer();
    const { chain: out, result } = await matchEq(json, eqIndex, buf, state.refFeatures, ctxInfo(),
      (i, r) => setStatus('#match-status', `Matching EQ… pass ${i + 1}/4 (score ${r.score})`));
    await applyValues(out);
    state.comparison = result; renderScore(); drawSpectrum(); updateTrim();
    toast(`EQ matched. Score ${result.score}.`);
  } finally { state.busy = false; setTuningButtons(false); }
}

let stopRefine = false;
async function doRefine() {
  if (state.busy) { stopRefine = true; return; }
  if (!canCompare()) return;
  state.busy = true; stopRefine = false;
  setTuningButtons(true, true);
  try {
    const buf = await getSourceBuffer();
    const { chain: out, result, start } = await refine(chain.toJSON(), buf, state.refFeatures, ctxInfo(),
      (p, best) => setStatus('#match-status', `Refining knobs… ${Math.round(p * 100)}% · best score ${best.score}`), () => stopRefine);
    await applyValues(out);
    state.comparison = result; renderScore(); drawSpectrum(); updateTrim();
    toast(result.score > start ? `Refined: score ${start} → ${result.score}. Undo restores the previous knobs.` : 'No better settings found nearby.');
  } finally { state.busy = false; setTuningButtons(false); }
}

function setTuningButtons(busy, refining = false) {
  $('#match-eq').disabled = busy || !canCompare();
  $('#refine').disabled = !refining && (busy || !canCompare());
  $('#refine').textContent = refining ? 'Stop' : 'Auto-refine knobs';
}

// ---------------------------------------------------------------------------
// Sources

function buildSources() {
  const sel = $('#source');
  const demoOpts = (inst) => Object.entries(DEMOS).filter(([, d]) => d.instrument === inst).map(([k, d]) => `<option value="${k}">${d.label}</option>`).join('');
  const di = Object.keys(state.diBuffers).map((k) => `<option value="${k}">${k.slice(3)}</option>`).join('');
  sel.innerHTML = `<optgroup label="Guitar demos">${demoOpts('guitar')}</optgroup><optgroup label="Bass demos">${demoOpts('bass')}</optgroup>
    ${di ? `<optgroup label="Your recordings">${di}</optgroup>` : ''}
    <optgroup label="Other"><option value="upload">Upload a clean DI recording…</option><option value="live">Live input (audio interface)</option></optgroup>`;
  sel.value = state.sourceKey;
}

async function setSource(key) {
  if (key === 'upload') { $('#source').value = state.sourceKey; $('#di-file').click(); return; }
  if (key !== 'live') disableLive();
  state.sourceKey = key;
  if (key === 'live') { await ctx.resume(); await enableLive(); }
  if (state.playing) play();
  scheduleCompare(50);
}

// ---------------------------------------------------------------------------
// Misc UI

function setStatus(sel, text, err = false) { const el = $(sel); el.textContent = text; el.classList.toggle('err', err); }

let toastTimer = null;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 3500);
}

function setInstrument(inst) {
  state.instrument = inst;
  document.querySelectorAll('#instrument button').forEach((b) => {
    const on = b.dataset.v === inst; b.classList.toggle('on', on); b.setAttribute('aria-checked', on);
  });
  if (DEMOS[state.sourceKey]) setSource(inst === 'bass' ? 'demo-bass' : 'demo-rock').then(() => { $('#source').value = state.sourceKey; });
  updateRefFilter();
  $('#add-menu').render?.();
  if (state.refFeatures) {
    state.refFeatures = null; state.comparison = null;
    renderScore(); drawSpectrum();
    setStatus('#analyze-status', `Switched to ${inst}. Press Analyse again to re-read the reference.`);
  }
}

function encodeBoard() {
  const json = JSON.stringify({ v: 2, i: state.instrument, c: chain.toJSON().map((p) => [p.model, p.enabled ? 1 : 0, p.values]) });
  return btoa(unescape(encodeURIComponent(json)));
}
function decodeBoard(s) {
  const o = JSON.parse(decodeURIComponent(escape(atob(s))));
  // v1 links stored generic effect types; normalizeChain maps them onto classic models.
  return { instrument: o.i, chain: o.c.map(([id, en, values]) => (GEAR[id] ? { model: id, enabled: !!en, values } : { type: id, enabled: !!en, values })) };
}

function meterLoop() {
  const data = new Float32Array(analyser.fftSize);
  const cv = $('#meter'), g = cv.getContext('2d');
  const tick = () => {
    analyser.getFloatTimeDomainData(data);
    let s = 0; for (const v of data) s += v * v;
    const db = 20 * Math.log10(Math.sqrt(s / data.length) + 1e-9);
    const n = clamp((db + 50) / 50, 0, 1);
    g.clearRect(0, 0, cv.width, cv.height);
    g.fillStyle = n > 0.92 ? '#ff6b6b' : '#4fd1c5';
    g.fillRect(0, 0, cv.width * n, cv.height);
    if (state.playing && state.ref) drawWave();
    requestAnimationFrame(tick);
  };
  tick();
}

// ---------------------------------------------------------------------------
// Stem separation (Demucs via server.py)

const SEP_RATE = 44100;

async function checkServer() {
  try {
    const r = await fetch('api/health', { cache: 'no-store' });
    if (!r.ok) throw new Error(r.status);
    state.server = await r.json();
  } catch { state.server = null; }
  updateSeparateButton();
}

function updateSeparateButton() {
  const btn = $('#separate');
  btn.disabled = !state.server || !state.mix || state.busy;
  if (!state.server) {
    btn.title = 'Stem separation needs the local server: run start.ps1 (see README), then reload.';
    if (state.mix) setStatus('#sep-status', 'Stem separation is off: start the app with start.ps1 to enable it. Full-mix analysis still works.');
  } else {
    btn.title = `Split into guitar and bass stems with ${state.server.model} on this computer`;
  }
}

/** Resample (and keep up to 2 channels of) a slice of the song for the separator. */
async function sliceForSeparation(buf, start, end) {
  const ch = Math.min(2, buf.numberOfChannels);
  const len = Math.ceil((end - start) * SEP_RATE);
  const off = new OfflineAudioContext(ch, len, SEP_RATE);
  const src = off.createBufferSource();
  src.buffer = buf; src.connect(off.destination);
  src.start(0, start, end - start);
  const out = await off.startRendering();
  const pcm = new Float32Array(len * ch);
  for (let c = 0; c < ch; c++) {
    const d = out.getChannelData(c);
    for (let i = 0; i < len; i++) pcm[i * ch + c] = d[i];
  }
  return { pcm, ch, len };
}

async function separateStems() {
  if (!state.mix || !state.server || state.busy) return;
  const whole = $('#sep-whole').checked;
  const start = whole ? 0 : state.region.start;
  const end = whole ? state.mix.duration : state.region.end;
  state.busy = true; updateSeparateButton(); $('#analyze').disabled = true;
  const t0 = performance.now();
  const sec = end - start;
  const tick = setInterval(() => {
    const el = ((performance.now() - t0) / 1000).toFixed(0);
    $('#sep-status').innerHTML = `<span class="spinner"></span>Separating ${sec.toFixed(0)} s of audio… ${el} s (roughly ${Math.ceil(sec * 1.3)} s on a CPU)`;
  }, 500);
  try {
    const { pcm, ch } = await sliceForSeparation(state.mix, start, end);
    const r = await fetch('api/separate?stems=guitar,bass', {
      method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-Channels': String(ch) }, body: pcm.buffer,
    });
    if (!r.ok) throw new Error((await r.text()) || `HTTP ${r.status}`);
    const names = r.headers.get('X-Stems').split(',');
    const n = +r.headers.get('X-Length');
    const data = new Float32Array(await r.arrayBuffer());
    // Place each stem at its position in the song so the waveform and region still line up.
    const total = Math.ceil(state.mix.duration * SEP_RATE);
    const at = Math.round(start * SEP_RATE);
    const stems = {};
    names.forEach((name, k) => {
      const b = ctx.createBuffer(1, total, SEP_RATE);
      b.getChannelData(0).set(data.subarray(k * n, k * n + Math.min(n, total - at)), at);
      stems[name] = b;
    });
    state.stems = { ...stems, start, end };
    $('#stem-view').hidden = false;
    const rms = (b) => { const d = b.getChannelData(0).subarray(at, at + n); let e = 0; for (let i = 0; i < d.length; i += 8) e += d[i] * d[i]; return Math.sqrt(e / (d.length / 8)); };
    const quiet = names.filter((nm) => rms(stems[nm]) < 0.003);
    setStatus('#sep-status', `Separated in ${((performance.now() - t0) / 1000).toFixed(1)} s.${quiet.length ? ` The ${quiet.join(' and ')} stem is nearly silent here.` : ''} Analysing the ${state.instrument} stem.`);
    setStemView(state.instrument);
  } catch (e) {
    console.error(e);
    setStatus('#sep-status', `Separation failed: ${e.message}`, true);
  } finally {
    clearInterval(tick);
    state.busy = false; updateSeparateButton(); $('#analyze').disabled = !state.ref;
  }
  if (state.stemView !== 'mix') await analyze();
}

function setStemView(view) {
  if (view !== 'mix' && !state.stems?.[view]) return;
  state.stemView = view;
  state.ref = view === 'mix' ? state.mix : state.stems[view];
  state.isolated = view !== 'mix';
  $('#isolated').checked = state.isolated;
  document.querySelectorAll('#stem-view button').forEach((b) => {
    const on = b.dataset.v === view; b.classList.toggle('on', on); b.setAttribute('aria-checked', on);
  });
  if (view !== 'mix' && view !== state.instrument) setInstrument(view);
  if (view !== 'mix' && state.stems && !$('#sep-whole').checked) {
    // Keep the analysed section inside the part that was separated.
    const { start, end } = state.stems;
    if (state.region.start < start || state.region.end > end) { state.region = { start, end }; updateRegionLabel(); }
  }
  state.refFeatures = null; state.comparison = null;
  updateRefFilter(); computePeaks(); drawWave(); renderScore(); drawSpectrum();
  if (state.playing) play();
}

function wireStems() {
  $('#separate').addEventListener('click', separateStems);
  document.querySelectorAll('#stem-view button').forEach((b) => b.addEventListener('click', () => {
    setStemView(b.dataset.v);
    setStatus('#analyze-status', b.dataset.v === 'mix' ? 'Using the full mix. Press Analyse.' : `Using the ${b.dataset.v} stem. Press Analyse.`);
  }));
}

// ---------------------------------------------------------------------------
// My rig

let rigDraft = null;

function updateRigLabel() { $('#rig-label').textContent = rigLabel(state.rig); }

function renderRigDialog() {
  const mode = rigDraft.mode;
  document.querySelectorAll('#rig-mode button').forEach((b) => {
    const on = b.dataset.v === mode; b.classList.toggle('on', on); b.setAttribute('aria-checked', on);
  });
  $('#rig-iconic').hidden = mode !== 'iconic';
  $('#rig-pedals').hidden = mode !== 'pedals';
  $('#rig-device').hidden = mode !== 'device';
  $('#rig-strict-wrap').hidden = mode === 'iconic';
  $('#rig-strict').checked = !!rigDraft.strict;
  if (mode === 'pedals') renderRigList();
  if (mode === 'device') renderRigDevice();
}

function renderRigList() {
  const q = $('#rig-search').value.trim().toLowerCase();
  const owned = new Set(rigDraft.owned);
  const html = CHAIN_ORDER.map((cat) => {
    const models = standaloneModels().filter((m) => m.category === cat
      && (!q || `${m.brand} ${m.model} ${CATEGORY_LABEL[cat]}`.toLowerCase().includes(q)));
    if (!models.length) return '';
    return `<h4>${CATEGORY_LABEL[cat]}</h4>` + models.map((m) =>
      `<label><input type="checkbox" value="${m.id}" ${owned.has(m.id) ? 'checked' : ''}><span>${esc(m.brand)} ${esc(m.model)}${m.bass ? ' <small>bass</small>' : ''}</span></label>`).join('');
  }).join('');
  $('#rig-list').innerHTML = html || '<p class="muted small">Nothing matches.</p>';
  $('#rig-count').textContent = `${rigDraft.owned.length} selected`;
}

function renderRigDevice() {
  const sel = $('#rig-device-sel');
  if (!sel.options.length) sel.innerHTML = Object.values(DEVICES).map((d) => `<option value="${d.id}">${esc(d.brand)} ${esc(d.name)}</option>`).join('');
  sel.value = rigDraft.device;
  const dev = DEVICES[rigDraft.device];
  $('#rig-device-note').textContent = dev.note;
  const blocks = deviceModels(dev.id);
  $('#rig-device-blocks').innerHTML = CHAIN_ORDER.map((cat) => blocks.filter((b) => b.category === cat).map((b) =>
    `<div><b>${esc(b.model)}</b> <span>${CATEGORY_LABEL[cat]} · ${esc(b.basedOn)}${b.verified === false ? ' · unverified name' : ''}</span></div>`).join('')).join('');
}

function wireRig() {
  const dlg = $('#rig-dialog');
  $('#rig-btn').addEventListener('click', () => {
    rigDraft = structuredClone(state.rig);
    $('#rig-search').value = '';
    renderRigDialog();
    dlg.showModal();
  });
  document.querySelectorAll('#rig-mode button').forEach((b) => b.addEventListener('click', () => { rigDraft.mode = b.dataset.v; renderRigDialog(); }));
  $('#rig-search').addEventListener('input', renderRigList);
  $('#rig-list').addEventListener('change', (e) => {
    const id = e.target.value;
    rigDraft.owned = e.target.checked ? [...new Set([...rigDraft.owned, id])] : rigDraft.owned.filter((x) => x !== id);
    $('#rig-count').textContent = `${rigDraft.owned.length} selected`;
  });
  $('#rig-device-sel').addEventListener('change', (e) => { rigDraft.device = e.target.value; renderRigDevice(); });
  $('#rig-strict').addEventListener('change', (e) => { rigDraft.strict = e.target.checked; });
  dlg.addEventListener('close', async () => {
    if (dlg.returnValue !== 'save' || !rigDraft) return;
    state.rig = rigDraft; rigDraft = null;
    saveRig(state.rig); updateRigLabel();
    $('#add-menu').render?.();
    if (state.analysis) renderSuggestions();
    await convertBoardToRig();
  });
}

/** Move the current board onto the new rig's gear, keeping each pedal's sound. */
async function convertBoardToRig() {
  if (!chain.pedals.length) return;
  const json = [];
  let dropped = 0;
  for (const p of chain.pedals) {
    const pick = chooseModel(p.category, intentOf(p.model, p.values), state.rig, state.instrument, p.modelId);
    if (!pick) { dropped++; continue; }
    json.push({ model: pick.model.id, enabled: p.enabled, values: valuesFor(pick.model, intentOf(p.model, p.values)) });
  }
  await loadChain(json);
  toast(`Board moved to ${rigLabel(state.rig)}${dropped ? `; ${dropped} pedal(s) had no match and were removed (Undo restores them)` : ''}.`);
}

// ---------------------------------------------------------------------------
// Event wiring

function wire() {
  document.querySelectorAll('#instrument button').forEach((b) => b.addEventListener('click', () => setInstrument(b.dataset.v)));
  $('#ref-file').addEventListener('change', (e) => e.target.files[0] && loadReference(e.target.files[0]));
  const drop = $('#drop');
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) loadReference(f); });
  $('#isolated').addEventListener('change', (e) => {
    state.isolated = e.target.checked; updateRefFilter();
    if (state.refFeatures) setStatus('#analyze-status', 'Stem setting changed. Press Analyse again.');
  });
  $('#analyze').addEventListener('click', analyze);
  $('#apply').addEventListener('click', applySuggestions);
  $('#match-eq').addEventListener('click', doMatchEq);
  $('#refine').addEventListener('click', doRefine);

  $('#add-btn').addEventListener('click', (e) => { e.stopPropagation(); $('#add-menu').hidden = !$('#add-menu').hidden; });
  document.addEventListener('click', (e) => { if (!e.target.closest('.menu')) $('#add-menu').hidden = true; });
  $('#preset').addEventListener('change', async (e) => {
    const p = PRESETS[e.target.value];
    e.target.value = '';
    if (!p) return;
    if (p.instrument !== state.instrument) setInstrument(p.instrument);
    const { board, skipped } = presetBoard(p);
    await loadChain(board);
    toast(`Preset loaded: ${p.name}${skipped.length ? ` (your rig has no ${skipped.join(', ').toLowerCase()})` : ''}`);
  });
  $('#undo').addEventListener('click', async () => {
    const prev = state.undo.pop();
    if (prev) await loadChain(prev, { undo: false });
    $('#undo').disabled = !state.undo.length;
  });
  $('#clear').addEventListener('click', () => { if (chain.pedals.length) { pushUndo(); chain.load([]); renderBoard(); } });
  $('#export').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify({ app: 'ToneTrace', version: 2, instrument: state.instrument, rig: rigLabel(state.rig),
      chain: chain.toJSON().map((p) => ({ ...p, name: modelLabel(GEAR[p.model]) })) }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'tonetrace-board.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $('#import').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    try {
      const o = JSON.parse(await f.text());
      const list = normalizeChain(o.chain || o);
      if (!list.length) throw new Error('empty');
      if (o.instrument && o.instrument !== state.instrument) setInstrument(o.instrument);
      await loadChain(list);
      toast('Board imported.');
    } catch { toast('That file is not a ToneTrace board.'); }
  });
  $('#share').addEventListener('click', async () => {
    const url = `${location.href.split('#')[0]}#b=${encodeBoard()}`;
    history.replaceState(null, '', url);
    try { await navigator.clipboard.writeText(url); toast('Share link copied.'); } catch { toast('Link is in the address bar. Copy it from there.'); }
  });

  $('#play').addEventListener('click', () => (state.playing ? stop() : play()));
  document.querySelectorAll('#ab button').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.v === 'A' && !state.ref) { toast('Load a reference song first.'); return; }
    state.ab = b.dataset.v; updateAB();
  }));
  $('#source').addEventListener('change', (e) => setSource(e.target.value));
  $('#di-file').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    try {
      const buf = await decodeFile(ctx, f);
      const key = `di:${f.name}`;
      state.diBuffers[key] = buf;
      buildSources();
      $('#source').value = key;
      setSource(key);
      toast('DI loaded. Your board now processes your own playing.');
    } catch { toast('Could not decode that file.'); }
  });
  $('#levelmatch').addEventListener('change', updateTrim);
  $('#focus').addEventListener('change', updateRefFilter);
  $('#volume').addEventListener('input', (e) => master.gain.setTargetAtTime(+e.target.value, ctx.currentTime, 0.02));

  document.addEventListener('keydown', (e) => {
    if (e.target.closest('input, select, textarea, [role="slider"]')) return;
    if (e.code === 'Space') { e.preventDefault(); state.playing ? stop() : play(); }
    if (e.key === 'a' || e.key === 'A') { if (state.ref) { state.ab = 'A'; updateAB(); } }
    if (e.key === 'b' || e.key === 'B') { state.ab = 'B'; updateAB(); }
  });

  chain.addEventListener('change', () => scheduleCompare());
  window.addEventListener('resize', () => { drawWave(); drawSpectrum(); });
}

async function init() {
  buildAddMenu(); buildPresets(); buildSources(); wire(); wireRig(); wireStems(); updateRefFilter(); updateRigLabel();
  const m = location.hash.match(/#b=([^&]+)/);
  let loaded = false;
  if (m) {
    try {
      const b = decodeBoard(m[1]);
      if (b.instrument && b.instrument !== state.instrument) setInstrument(b.instrument);
      await loadChain(b.chain, { undo: false });
      loaded = true;
      toast('Board loaded from the link.');
    } catch { /* ignore a bad link */ }
  }
  if (!loaded) await loadChain(presetBoard(PRESETS[1]).board, { undo: false });
  renderScore(); drawSpectrum(); meterLoop();
  checkServer();
}

init();

// Exposed for debugging in the console.
window.toneTrace = { state, chain, ctx };
