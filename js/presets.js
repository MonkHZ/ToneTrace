// Starting-point boards for common styles, stored as sound intent per effect
// category so they map onto whatever gear the user has selected (classic
// pedals, their own pedals, or a multi-effects unit). `pick` names the classic
// model to prefer when the rig allows it.
export const PRESETS = [
  { name: 'Clean sparkle', instrument: 'guitar', chain: [
    { type: 'compressor', pick: 'mxr-dynacomp', values: { threshold: -26, ratio: 4, makeup: 6 } },
    { type: 'amp', pick: 'fender-twin', values: { gain: 1.8, bass: 4.5, mid: 5, treble: 6.5 } },
    { type: 'chorus', pick: 'boss-ce2', values: { rate: 0.7, depth: 4, mix: 4 } },
    { type: 'reverb', pick: 'ehx-holygrail', values: { decay: 1.8, predelay: 15, tone: 6, mix: 3 } }] },
  { name: 'Blues crunch', instrument: 'guitar', chain: [
    { type: 'overdrive', pick: 'ibanez-ts808', values: { drive: 4, tone: 5.5, level: 6 } },
    { type: 'amp', pick: 'fender-deluxe', values: { gain: 3.5, bass: 5, mid: 6, treble: 5.5 } },
    { type: 'reverb', pick: 'ehx-holygrail', values: { decay: 1.2, predelay: 5, tone: 5, mix: 2 } }] },
  { name: 'Classic rock', instrument: 'guitar', chain: [
    { type: 'distortion', pick: 'proco-rat2', values: { drive: 5, tone: 5.5, level: 5 } },
    { type: 'amp', pick: 'marshall-plexi', values: { gain: 4, bass: 5.5, mid: 6, treble: 6 } },
    { type: 'delay', pick: 'mxr-carboncopy', values: { time: 320, feedback: 2, tone: 5, mix: 2 } }] },
  { name: 'Modern metal', instrument: 'guitar', chain: [
    { type: 'overdrive', pick: 'ibanez-ts9', values: { drive: 1, tone: 6, level: 8 } },
    { type: 'amp', pick: 'mesa-dualrec', values: { gain: 8, bass: 6.5, mid: 3.5, treble: 6.5 } },
    { type: 'eq', pick: 'boss-ge7', values: { eqCurve: { 100: 2, 400: -3, 800: -2, 3200: 2, 6400: -2 } } }] },
  { name: 'Fuzz wall (shoegaze)', instrument: 'guitar', chain: [
    { type: 'fuzz', pick: 'ehx-bigmuff', values: { drive: 8, tone: 4, level: 5 } },
    { type: 'amp', pick: 'fender-bassman', values: { gain: 3, bass: 6, mid: 5, treble: 4.5 } },
    { type: 'chorus', pick: 'ehx-smallclone', values: { rate: 0.3, depth: 7, mix: 5 } },
    { type: 'reverb', pick: 'boss-rv6', values: { decay: 5, predelay: 40, tone: 4, mix: 5, style: 'hall' } }] },
  { name: 'Ambient swells', instrument: 'guitar', chain: [
    { type: 'compressor', pick: 'boss-cs3', values: { threshold: -30, ratio: 6, makeup: 8 } },
    { type: 'amp', pick: 'roland-jc120', values: { gain: 1.5, bass: 5, mid: 5, treble: 6 } },
    { type: 'delay', pick: 'ehx-memoryman', values: { time: 450, feedback: 6, tone: 4, mix: 4.5, mod: 3 } },
    { type: 'reverb', pick: 'boss-rv6', values: { decay: 6, predelay: 50, tone: 5, mix: 5.5, style: 'hall' } }] },
  { name: 'Surf tremolo', instrument: 'guitar', chain: [
    { type: 'amp', pick: 'fender-twin', values: { gain: 2, bass: 4, mid: 5, treble: 7 } },
    { type: 'tremolo', pick: 'boss-tr2', values: { rate: 6, depth: 6, shape: 'Sine' } },
    { type: 'reverb', pick: 'ehx-holygrail', values: { decay: 2.5, predelay: 0, tone: 7, mix: 4.5, style: 'spring' } }] },
  { name: 'Funk bass (auto-wah)', instrument: 'bass', chain: [
    { type: 'compressor', pick: 'mxr-m87', values: { threshold: -24, ratio: 4, attack: 12, release: 150, makeup: 7 } },
    { type: 'envfilter', pick: 'mutron-3', values: { sens: 7, freq: 180, q: 6, mode: 'Lowpass' } },
    { type: 'amp', pick: 'ampeg-svt', values: { gain: 1.5, bass: 5.5, mid: 5, treble: 5.5 } }] },
  { name: 'Rock bass grit', instrument: 'bass', chain: [
    { type: 'compressor', pick: 'mxr-m87', values: { threshold: -20, ratio: 4, attack: 15, release: 180, makeup: 5 } },
    { type: 'bassdrive', pick: 'tech21-bddi', values: { drive: 5, tone: 5, blend: 5, level: 5 } },
    { type: 'amp', pick: 'ampeg-svt', values: { gain: 2.5, bass: 6, mid: 5.5, treble: 5 } }] },
  { name: 'Modern bass (B7K)', instrument: 'bass', chain: [
    { type: 'compressor', pick: 'mxr-m87', values: { threshold: -22, ratio: 8, attack: 10, release: 150, makeup: 6 } },
    { type: 'bassdrive', pick: 'darkglass-b7k', values: { drive: 6, tone: 6, blend: 4, level: 5 } },
    { type: 'amp', pick: 'aguilar-tonehammer', values: { gain: 2, bass: 6, mid: 5, treble: 5.5 } }] },
  { name: 'Fuzz + octave bass', instrument: 'bass', chain: [
    { type: 'octave', pick: 'boss-oc2', values: { sub: 6, sub2: 2, dry: 7 } },
    { type: 'fuzz', pick: 'ehx-bassmuff', values: { drive: 6, tone: 4, level: 5, blend: 5 } },
    { type: 'amp', pick: 'ampeg-svt', values: { gain: 2, bass: 6, mid: 5, treble: 4.5 } }] },
  { name: 'Clean bass', instrument: 'bass', chain: [
    { type: 'compressor', pick: 'mxr-m87', values: { threshold: -18, ratio: 4, attack: 20, release: 200, makeup: 4 } },
    { type: 'amp', pick: 'ampeg-b15', values: { gain: 1, bass: 5.5, mid: 5, treble: 5 } },
    { type: 'eq', pick: 'boss-geb7', values: { eqCurve: { 50: 2, 400: -1.5, 4500: 1 } } }] },
];
