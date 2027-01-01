// Gear catalog: real pedals, amps and multi-effects blocks, each with its real
// control layout, mapped onto the shared DSP engines in pedals.js.
//
// A control maps linearly (or logarithmically) onto one engine parameter, so any
// model's settings can be translated into another model's knobs ("intent").
// Voicings are approximations by ear of each circuit's character, not circuit models.

export const ENGINE_PARAMS = {
  drive: [0, 10], tone: [0, 10], level: [0, 10], blend: [0, 10], bass: [0, 10], mid: [0, 10], treble: [0, 10],
  presence: [0, 10], gain: [0, 10], master: [0, 10],
  threshold: [-60, 0], ratio: [1, 20], attack: [1, 100], release: [30, 1000], makeup: [-12, 24],
  rate: [0.05, 15], depth: [0, 10], mix: [0, 10], feedback: [0, 10], manual: [0.5, 10],
  time: [20, 2000], mod: [0, 10], decay: [0.2, 10], predelay: [0, 200],
  sens: [0, 10], freq: [100, 2000], q: [0.5, 15], sub: [0, 10], sub2: [0, 10], dry: [0, 10],
};
for (let i = 0; i < 10; i++) ENGINE_PARAMS[`g${i}`] = [-15, 15];

// Engine parameters the auto-refiner may adjust.
export const TUNABLE = new Set(['drive', 'tone', 'bass', 'mid', 'treble', 'presence', 'gain', 'threshold', 'ratio',
  'g0', 'g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7', 'g8', 'g9']);

const LOG_PARAMS = new Set(['rate', 'time', 'decay', 'freq', 'q', 'ratio', 'attack', 'release', 'manual']);

/** Knob: maps control range [min,max] onto engine param `to` over `range`. */
function K(key, label, to, o = {}) {
  const min = o.min ?? 0, max = o.max ?? 10;
  const range = o.range ?? ENGINE_PARAMS[to];
  const isLog = o.curve ? o.curve === 'log' : LOG_PARAMS.has(to) && !o.unit;
  return {
    type: 'knob', key, label, to, min, max, range, curve: isLog ? 'log' : 'lin',
    def: o.def ?? (min + max) / 2, step: o.step ?? ((max - min) >= 50 ? 1 : 0.1), unit: o.unit,
    log: o.log ?? (!!o.unit && LOG_PARAMS.has(to)), compact: o.compact,
  };
}
/** Selector: each option sets one or more engine params. */
function S(key, label, options, def) {
  return { type: 'select', key, label, options: Object.keys(options), set: options, def: def ?? Object.keys(options)[0] };
}

// Shorthands for common real-world control conventions.
const L = (key = 'level', label = 'Level') => K(key, label, 'level');
const TONE = (label = 'Tone') => K('tone', label, 'tone');

// ---------------------------------------------------------------------------
// Voicings (engine constants that give each model its character)

const V = {
  ts808: { clip: 'overdrive', preHp: 720, midHz: 720, midDb: 6, toneLo: 700, toneOct: 3.6, out: 0.55, driveScale: 0.9 },
  ts9: { clip: 'overdrive', preHp: 680, midHz: 750, midDb: 5, toneLo: 800, toneOct: 3.8, out: 0.6, driveScale: 0.95 },
  sd1: { clip: 'overdrive', preHp: 400, midHz: 900, midDb: 4, toneLo: 900, toneOct: 3.8, out: 0.55, asym: 0.7 },
  bd2: { clip: 'overdrive', preHp: 120, midHz: 1200, midDb: 1, toneLo: 1200, toneOct: 3.5, out: 0.55, driveScale: 1.1 },
  klon: { clip: 'overdrive', preHp: 200, midHz: 1000, midDb: 2, toneLo: 1500, toneOct: 3.2, out: 0.6, driveScale: 0.75, dryBlend: 0.45 },
  ocd: { clip: 'distortion', preHp: 150, midHz: 800, midDb: 2, toneLo: 1000, toneOct: 3.5, out: 0.45, driveScale: 0.8 },
  timmy: { clip: 'overdrive', preHp: 100, midHz: 900, midDb: 0, toneLo: 2500, toneOct: 2.5, out: 0.6, driveScale: 0.8 },
  od2: { clip: 'overdrive', preHp: 250, midHz: 800, midDb: 3, toneLo: 900, toneOct: 3.8, out: 0.5, driveScale: 1.25 },
  natural: { clip: 'overdrive', preHp: 100, midHz: 900, midDb: 0, toneLo: 1500, toneOct: 3.3, out: 0.6, driveScale: 0.9 },
  boost: { clip: 'boost', preHp: 60, midHz: 1500, midDb: 1, toneLo: 6000, toneOct: 1.7, out: 0.9 },
  ds1: { clip: 'distortion', preHp: 300, midHz: 900, midDb: -2, toneLo: 700, toneOct: 4.2, out: 0.35, driveScale: 1 },
  rat: { clip: 'distortion', preHp: 200, midHz: 1000, midDb: 1, toneLo: 600, toneOct: 4.6, out: 0.35, driveScale: 1.05 },
  mt2: { clip: 'distortion', preHp: 150, midHz: 1000, midDb: 0, toneLo: 5000, toneOct: 1.5, out: 0.3, driveScale: 1.2 },
  hm2: { clip: 'distortion', preHp: 100, midHz: 1000, midDb: -6, toneLo: 4000, toneOct: 1.8, out: 0.3, driveScale: 1.15 },
  distPlus: { clip: 'distortion', preHp: 250, midHz: 1200, midDb: 2, toneLo: 4000, toneOct: 1.5, out: 0.35, driveScale: 0.9 },
  sd9: { clip: 'distortion', preHp: 300, midHz: 900, midDb: 3, toneLo: 800, toneOct: 3.8, out: 0.35, driveScale: 0.95 },
  fatDs: { clip: 'distortion', preHp: 90, midHz: 700, midDb: 2, toneLo: 800, toneOct: 3.8, out: 0.35, driveScale: 1.05 },
  muff: { clip: 'fuzz', preHp: 80, midHz: 1000, midDb: -7, toneLo: 600, toneOct: 4.2, out: 0.32, driveScale: 1 },
  fuzzFace: { clip: 'fuzz', preHp: 60, midHz: 1200, midDb: 1, toneLo: 3500, toneOct: 1.6, out: 0.32, driveScale: 0.85 },
  octFuzz: { clip: 'fuzz', preHp: 200, midHz: 1500, midDb: 3, toneLo: 3000, toneOct: 2, out: 0.3, driveScale: 1.05, octUp: true },
  bassMuff: { clip: 'fuzz', preHp: 40, midHz: 800, midDb: -6, toneLo: 500, toneOct: 4.2, out: 0.32, hasBlend: true },
  sansamp: { clip: 'bassdrive', preHp: 40, midHz: 800, midDb: 2, toneLo: 3000, toneOct: 2, out: 0.5, hasBlend: true },
  b7k: { clip: 'bassdrive', preHp: 50, midHz: 1000, midDb: 3, toneLo: 4000, toneOct: 1.8, out: 0.5, hasBlend: true, driveScale: 1.15 },
  bassDs: { clip: 'distortion', preHp: 40, midHz: 900, midDb: 2, toneLo: 2500, toneOct: 2, out: 0.4, hasBlend: true },
};

const AMP = {
  twin: { gainScale: 0.55, preHp: 70, lowHz: 120, midHz: 500, midQ: 0.7, highHz: 2800, presHz: 4500, cab: [80, 2500, 2, 6500], out: 0.75, sparkle: 3 },
  deluxe: { gainScale: 0.75, preHp: 80, lowHz: 120, midHz: 500, midQ: 0.7, highHz: 2800, presHz: 4500, cab: [90, 2200, 2, 6000], out: 0.75, sparkle: 2 },
  bassman: { gainScale: 0.85, preHp: 60, lowHz: 110, midHz: 650, midQ: 0.8, highHz: 2600, presHz: 4000, cab: [70, 1800, 2, 5500], out: 0.7 },
  ac30: { gainScale: 0.85, preHp: 90, lowHz: 150, midHz: 1200, midQ: 0.8, highHz: 3000, presHz: 5000, cab: [100, 2500, 4, 7000], out: 0.7, sparkle: 3 },
  plexi: { gainScale: 0.95, preHp: 80, lowHz: 120, midHz: 650, midQ: 0.8, highHz: 3000, presHz: 4200, cab: [80, 2000, 3, 5000], out: 0.7 },
  jcm800: { gainScale: 1.1, preHp: 100, lowHz: 120, midHz: 700, midQ: 0.9, highHz: 3200, presHz: 4200, cab: [80, 2000, 3, 4800], out: 0.65 },
  recto: { gainScale: 1.35, preHp: 70, lowHz: 100, midHz: 600, midQ: 0.9, highHz: 3000, presHz: 4000, cab: [70, 2200, 3, 4800], out: 0.6, tight: 2 },
  slo: { gainScale: 1.25, preHp: 90, lowHz: 120, midHz: 750, midQ: 0.9, highHz: 3000, presHz: 4000, cab: [80, 2000, 3, 4800], out: 0.62 },
  p5150: { gainScale: 1.4, preHp: 100, lowHz: 110, midHz: 650, midQ: 0.9, highHz: 3000, presHz: 4000, cab: [80, 2200, 3, 4700], out: 0.6, tight: 3 },
  jc120: { gainScale: 0.3, preHp: 60, lowHz: 120, midHz: 800, midQ: 0.7, highHz: 3000, presHz: 5000, cab: [70, 3000, 1, 8000], out: 0.8, sparkle: 2 },
  matchless: { gainScale: 0.9, preHp: 90, lowHz: 140, midHz: 1000, midQ: 0.8, highHz: 3000, presHz: 5000, cab: [100, 2400, 3, 6500], out: 0.7, sparkle: 2 },
  svt: { gainScale: 0.6, preHp: 30, lowHz: 60, midHz: 800, midQ: 0.7, highHz: 4000, presHz: 6000, cab: [35, 800, 2, 4500], out: 0.7, bass: true },
  b15: { gainScale: 0.5, preHp: 35, lowHz: 80, midHz: 600, midQ: 0.7, highHz: 2500, presHz: 5000, cab: [45, 700, 2, 3500], out: 0.7, bass: true },
  bassmanBass: { gainScale: 0.6, preHp: 35, lowHz: 80, midHz: 600, midQ: 0.7, highHz: 2500, presHz: 4000, cab: [40, 700, 2, 4000], out: 0.7, bass: true },
  gk800: { gainScale: 0.4, preHp: 30, lowHz: 60, midHz: 500, midQ: 0.8, highHz: 3500, presHz: 7000, cab: [35, 1000, 2, 6000], out: 0.75, bass: true },
  aguilar: { gainScale: 0.6, preHp: 30, lowHz: 70, midHz: 700, midQ: 0.7, highHz: 3500, presHz: 6000, cab: [35, 900, 2, 5000], out: 0.75, bass: true },
};

// ---------------------------------------------------------------------------
// Standalone pedals and amps

const P = [];
const add = (m) => { P.push({ kind: 'pedal', ...m }); };
const amp = (m) => { P.push({ kind: 'amp', engine: 'amp', category: 'amp', ...m }); };

// Overdrive / boost
add({ id: 'ibanez-ts808', brand: 'Ibanez', model: 'TS808 Tube Screamer', category: 'overdrive', engine: 'drive', voicing: V.ts808, iconic: true,
  controls: [K('drive', 'Overdrive', 'drive'), TONE(), L()] });
add({ id: 'ibanez-ts9', brand: 'Ibanez', model: 'TS9 Tube Screamer', category: 'overdrive', engine: 'drive', voicing: V.ts9,
  controls: [K('drive', 'Drive', 'drive'), TONE(), L()] });
add({ id: 'boss-sd1', brand: 'BOSS', model: 'SD-1 Super OverDrive', category: 'overdrive', engine: 'drive', voicing: V.sd1,
  controls: [L(), TONE(), K('drive', 'Drive', 'drive')] });
add({ id: 'boss-bd2', brand: 'BOSS', model: 'BD-2 Blues Driver', category: 'overdrive', engine: 'drive', voicing: V.bd2,
  controls: [L(), TONE(), K('drive', 'Gain', 'drive')] });
add({ id: 'klon-centaur', brand: 'Klon', model: 'Centaur', category: 'overdrive', engine: 'drive', voicing: V.klon,
  controls: [K('drive', 'Gain', 'drive', { def: 4 }), K('tone', 'Treble', 'tone'), K('level', 'Output', 'level', { def: 6 })] });
add({ id: 'fulltone-ocd', brand: 'Fulltone', model: 'OCD', category: 'overdrive', engine: 'drive', voicing: V.ocd,
  controls: [K('level', 'Volume', 'level'), K('drive', 'Drive', 'drive'), TONE(), S('hp', 'HP/LP', { LP: { bass: 6 }, HP: { bass: 4.5, treble: 6 } })] });
add({ id: 'cochrane-timmy', brand: 'Paul Cochrane', model: 'Timmy', category: 'overdrive', engine: 'drive', voicing: V.timmy,
  controls: [K('level', 'Volume', 'level'), K('drive', 'Gain', 'drive', { def: 4 }), K('bass', 'Bass', 'bass', { range: [10, 0] }), K('treble', 'Treble', 'treble', { range: [10, 0] })] });
add({ id: 'xotic-ep', brand: 'Xotic', model: 'EP Booster', category: 'boost', engine: 'drive', voicing: V.boost, iconic: true,
  controls: [K('drive', 'Boost', 'drive', { def: 4 })], fixed: { level: 6 } });

// Distortion
add({ id: 'boss-ds1', brand: 'BOSS', model: 'DS-1 Distortion', category: 'distortion', engine: 'drive', voicing: V.ds1, iconic: true,
  controls: [L(), TONE(), K('drive', 'Dist', 'drive')] });
add({ id: 'proco-rat2', brand: 'Pro Co', model: 'RAT 2', category: 'distortion', engine: 'drive', voicing: V.rat,
  controls: [K('drive', 'Distortion', 'drive'), K('tone', 'Filter', 'tone', { range: [10, 0], def: 4 }), K('level', 'Volume', 'level')] });
add({ id: 'boss-mt2', brand: 'BOSS', model: 'MT-2 Metal Zone', category: 'distortion', engine: 'drive', voicing: V.mt2,
  controls: [L(), K('drive', 'Dist', 'drive', { def: 7 }), K('treble', 'High', 'treble', { min: -15, max: 15, def: 0, range: [0, 10] }),
    K('mid', 'Middle', 'mid', { min: -15, max: 15, def: 0, range: [0, 10] }), K('bass', 'Low', 'bass', { min: -15, max: 15, def: 0, range: [0, 10] })] });
add({ id: 'mxr-distplus', brand: 'MXR', model: 'Distortion+', category: 'distortion', engine: 'drive', voicing: V.distPlus,
  controls: [K('level', 'Output', 'level'), K('drive', 'Distortion', 'drive')] });
add({ id: 'boss-hm2', brand: 'BOSS', model: 'HM-2 Heavy Metal', category: 'distortion', engine: 'drive', voicing: V.hm2,
  controls: [L(), K('bass', 'Color Low', 'bass', { def: 8 }), K('treble', 'Color High', 'treble', { def: 8 }), K('drive', 'Distortion', 'drive', { def: 7 })] });
add({ id: 'maxon-sd9', brand: 'MAXON', model: 'SD9 Sonic Distortion', category: 'distortion', engine: 'drive', voicing: V.sd9,
  controls: [K('drive', 'Distortion', 'drive'), TONE(), L()] });

// Fuzz
add({ id: 'ehx-bigmuff', brand: 'Electro-Harmonix', model: 'Big Muff Pi', category: 'fuzz', engine: 'drive', voicing: V.muff, iconic: true,
  controls: [K('level', 'Volume', 'level'), TONE(), K('drive', 'Sustain', 'drive', { def: 7 })] });
add({ id: 'dunlop-fuzzface', brand: 'Dunlop', model: 'Fuzz Face', category: 'fuzz', engine: 'drive', voicing: V.fuzzFace,
  controls: [K('level', 'Volume', 'level'), K('drive', 'Fuzz', 'drive', { def: 7 })] });
add({ id: 'ehx-bassmuff', brand: 'Electro-Harmonix', model: 'Bass Big Muff Pi', category: 'fuzz', engine: 'drive', voicing: V.bassMuff, bass: true,
  controls: [K('level', 'Volume', 'level'), TONE(), K('drive', 'Sustain', 'drive', { def: 7 }), S('mode', 'Mode', { Normal: { blend: 0 }, Dry: { blend: 5 }, 'Bass Boost': { blend: 0, bass: 7 } }, 'Dry')] });

// Bass drive / preamp
add({ id: 'tech21-bddi', brand: 'Tech 21', model: 'SansAmp Bass Driver DI', category: 'bassdrive', engine: 'drive', voicing: V.sansamp, bass: true, iconic: true,
  controls: [L(), K('blend', 'Blend', 'blend', { range: [10, 0], def: 6 }), K('treble', 'Treble', 'treble', { min: -12, max: 12, def: 0, range: [0, 10] }),
    K('bass', 'Bass', 'bass', { min: -12, max: 12, def: 0, range: [0, 10] }), K('tone', 'Presence', 'tone'), K('drive', 'Drive', 'drive', { def: 4 })] });
add({ id: 'darkglass-b7k', brand: 'Darkglass', model: 'Microtubes B7K Ultra', category: 'bassdrive', engine: 'drive', voicing: V.b7k, bass: true,
  controls: [L(), K('blend', 'Blend', 'blend', { range: [10, 0], def: 6 }), K('drive', 'Drive', 'drive', { def: 5 }),
    K('bass', 'Grunt', 'bass'), K('tone', 'Attack', 'tone'), K('mid', 'Mids', 'mid', { min: -12, max: 12, def: 0, range: [0, 10] })] });

// Compressors
add({ id: 'mxr-dynacomp', brand: 'MXR', model: 'Dyna Comp', category: 'compressor', engine: 'compressor', iconic: true, voicing: { knee: 4 },
  controls: [K('makeup', 'Output', 'makeup', { range: [-6, 18] }), K('threshold', 'Sensitivity', 'threshold', { range: [-10, -50] })], fixed: { ratio: 8, attack: 5, release: 250 } });
add({ id: 'boss-cs3', brand: 'BOSS', model: 'CS-3 Compression Sustainer', category: 'compressor', engine: 'compressor', voicing: { knee: 6 },
  controls: [K('makeup', 'Level', 'makeup', { range: [-6, 18] }), TONE(), K('attack', 'Attack', 'attack', { range: [50, 2], curve: 'log' }), K('threshold', 'Sustain', 'threshold', { range: [-10, -50] })], fixed: { ratio: 6, release: 200 } });
add({ id: 'keeley-compplus', brand: 'Keeley', model: 'Compressor Plus', category: 'compressor', engine: 'compressor', voicing: { knee: 8 },
  controls: [K('makeup', 'Level', 'makeup', { range: [-6, 18] }), K('threshold', 'Sustain', 'threshold', { range: [-10, -45] }), K('blend', 'Blend', 'blend', { range: [10, 0], def: 3 }), TONE()], fixed: { ratio: 5, attack: 10, release: 220 } });
add({ id: 'mxr-m87', brand: 'MXR', model: 'M87 Bass Compressor', category: 'compressor', engine: 'compressor', bass: true, voicing: { knee: 2 },
  controls: [K('threshold', 'Input', 'threshold', { range: [-6, -50] }), K('makeup', 'Output', 'makeup', { range: [-6, 18] }), K('attack', 'Attack', 'attack', { range: [80, 1], curve: 'log' }),
    K('release', 'Release', 'release', { range: [1000, 50], curve: 'log' }), S('ratio', 'Ratio', { '4:1': { ratio: 4 }, '8:1': { ratio: 8 }, '12:1': { ratio: 12 }, '20:1': { ratio: 20 } }, '4:1')] });
add({ id: 'xotic-sp', brand: 'Xotic', model: 'SP Compressor', category: 'compressor', engine: 'compressor', voicing: { knee: 6 },
  controls: [K('makeup', 'Volume', 'makeup', { range: [-6, 18] }), K('blend', 'Blend', 'blend', { range: [10, 0], def: 6 }),
    S('mode', 'Comp', { Low: { threshold: -18 }, Mid: { threshold: -28 }, High: { threshold: -40 } }, 'Mid')], fixed: { ratio: 5, attack: 10, release: 200 } });

// Envelope filters
add({ id: 'mutron-3', brand: 'Musitronics', model: 'Mu-Tron III', category: 'envfilter', engine: 'envfilter', iconic: true,
  controls: [K('sens', 'Gain', 'sens'), K('q', 'Peak', 'q', { def: 5 }), S('mode', 'Mode', { LP: { mode: 'Lowpass' }, BP: { mode: 'Bandpass' } }), S('range', 'Range', { Lo: { freq: 180 }, Hi: { freq: 450 } })], fixed: { level: 5 } });
add({ id: 'ehx-qtron', brand: 'Electro-Harmonix', model: 'Q-Tron', category: 'envfilter', engine: 'envfilter',
  controls: [K('sens', 'Gain', 'sens'), K('q', 'Peak', 'q', { def: 5 }), S('mode', 'Mode', { LP: { mode: 'Lowpass' }, BP: { mode: 'Bandpass' } }), S('range', 'Range', { Lo: { freq: 160 }, Hi: { freq: 400 } })], fixed: { level: 5.5 } });

// Octave
add({ id: 'boss-oc2', brand: 'BOSS', model: 'OC-2 Octave', category: 'octave', engine: 'octave', iconic: true,
  controls: [K('sub', 'Oct 1', 'sub', { def: 6 }), K('sub2', 'Oct 2', 'sub2', { def: 0 }), K('dry', 'Direct Level', 'dry', { def: 7 })], fixed: { tone: 4 } });

// Modulation
add({ id: 'boss-ce2', brand: 'BOSS', model: 'CE-2 Chorus', category: 'chorus', engine: 'chorus', iconic: true,
  controls: [K('rate', 'Rate', 'rate', { range: [0.1, 7.5] }), K('depth', 'Depth', 'depth')], fixed: { mix: 5 } });
add({ id: 'ehx-smallclone', brand: 'Electro-Harmonix', model: 'Small Clone', category: 'chorus', engine: 'chorus',
  controls: [K('rate', 'Rate', 'rate', { range: [0.1, 8] }), S('depth', 'Depth', { Shallow: { depth: 4 }, Deep: { depth: 8.5 } })], fixed: { mix: 5 } });
add({ id: 'boss-ch1', brand: 'BOSS', model: 'CH-1 Super Chorus', category: 'chorus', engine: 'chorus',
  controls: [K('mix', 'E.Level', 'mix'), TONE('EQ'), K('rate', 'Rate', 'rate', { range: [0.1, 8] }), K('depth', 'Depth', 'depth')] });
add({ id: 'boss-ceb3', brand: 'BOSS', model: 'CEB-3 Bass Chorus', category: 'chorus', engine: 'chorus', bass: true,
  controls: [K('tone', 'Low Filter', 'tone'), K('mix', 'E.Level', 'mix'), K('rate', 'Rate', 'rate', { range: [0.1, 8] }), K('depth', 'Depth', 'depth')] });
add({ id: 'mxr-phase90', brand: 'MXR', model: 'Phase 90', category: 'phaser', engine: 'phaser', iconic: true, voicing: { stages: 4 },
  controls: [K('rate', 'Speed', 'rate', { range: [0.1, 8] })], fixed: { depth: 7, feedback: 3, mix: 7 } });
add({ id: 'ehx-smallstone', brand: 'Electro-Harmonix', model: 'Small Stone', category: 'phaser', engine: 'phaser', voicing: { stages: 4 },
  controls: [K('rate', 'Rate', 'rate', { range: [0.05, 8] }), S('color', 'Color', { Off: { feedback: 2 }, On: { feedback: 6.5 } })], fixed: { depth: 7, mix: 7 } });
add({ id: 'mxr-m117', brand: 'MXR', model: 'M117R Flanger', category: 'flanger', engine: 'flanger', iconic: true,
  controls: [K('manual', 'Manual', 'manual', { def: 4 }), K('depth', 'Width', 'depth'), K('rate', 'Speed', 'rate', { range: [0.05, 5] }), K('feedback', 'Regen', 'feedback', { def: 5 })], fixed: { mix: 6 } });
add({ id: 'boss-tr2', brand: 'BOSS', model: 'TR-2 Tremolo', category: 'tremolo', engine: 'tremolo', iconic: true,
  controls: [K('rate', 'Rate', 'rate', { range: [1, 12] }), S('shape', 'Wave', { Triangle: { shape: 'Triangle' }, Square: { shape: 'Square' }, Sine: { shape: 'Sine' } }, 'Triangle'), K('depth', 'Depth', 'depth')] });
add({ id: 'fulltone-supatrem', brand: 'Fulltone', model: 'Supa-Trem', category: 'tremolo', engine: 'tremolo',
  controls: [K('rate', 'Rate', 'rate', { range: [1, 12] }), K('depth', 'Depth', 'depth'), S('shape', 'Mode', { Smooth: { shape: 'Sine' }, Choppy: { shape: 'Square' } })] });

// Delay
add({ id: 'boss-dd3', brand: 'BOSS', model: 'DD-3 Digital Delay', category: 'delay', engine: 'delay', voicing: {},
  controls: [K('mix', 'E.Level', 'mix', { def: 4 }), K('feedback', 'F.Back', 'feedback', { def: 3.5 }), K('time', 'D.Time', 'time', { min: 0, max: 10, def: 5, range: [40, 800] }),
    S('mode', 'Mode', { 'S (50ms)': {}, 'M (200ms)': {}, 'L (800ms)': {} }, 'L (800ms)')], fixed: { tone: 7 } });
add({ id: 'mxr-carboncopy', brand: 'MXR', model: 'Carbon Copy', category: 'delay', engine: 'delay', iconic: true, voicing: { analog: true },
  controls: [K('feedback', 'Regen', 'feedback', { def: 3.5 }), K('mix', 'Mix', 'mix', { def: 4 }), K('time', 'Delay', 'time', { range: [20, 600], def: 5 }),
    S('mod', 'Mod', { Off: { mod: 0 }, On: { mod: 5 } })], fixed: { tone: 4 } });
add({ id: 'ehx-memoryman', brand: 'Electro-Harmonix', model: 'Deluxe Memory Man', category: 'delay', engine: 'delay', voicing: { analog: true },
  controls: [K('mix', 'Blend', 'mix', { def: 4 }), K('feedback', 'Feedback', 'feedback', { def: 4 }), K('time', 'Delay', 'time', { range: [30, 550], def: 5 }),
    K('mod', 'Depth', 'mod', { def: 3 })], fixed: { tone: 4.5 } });
add({ id: 'tc-flashback', brand: 'TC Electronic', model: 'Flashback 2', category: 'delay', engine: 'delay', voicing: {},
  controls: [K('time', 'Delay', 'time', { range: [20, 2000], def: 5 }), K('feedback', 'FB', 'feedback', { def: 3.5 }), K('mix', 'Level', 'mix', { def: 4 }),
    S('type', 'Type', { '2290': { tone: 8, mod: 0 }, Analog: { tone: 4, mod: 2 }, Tape: { tone: 5, mod: 4 } }, '2290')] });

// Reverb
add({ id: 'ehx-holygrail', brand: 'Electro-Harmonix', model: 'Holy Grail', category: 'reverb', engine: 'reverb', iconic: true, voicing: { style: 'spring' },
  controls: [K('mix', 'Reverb', 'mix', { def: 4 }), S('style', 'Mode', { Spring: { decay: 1.8, tone: 6, style: 'spring' }, Hall: { decay: 3.2, tone: 5, style: 'hall' }, Flerb: { decay: 2.5, tone: 5, style: 'plate' } })], fixed: { predelay: 10 } });
add({ id: 'boss-rv6', brand: 'BOSS', model: 'RV-6 Reverb', category: 'reverb', engine: 'reverb', voicing: { style: 'hall' },
  controls: [K('mix', 'E.Level', 'mix', { def: 4 }), TONE(), K('decay', 'Time', 'decay', { range: [0.3, 10] }),
    S('style', 'Mode', { Room: { style: 'room', predelay: 5 }, Hall: { style: 'hall', predelay: 25 }, Plate: { style: 'plate', predelay: 10 }, Spring: { style: 'spring', predelay: 0 } }, 'Hall')] });
add({ id: 'tc-hof', brand: 'TC Electronic', model: "Hall of Fame 2", category: 'reverb', engine: 'reverb', voicing: { style: 'hall' },
  controls: [K('decay', 'Decay', 'decay', { range: [0.3, 10] }), TONE(), K('mix', 'Level', 'mix', { def: 4 }),
    S('style', 'Type', { Hall: { style: 'hall', predelay: 25 }, Room: { style: 'room', predelay: 5 }, Spring: { style: 'spring', predelay: 0 }, Plate: { style: 'plate', predelay: 10 } })] });

// EQ
const GE7 = [[100, 'lowshelf'], [200, 'peaking'], [400, 'peaking'], [800, 'peaking'], [1600, 'peaking'], [3200, 'peaking'], [6400, 'highshelf']];
const GEB7 = [[50, 'lowshelf'], [120, 'peaking'], [400, 'peaking'], [800, 'peaking'], [1600, 'peaking'], [4500, 'peaking'], [10000, 'highshelf']];
const TEN = [[31.25, 'lowshelf'], [62.5, 'peaking'], [125, 'peaking'], [250, 'peaking'], [500, 'peaking'], [1000, 'peaking'], [2000, 'peaking'], [4000, 'peaking'], [8000, 'peaking'], [16000, 'highshelf']];
const fmtHz = (f) => (f >= 1000 ? `${+(f / 1000).toFixed(1)}k` : `${Math.round(f)}`);
const eqControls = (bands, max = 15) => [
  ...bands.map(([f], i) => K(`g${i}`, fmtHz(f), `g${i}`, { min: -max, max, def: 0, unit: 'dB', step: 0.5, range: [-max, max], compact: true })),
  K('level', 'Level', 'level', { min: -12, max: 12, def: 0, unit: 'dB', step: 0.5, range: [-12, 12], compact: true }),
];
add({ id: 'boss-ge7', brand: 'BOSS', model: 'GE-7 Equalizer', category: 'eq', engine: 'eq', iconic: true, voicing: { bands: GE7 }, controls: eqControls(GE7) });
add({ id: 'boss-geb7', brand: 'BOSS', model: 'GEB-7 Bass Equalizer', category: 'eq', engine: 'eq', bass: true, voicing: { bands: GEB7 }, controls: eqControls(GEB7) });
add({ id: 'mxr-m108', brand: 'MXR', model: 'M108S Ten Band EQ', category: 'eq', engine: 'eq', voicing: { bands: TEN }, controls: eqControls(TEN, 12) });

// Guitar amps
const ampCtl = {
  fender: () => [K('gain', 'Volume', 'gain', { def: 4 }), K('treble', 'Treble', 'treble', { def: 6 }), K('mid', 'Middle', 'mid'), K('bass', 'Bass', 'bass', { def: 4.5 })],
  marshall: (pre = 'Volume I') => [K('presence', 'Presence', 'presence'), K('bass', 'Bass', 'bass'), K('mid', 'Middle', 'mid', { def: 6 }), K('treble', 'Treble', 'treble', { def: 6 }), K('gain', pre, 'gain', { def: 6 })],
};
amp({ id: 'fender-twin', brand: 'Fender', model: "'65 Twin Reverb", voicing: AMP.twin, iconic: true, tier: 'clean', controls: [...ampCtl.fender(), S('bright', 'Bright', { Off: {}, On: { treble: 7 } })], fixed: { master: 6, presence: 5 } });
amp({ id: 'fender-deluxe', brand: 'Fender', model: "'65 Deluxe Reverb", voicing: AMP.deluxe, controls: [K('gain', 'Volume', 'gain', { def: 4.5 }), K('treble', 'Treble', 'treble', { def: 6 }), K('bass', 'Bass', 'bass', { def: 4.5 })], fixed: { mid: 5, master: 6, presence: 5 } });
amp({ id: 'fender-bassman', brand: 'Fender', model: "'59 Bassman", voicing: AMP.bassman, controls: [K('presence', 'Presence', 'presence'), K('mid', 'Middle', 'mid'), K('bass', 'Bass', 'bass'), K('treble', 'Treble', 'treble'), K('gain', 'Volume', 'gain', { def: 5 })], fixed: { master: 6 } });
amp({ id: 'roland-jc120', brand: 'Roland', model: 'JC-120 Jazz Chorus', voicing: AMP.jc120, controls: [K('gain', 'Volume', 'gain', { def: 4 }), K('treble', 'Treble', 'treble'), K('mid', 'Middle', 'mid'), K('bass', 'Bass', 'bass'), S('bright', 'Bright', { Off: {}, On: { presence: 7 } })], fixed: { master: 6, presence: 5 } });
amp({ id: 'vox-ac30', brand: 'Vox', model: 'AC30 Top Boost', voicing: AMP.ac30, iconic: true, tier: 'crunch', controls: [K('gain', 'Volume', 'gain', { def: 6 }), K('treble', 'Treble', 'treble', { def: 6 }), K('bass', 'Bass', 'bass'), K('presence', 'Cut', 'presence', { range: [10, 0], def: 4 })], fixed: { mid: 5.5, master: 6 } });
amp({ id: 'matchless-dc30', brand: 'Matchless', model: 'DC30', voicing: AMP.matchless, controls: [K('gain', 'Volume', 'gain', { def: 6 }), K('treble', 'Treble', 'treble'), K('bass', 'Bass', 'bass'), K('presence', 'Cut', 'presence', { range: [10, 0], def: 4 })], fixed: { mid: 5.5, master: 6 } });
amp({ id: 'marshall-plexi', brand: 'Marshall', model: '1959 Super Lead (Plexi)', voicing: AMP.plexi, controls: ampCtl.marshall(), fixed: { master: 6 } });
amp({ id: 'marshall-jcm800', brand: 'Marshall', model: 'JCM800 2203', voicing: AMP.jcm800, iconic: true, tier: 'heavy', controls: [...ampCtl.marshall('Pre-amp'), K('master', 'Master', 'master', { def: 6 })] });
amp({ id: 'soldano-slo100', brand: 'Soldano', model: 'SLO-100', voicing: AMP.slo, controls: [K('gain', 'Preamp', 'gain', { def: 7 }), K('bass', 'Bass', 'bass'), K('mid', 'Middle', 'mid', { def: 6 }), K('treble', 'Treble', 'treble'), K('master', 'Master', 'master', { def: 6 }), K('presence', 'Presence', 'presence')] });
amp({ id: 'mesa-dualrec', brand: 'MESA/Boogie', model: 'Dual Rectifier', voicing: AMP.recto, iconic: true, tier: 'metal', controls: [K('gain', 'Gain', 'gain', { def: 7 }), K('treble', 'Treble', 'treble', { def: 6 }), K('mid', 'Mid', 'mid', { def: 4 }), K('bass', 'Bass', 'bass', { def: 6 }), K('presence', 'Presence', 'presence'), K('master', 'Master', 'master', { def: 6 })] });
amp({ id: 'peavey-5150', brand: 'Peavey', model: '5150', voicing: AMP.p5150, controls: [K('gain', 'Pre Gain', 'gain', { def: 7 }), K('bass', 'Low', 'bass', { def: 6 }), K('mid', 'Mid', 'mid', { def: 4.5 }), K('treble', 'High', 'treble', { def: 6 }), K('master', 'Post Gain', 'master', { def: 6 }), K('presence', 'Presence', 'presence')] });

// Bass amps
amp({ id: 'ampeg-svt', brand: 'Ampeg', model: 'SVT', voicing: AMP.svt, bass: true, iconic: true, tier: 'clean',
  controls: [K('gain', 'Gain', 'gain', { def: 4 }), K('bass', 'Bass', 'bass'), K('mid', 'Midrange', 'mid'), K('treble', 'Treble', 'treble'), S('ultra', 'Ultra Hi', { Off: {}, On: { presence: 7.5 } }), K('master', 'Master', 'master', { def: 6 })], fixed: { presence: 5 } });
amp({ id: 'ampeg-b15', brand: 'Ampeg', model: 'B-15 Portaflex', voicing: AMP.b15, bass: true, controls: [K('gain', 'Volume', 'gain', { def: 5 }), K('bass', 'Bass', 'bass'), K('treble', 'Treble', 'treble')], fixed: { mid: 5, master: 6, presence: 4 } });
amp({ id: 'fender-bassman-bass', brand: 'Fender', model: 'Bassman (bass rig)', voicing: AMP.bassmanBass, bass: true, controls: [K('gain', 'Volume', 'gain', { def: 5 }), K('treble', 'Treble', 'treble'), K('bass', 'Bass', 'bass')], fixed: { mid: 5, master: 6, presence: 5 } });
amp({ id: 'gk-800rb', brand: 'Gallien-Krueger', model: '800RB', voicing: AMP.gk800, bass: true, controls: [K('gain', 'Volume', 'gain', { def: 4 }), K('bass', 'Bass', 'bass'), K('mid', 'Mid', 'mid'), K('treble', 'Treble', 'treble'), K('presence', 'Contour', 'presence', { def: 4 })], fixed: { master: 6 } });
amp({ id: 'aguilar-tonehammer', brand: 'Aguilar', model: 'Tone Hammer 500', voicing: AMP.aguilar, bass: true, controls: [K('gain', 'Gain', 'gain', { def: 4 }), K('bass', 'Bass', 'bass'), K('mid', 'Mid', 'mid'), K('treble', 'Treble', 'treble'), K('master', 'Master', 'master', { def: 6 })], fixed: { presence: 5 } });

// ---------------------------------------------------------------------------
// Multi-effects units. Block names come from the makers' published model lists
// (Line 6 POD Go model page; BOSS GX-100 Parameter Guide). Blocks marked
// verified:false use names we could not confirm. Parameter names follow each
// maker's conventions but ranges are approximate.

const bossCtl = {
  drive: () => [K('drive', 'DRIVE', 'drive', { min: 0, max: 120, def: 50, range: [0, 10] }), K('tone', 'TONE', 'tone', { min: -50, max: 50, def: 0, range: [0, 10] }),
    K('bass', 'BOTTOM', 'bass', { min: -50, max: 50, def: 0, range: [0, 10] }), K('level', 'E.LEVEL', 'level', { min: 0, max: 100, def: 50, range: [0, 10] })],
  amp: () => [K('gain', 'GAIN', 'gain', { min: 0, max: 120, def: 50, range: [0, 10] }), K('bass', 'BASS', 'bass', { min: 0, max: 100, def: 50, range: [0, 10] }),
    K('mid', 'MIDDLE', 'mid', { min: 0, max: 100, def: 50, range: [0, 10] }), K('treble', 'TREBLE', 'treble', { min: 0, max: 100, def: 50, range: [0, 10] }),
    K('presence', 'PRESENCE', 'presence', { min: 0, max: 100, def: 50, range: [0, 10] }), K('master', 'LEVEL', 'master', { min: 0, max: 100, def: 60, range: [0, 10] })],
  compressor: () => [K('threshold', 'SUSTAIN', 'threshold', { min: 0, max: 100, def: 50, range: [-6, -50] }), K('attack', 'ATTACK', 'attack', { min: 0, max: 100, def: 50, range: [60, 1], curve: 'log' }),
    K('tone', 'TONE', 'tone', { min: -50, max: 50, def: 0, range: [0, 10] }), K('makeup', 'LEVEL', 'makeup', { min: 0, max: 100, def: 50, range: [-12, 18] })],
  chorus: () => [K('rate', 'RATE', 'rate', { min: 0, max: 100, def: 30, range: [0.1, 8] }), K('depth', 'DEPTH', 'depth', { min: 0, max: 100, def: 50, range: [0, 10] }),
    K('mix', 'E.LEVEL', 'mix', { min: 0, max: 100, def: 50, range: [0, 10] })],
  phaser: () => [K('rate', 'RATE', 'rate', { min: 0, max: 100, def: 30, range: [0.05, 8] }), K('depth', 'DEPTH', 'depth', { min: 0, max: 100, def: 60, range: [0, 10] }),
    K('feedback', 'RESONANCE', 'feedback', { min: 0, max: 100, def: 30, range: [0, 10] }), K('mix', 'E.LEVEL', 'mix', { min: 0, max: 100, def: 70, range: [0, 10] })],
  flanger: () => [K('rate', 'RATE', 'rate', { min: 0, max: 100, def: 25, range: [0.05, 5] }), K('depth', 'DEPTH', 'depth', { min: 0, max: 100, def: 50, range: [0, 10] }),
    K('manual', 'MANUAL', 'manual', { min: 0, max: 100, def: 40, range: [0.5, 10] }), K('feedback', 'RESONANCE', 'feedback', { min: 0, max: 100, def: 50, range: [0, 10] }),
    K('mix', 'E.LEVEL', 'mix', { min: 0, max: 100, def: 60, range: [0, 10] })],
  tremolo: () => [K('rate', 'RATE', 'rate', { min: 0, max: 100, def: 50, range: [0.5, 12] }), K('depth', 'DEPTH', 'depth', { min: 0, max: 100, def: 60, range: [0, 10] }),
    S('shape', 'WAVE SHAPE', { Triangle: { shape: 'Triangle' }, Sine: { shape: 'Sine' }, Square: { shape: 'Square' } })],
  delay: () => [K('time', 'TIME', 'time', { min: 1, max: 2000, def: 400, unit: 'ms', range: [1, 2000], curve: 'lin' }),
    K('feedback', 'FEEDBACK', 'feedback', { min: 0, max: 100, def: 35, range: [0, 10] }), K('tone', 'HIGH CUT', 'tone', { min: 0, max: 100, def: 70, range: [0, 10] }),
    K('mix', 'E.LEVEL', 'mix', { min: 0, max: 120, def: 40, range: [0, 12] })],
  reverb: () => [K('decay', 'TIME', 'decay', { min: 0.1, max: 10, def: 2, unit: 's', step: 0.1, range: [0.1, 10], curve: 'lin' }),
    K('predelay', 'PRE DELAY', 'predelay', { min: 0, max: 200, def: 10, unit: 'ms', range: [0, 200] }), K('tone', 'TONE', 'tone', { min: -50, max: 50, def: 0, range: [0, 10] }),
    K('mix', 'E.LEVEL', 'mix', { min: 0, max: 100, def: 30, range: [0, 10] })],
  envfilter: () => [S('mode', 'FILTER', { LPF: { mode: 'Lowpass' }, BPF: { mode: 'Bandpass' } }), K('sens', 'SENS', 'sens', { min: 0, max: 100, def: 50, range: [0, 10] }),
    K('freq', 'FREQUENCY', 'freq', { min: 0, max: 100, def: 40, range: [100, 1500], curve: 'log' }), K('q', 'PEAK', 'q', { min: 0, max: 100, def: 50, range: [0.5, 15], curve: 'log' }),
    K('level', 'LEVEL', 'level', { min: 0, max: 100, def: 50, range: [0, 10] })],
  octave: () => [K('sub', '-1 OCT', 'sub', { min: 0, max: 100, def: 60, range: [0, 10] }), K('sub2', '-2 OCT', 'sub2', { min: 0, max: 100, def: 0, range: [0, 10] }),
    K('dry', 'DIRECT LEVEL', 'dry', { min: 0, max: 100, def: 70, range: [0, 10] })],
  eq: () => eqControls(TEN, 20),
};

const l6Ctl = {
  drive: () => [K('drive', 'Drive', 'drive'), K('bass', 'Bass', 'bass'), K('treble', 'Treble', 'treble'), K('tone', 'Tone', 'tone'), K('level', 'Level', 'level')],
  amp: () => [K('gain', 'Drive', 'gain'), K('bass', 'Bass', 'bass'), K('mid', 'Mid', 'mid'), K('treble', 'Treble', 'treble'), K('presence', 'Presence', 'presence'), K('master', 'Ch Vol', 'master', { def: 6 })],
  compressor: () => [K('threshold', 'Sensitivity', 'threshold', { range: [-6, -50] }), K('makeup', 'Level', 'makeup', { range: [-12, 18] }), K('blend', 'Mix', 'blend', { min: 0, max: 100, def: 100, range: [10, 0] })],
  chorus: () => [K('rate', 'Speed', 'rate', { range: [0.1, 8] }), K('depth', 'Depth', 'depth'), K('mix', 'Mix', 'mix', { min: 0, max: 100, def: 50, range: [0, 10] })],
  phaser: () => [K('rate', 'Speed', 'rate', { range: [0.05, 8] }), K('depth', 'Depth', 'depth', { def: 7 }), K('feedback', 'Feedback', 'feedback', { def: 3 }), K('mix', 'Mix', 'mix', { min: 0, max: 100, def: 70, range: [0, 10] })],
  flanger: () => [K('rate', 'Speed', 'rate', { range: [0.05, 5] }), K('depth', 'Depth', 'depth'), K('manual', 'Manual', 'manual', { def: 4 }), K('feedback', 'Regen', 'feedback'), K('mix', 'Mix', 'mix', { min: 0, max: 100, def: 60, range: [0, 10] })],
  tremolo: () => [K('rate', 'Speed', 'rate', { range: [0.5, 12] }), K('depth', 'Intensity', 'depth', { def: 6 }), S('shape', 'Wave', { Sine: { shape: 'Sine' }, Triangle: { shape: 'Triangle' }, Square: { shape: 'Square' } })],
  delay: () => [K('time', 'Time', 'time', { min: 20, max: 2000, def: 400, unit: 'ms', range: [20, 2000], curve: 'lin' }), K('feedback', 'Feedback', 'feedback', { min: 0, max: 100, def: 35, range: [0, 10] }),
    K('mix', 'Mix', 'mix', { min: 0, max: 100, def: 35, range: [0, 10] }), K('tone', 'High Cut', 'tone', { def: 7 })],
  reverb: () => [K('decay', 'Decay', 'decay', { range: [0.3, 10] }), K('predelay', 'Predelay', 'predelay', { min: 0, max: 200, def: 15, unit: 'ms', range: [0, 200] }), K('tone', 'Tone', 'tone'), K('mix', 'Mix', 'mix', { min: 0, max: 100, def: 30, range: [0, 10] })],
  envfilter: () => [K('sens', 'Sens', 'sens'), K('q', 'Q', 'q', { def: 5 }), K('freq', 'Frequency', 'freq', { range: [100, 1500] }), S('mode', 'Mode', { LP: { mode: 'Lowpass' }, BP: { mode: 'Bandpass' } }), K('level', 'Level', 'level')],
  octave: () => [K('sub', 'Octave 1', 'sub', { def: 6 }), K('sub2', 'Octave 2', 'sub2', { def: 0 }), K('dry', 'Dry', 'dry', { def: 7 })],
  eq: () => eqControls(TEN, 12),
};

// [name, category, based on, catalog model to borrow the voicing from, verified?, extra]
const GX_BLOCKS = [
  ['NATURAL', 'amp', 'BOSS original (clean)', 'fender-twin', false],
  ['BOUTIQUE', 'amp', 'BOSS original (crunch)', 'matchless-dc30', false],
  ['SUPREME', 'amp', 'BOSS original (lead)', 'marshall-jcm800', false],
  ['MAXIMUM', 'amp', 'BOSS original (high gain)', 'peavey-5150', false],
  ['JC-120', 'amp', 'Roland JC-120', 'roland-jc120', false],
  ['TWIN COMBO', 'amp', 'Fender Twin Reverb', 'fender-twin', false],
  ['DELUXE COMBO', 'amp', 'Fender Deluxe Reverb', 'fender-deluxe', false],
  ['TWEED COMBO', 'amp', 'Fender Bassman', 'fender-bassman', false],
  ['BRIT STACK', 'amp', 'Marshall stack', 'marshall-plexi', false],
  ['RECTI STACK', 'amp', 'MESA/Boogie Dual Rectifier', 'mesa-dualrec', false],
  ['NATURAL BASS', 'amp', 'BOSS original clean bass preamp', 'ampeg-svt', true, { bass: true }],
  ['X-DRIVE BASS', 'amp', 'BOSS original high-gain bass preamp', 'aguilar-tonehammer', true, { bass: true, fixed: { gain: 7 } }],
  ['NATURAL OD', 'overdrive', 'BOSS original', 'natural', true],
  ['WARM OD', 'overdrive', 'BOSS original', 'bd2', true],
  ['BLUES OD', 'overdrive', 'BOSS BD-2 Blues Driver', 'boss-bd2', true],
  ['OD-1', 'overdrive', 'BOSS OD-1', 'boss-sd1', true],
  ['SD-1', 'overdrive', 'BOSS SD-1', 'boss-sd1', true],
  ['T-SCREAM', 'overdrive', 'Ibanez TS-808', 'ibanez-ts808', true],
  ['TURBO OD', 'overdrive', 'BOSS OD-2', 'od2', true],
  ['CENTA OD', 'overdrive', 'Klon Centaur', 'klon-centaur', true],
  ['CRUNCH', 'overdrive', 'BOSS original (amp-like crunch)', 'ocd', true],
  ['DIST', 'distortion', 'BOSS original (basic distortion)', 'boss-ds1', true],
  ['FAT DS', 'distortion', 'BOSS original (thick distortion)', 'fatDs', true],
  ['METAL ZONE', 'distortion', 'BOSS MT-2', 'boss-mt2', false],
  ["'60S FUZZ", 'fuzz', 'Fuzz Face', 'dunlop-fuzzface', true],
  ['MUFF FUZZ', 'fuzz', 'Electro-Harmonix Big Muff Pi', 'ehx-bigmuff', true],
  ['OCT FUZZ', 'fuzz', 'BOSS original octave fuzz', 'octFuzz', true],
  ['BASS DS', 'bassdrive', 'BOSS original bass distortion', 'bassDs', true, { bass: true }],
  ['BASS DI', 'bassdrive', 'MXR Bass D.I.+', 'tech21-bddi', true, { bass: true }],
  ['BOSS (COMP)', 'compressor', 'BOSS CS-3', 'boss-cs3', true],
  ['D-COMP', 'compressor', 'MXR Dyna Comp', 'mxr-dynacomp', true],
  ['ORANGE', 'compressor', 'Dan Armstrong Orange Squeezer', 'mxr-dynacomp', true],
  ['TOUCH WAH', 'envfilter', 'BOSS touch wah', 'mutron-3', true],
  ['OCTAVE', 'octave', 'BOSS octave', 'boss-oc2', true],
  ['CHORUS', 'chorus', 'BOSS chorus', 'boss-ce2', true],
  ['PHASER', 'phaser', 'BOSS phaser', 'mxr-phase90', true],
  ['SCRIPT PHASER', 'phaser', 'MXR Phase 90', 'mxr-phase90', true],
  ['FLANGER', 'flanger', 'BOSS flanger', 'mxr-m117', true],
  ['TREMOLO', 'tremolo', 'BOSS tremolo', 'boss-tr2', true],
  ['DELAY', 'delay', 'BOSS digital delay', 'boss-dd3', true],
  ['ANALOG DELAY', 'delay', 'BOSS analog delay', 'mxr-carboncopy', true],
  ['SPACE ECHO', 'delay', 'Roland RE-201 Space Echo', 'ehx-memoryman', true],
  ['REVERB', 'reverb', 'BOSS reverb (HALL S / HALL M / PLATE)', 'boss-rv6', true],
  ['GRAPHIC EQ', 'eq', '10-band graphic EQ', 'mxr-m108', true],
];

const L6_BLOCKS = [
  ['US Double Nrm', 'amp', 'Fender Twin Reverb', 'fender-twin'],
  ['US Deluxe Vib', 'amp', 'Fender Deluxe Reverb', 'fender-deluxe'],
  ['Tweed Blues Nrm', 'amp', 'Fender Bassman', 'fender-bassman'],
  ['Essex A30', 'amp', 'Vox AC-30 with top boost', 'vox-ac30'],
  ['Matchstick Ch1', 'amp', 'Matchless DC30', 'matchless-dc30'],
  ['Brit Plexi Brt', 'amp', 'Marshall Super Lead 100', 'marshall-plexi'],
  ['Brit 2204', 'amp', 'Marshall JCM-800', 'marshall-jcm800'],
  ['Solo Lead OD', 'amp', 'Soldano SLO-100', 'soldano-slo100'],
  ['Cali Rectifire', 'amp', 'MESA/Boogie Dual Rectifier', 'mesa-dualrec'],
  ['PV Panama', 'amp', 'Peavey 5150', 'peavey-5150'],
  ['Ampeg SVT Nrm', 'amp', 'Ampeg SVT', 'ampeg-svt', { bass: true }],
  ['Ampeg B-15NF', 'amp', 'Ampeg B-15NF Portaflex', 'ampeg-b15', { bass: true }],
  ['US Dripman Nrm', 'amp', 'Fender Bassman (Silver Panel)', 'fender-bassman-bass', { bass: true }],
  ['G Cougar 800', 'amp', 'Gallien-Krueger GK 800RB', 'gk-800rb', { bass: true }],
  ['Agua Sledge', 'amp', 'Aguilar Tone Hammer', 'aguilar-tonehammer', { bass: true }],
  ['Kinky Boost', 'boost', 'Xotic EP Booster', 'xotic-ep'],
  ['Minotaur', 'overdrive', 'Klon Centaur', 'klon-centaur'],
  ['Teemah!', 'overdrive', 'Paul Cochrane Timmy', 'cochrane-timmy'],
  ['Compulsive Drive', 'overdrive', 'Fulltone OCD', 'fulltone-ocd'],
  ['Scream 808', 'overdrive', 'Ibanez TS808 Tube Screamer', 'ibanez-ts808'],
  ['Stupor OD', 'overdrive', 'BOSS SD-1', 'boss-sd1'],
  ['Hedgehog D9', 'distortion', 'MAXON SD9', 'maxon-sd9'],
  ['Deez One Vintage', 'distortion', 'BOSS DS-1 (Made in Japan)', 'boss-ds1'],
  ['Vermin Dist', 'distortion', 'Pro Co RAT', 'proco-rat2'],
  ['Killer Z', 'distortion', 'BOSS MT-2 Metal Zone', 'boss-mt2'],
  ['Swedish Chainsaw', 'distortion', 'BOSS HM-2 (MIJ)', 'boss-hm2'],
  ['Arbitrator Fuzz', 'fuzz', 'Arbiter Fuzz Face', 'dunlop-fuzzface'],
  ['Triangle Fuzz', 'fuzz', 'Electro-Harmonix Big Muff Pi', 'ehx-bigmuff'],
  ['ZeroAmp Bass DI', 'bassdrive', 'Tech 21 SansAmp Bass Driver DI', 'tech21-bddi', { bass: true }],
  ['Obsidian 7000', 'bassdrive', 'Darkglass Microtubes B7K Ultra', 'darkglass-b7k', { bass: true }],
  ['Red Squeeze', 'compressor', 'MXR Dyna Comp', 'mxr-dynacomp'],
  ['Kinky Comp', 'compressor', 'Xotic SP Compressor', 'xotic-sp'],
  ['Blue Comp', 'compressor', 'BOSS CS-1', 'boss-cs3'],
  ['Mutant Filter', 'envfilter', 'Musitronics Mu-Tron III', 'mutron-3'],
  ['Boctaver', 'octave', 'BOSS OC-2 Octaver', 'boss-oc2'],
  ['70s Chorus', 'chorus', 'BOSS CE-1', 'boss-ce2'],
  ['PlastiChorus', 'chorus', 'Modded Arion SCH-Z', 'ehx-smallclone'],
  ['Script Mod Phase', 'phaser', 'MXR Phase 90', 'mxr-phase90'],
  ['Pebble Phaser', 'phaser', 'Electro-Harmonix Small Stone', 'ehx-smallstone'],
  ['Gray Flanger', 'flanger', 'MXR 117 Flanger', 'mxr-m117'],
  ['Optical Trem', 'tremolo', 'Fender optical tremolo', 'boss-tr2', { fixed: { shape: 'Sine' } }],
  ['60s Bias Trem', 'tremolo', 'Vox AC-15 tremolo', 'fulltone-supatrem'],
  ['Simple Delay', 'delay', 'Line 6 original', 'boss-dd3'],
  ['Transistor Tape', 'delay', 'Maestro Echoplex EP-3', 'ehx-memoryman', { voicing: { analog: true, tape: true } }],
  ['Adriatic Delay', 'delay', 'BOSS DM-2 w/ Adrian mod', 'mxr-carboncopy'],
  ['Elephant Man', 'delay', 'Electro-Harmonix Deluxe Memory Man', 'ehx-memoryman'],
  ["'63 Spring", 'reverb', 'Line 6 original', 'ehx-holygrail', { voicing: { style: 'spring' } }],
  ['Plate', 'reverb', 'Line 6 original', 'boss-rv6', { voicing: { style: 'plate' } }],
  ['Room', 'reverb', 'Line 6 original', 'boss-rv6', { voicing: { style: 'room' } }],
  ['Hall', 'reverb', 'Line 6 original', 'boss-rv6', { voicing: { style: 'hall' } }],
  ['10 Band Graphic', 'eq', 'Line 6 graphic EQ', 'mxr-m108', { verified: false }],
];

export const DEVICES = {
  'boss-gx100': { id: 'boss-gx100', brand: 'BOSS', name: 'GX-100', family: 'boss', note: 'Block names from the GX-100 Parameter Guide. Amp type names marked "unverified" could not be confirmed.' },
  'boss-gx10': { id: 'boss-gx10', brand: 'BOSS', name: 'GX-10', family: 'boss', note: 'Assumes the GX-100 block library (not verified against the GX-10 manual).' },
  'line6-podgo': { id: 'line6-podgo', brand: 'Line 6', name: 'POD Go', family: 'line6', note: 'Model names and "based on" devices from Line 6\'s POD Go model list.' },
  'line6-hxstomp': { id: 'line6-hxstomp', brand: 'Line 6', name: 'HX Stomp / Helix', family: 'line6', note: 'Uses the HX models shared with POD Go (Line 6\'s POD Go model list).' },
};

const byId = Object.fromEntries(P.map((m) => [m.id, m]));
const voicingOf = (ref) => byId[ref]?.voicing ?? V[ref] ?? AMP[ref];
const fixedOf = (ref) => byId[ref]?.fixed;
const engineOf = (cat) => (['overdrive', 'distortion', 'fuzz', 'bassdrive', 'boost'].includes(cat) ? 'drive' : cat);

function deviceBlocks(dev) {
  const list = dev.family === 'boss' ? GX_BLOCKS.map(([n, c, b, r, ver, x]) => [n, c, b, r, { verified: ver, ...(x || {}) }]) : L6_BLOCKS;
  const ctl = dev.family === 'boss' ? bossCtl : l6Ctl;
  return list.map(([name, category, basedOn, ref, extra = {}]) => {
    const ctlKind = category === 'boost' || category === 'overdrive' || category === 'distortion' || category === 'fuzz' || category === 'bassdrive' ? 'drive' : category;
    let controls = ctl[ctlKind]();
    let voicing = { ...(voicingOf(ref) || {}), ...(extra.voicing || {}) };
    if (category === 'eq') voicing = { bands: TEN };
    return {
      id: `${dev.id}:${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`,
      brand: `${dev.brand} ${dev.name}`, model: name, device: dev.id, basedOn, ref: byId[ref] ? ref : undefined, kind: category === 'amp' ? 'amp' : 'block',
      category, engine: engineOf(category), voicing, controls,
      fixed: { ...(fixedOf(ref) || {}), ...(extra.fixed || {}) },
      bass: !!extra.bass || !!byId[ref]?.bass, verified: extra.verified !== false,
    };
  });
}

const blocks = Object.values(DEVICES).flatMap(deviceBlocks);

export const GEAR = Object.fromEntries([...P, ...blocks].map((m) => [m.id, m]));

export const CATEGORY_LABEL = {
  boost: 'Boost', overdrive: 'Overdrive', distortion: 'Distortion', fuzz: 'Fuzz', bassdrive: 'Bass drive / preamp',
  compressor: 'Compressor', envfilter: 'Envelope filter', octave: 'Octave', chorus: 'Chorus', phaser: 'Phaser',
  flanger: 'Flanger', tremolo: 'Tremolo', delay: 'Delay', reverb: 'Reverb', eq: 'EQ', amp: 'Amp',
};

export const CATEGORY_COLOR = {
  boost: '#55c46a', overdrive: '#2ecc71', distortion: '#f39c12', fuzz: '#e17055', bassdrive: '#16a085', compressor: '#0984e3',
  envfilter: '#00b894', octave: '#7c5cff', chorus: '#74b9ff', phaser: '#a29bfe', flanger: '#c39bff', tremolo: '#fd79a8',
  delay: '#55efc4', reverb: '#81ecec', eq: '#dfe6e9', amp: '#b2884e',
};

// Canonical signal-chain order.
export const CHAIN_ORDER = ['octave', 'envfilter', 'compressor', 'boost', 'overdrive', 'bassdrive', 'distortion', 'fuzz',
  'amp', 'eq', 'chorus', 'phaser', 'flanger', 'tremolo', 'delay', 'reverb'];

/** Drive-family categories can stand in for each other when gear is limited. */
export const SUBSTITUTES = {
  overdrive: ['boost', 'distortion', 'bassdrive'], distortion: ['overdrive', 'fuzz', 'bassdrive'], fuzz: ['distortion', 'overdrive'],
  bassdrive: ['overdrive', 'distortion', 'fuzz'], boost: ['overdrive'], chorus: ['flanger', 'phaser'], phaser: ['chorus', 'flanger'],
  flanger: ['chorus', 'phaser'],
};

export function modelLabel(m) { return `${m.brand} ${m.model}`; }

export function standaloneModels() { return P; }
export function deviceModels(deviceId) { return blocks.filter((b) => b.device === deviceId); }
