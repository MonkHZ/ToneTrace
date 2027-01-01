// Rotary knob control: drag up/down (Shift = fine), mouse wheel, arrow keys,
// double-click to reset.

import { clamp } from './dsp.js';

const A0 = -135, A1 = 135;

function toNorm(p, v) {
  if (p.log) return Math.log(v / p.min) / Math.log(p.max / p.min);
  return (v - p.min) / (p.max - p.min);
}
function fromNorm(p, n) {
  const v = p.log ? p.min * Math.pow(p.max / p.min, n) : p.min + n * (p.max - p.min);
  const step = p.step || 0.1;
  return clamp(Math.round(v / step) * step, p.min, p.max);
}

export function formatValue(p, v) {
  const u = p.unit || '';
  if (u === 'Hz' && v >= 1000) return `${(v / 1000).toFixed(1)}k`;
  if (u === 'Hz') return v < 10 ? `${v.toFixed(2)}Hz` : `${Math.round(v)}Hz`;
  if (u === 'ms') return `${Math.round(v)}ms`;
  if (u === 's') return `${v.toFixed(1)}s`;
  if (u === 'dB') return `${v > 0 ? '+' : ''}${(Math.round(v * 10) / 10)}dB`;
  if (p.key === 'ratio') return `${(Math.round(v * 10) / 10)}:1`;
  return `${Math.round(v * 10) / 10}`;
}

function arcPath(r, a0, a1) {
  const rad = (a) => ((a - 90) * Math.PI) / 180;
  const x0 = 24 + r * Math.cos(rad(a0)), y0 = 24 + r * Math.sin(rad(a0));
  const x1 = 24 + r * Math.cos(rad(a1)), y1 = 24 + r * Math.sin(rad(a1));
  const large = a1 - a0 > 180 ? 1 : 0;
  return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

export function createKnob(param, value, onChange) {
  const el = document.createElement('div');
  el.className = 'knob' + (param.compact ? ' compact' : '');
  el.innerHTML = `
    <svg viewBox="0 0 48 48" class="knob-svg" tabindex="0" role="slider" aria-label="${param.label}"
      aria-valuemin="${param.min}" aria-valuemax="${param.max}">
      <path class="knob-track" d="${arcPath(19, A0, A1)}"/>
      <path class="knob-value" d=""/>
      <circle class="knob-cap" cx="24" cy="24" r="13"/>
      <line class="knob-pointer" x1="24" y1="24" x2="24" y2="14"/>
    </svg>
    <div class="knob-label">${param.label}</div>
    <div class="knob-readout"></div>`;
  const svg = el.querySelector('svg');
  const valuePath = el.querySelector('.knob-value');
  const pointer = el.querySelector('.knob-pointer');
  const readout = el.querySelector('.knob-readout');
  let v = value;

  const render = () => {
    const n = clamp(toNorm(param, v), 0, 1);
    const ang = A0 + n * (A1 - A0);
    // Bipolar params (EQ/dB around 0) fill from the centre.
    const zeroN = param.min < 0 && param.max > 0 ? toNorm(param, 0) : 0;
    const zeroA = A0 + zeroN * (A1 - A0);
    const [s, e] = ang >= zeroA ? [zeroA, ang] : [ang, zeroA];
    valuePath.setAttribute('d', e - s > 0.5 ? arcPath(19, s, e) : '');
    pointer.setAttribute('transform', `rotate(${ang} 24 24)`);
    readout.textContent = formatValue(param, v);
    svg.setAttribute('aria-valuenow', v);
    svg.setAttribute('aria-valuetext', formatValue(param, v));
  };
  const set = (nv, fire = true) => {
    if (nv === v) return;
    v = nv; render();
    if (fire) onChange(v);
  };

  let dragging = null;
  svg.addEventListener('pointerdown', (e) => {
    svg.setPointerCapture(e.pointerId);
    dragging = { y: e.clientY, n: toNorm(param, v) };
    el.classList.add('active');
    e.preventDefault();
  });
  svg.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const scale = e.shiftKey ? 700 : 160;
    set(fromNorm(param, clamp(dragging.n + (dragging.y - e.clientY) / scale, 0, 1)));
  });
  const end = () => { dragging = null; el.classList.remove('active'); };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);
  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    set(fromNorm(param, clamp(toNorm(param, v) - Math.sign(e.deltaY) * (e.shiftKey ? 0.005 : 0.025), 0, 1)));
  }, { passive: false });
  svg.addEventListener('dblclick', () => set(param.def));
  svg.addEventListener('keydown', (e) => {
    const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
    if (!d) return;
    e.preventDefault();
    set(fromNorm(param, clamp(toNorm(param, v) + d * (e.shiftKey ? 0.005 : 0.02), 0, 1)));
  });

  render();
  el.setValue = (nv) => set(nv, false);
  return el;
}
