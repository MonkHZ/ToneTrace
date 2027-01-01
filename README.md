# ToneTrace

Listen to a song, split out the guitar or bass, get a suggested rig built from **real gear**
(the pedals and amps you own, or the blocks on your multi-effects unit), then tweak every
knob yourself and A/B it against the original.

Effects run in the browser (Web Audio API). Stem separation runs on a small local Python server.
Audio never leaves your computer.

## Run it

One-time setup for stem separation (about 1 GB: PyTorch CPU + Demucs; the model weights,
about 50 MB, download on first use):

```powershell
.\setup-stems.ps1
```

Then start the app and open http://127.0.0.1:5173:

```powershell
.\start.ps1
```

Without the setup step, `start.ps1` still serves the app; only the "Separate stems" button is off.
(`python -m http.server 5173` also works for everything except separation.)

## How to use

1. **Reference song**: drop an audio file and drag across the waveform to pick the section.
   Press **Separate stems (AI)** to split that section (or the whole song) into guitar and bass
   stems with Demucs `htdemucs_6s`. Then switch between **Full mix / Guitar stem / Bass stem** to
   choose what is analysed and what A plays. 30 s takes roughly 30–40 s on a CPU.
2. **Analyse tone**: meters (drive, compression, modulation, echo, ambience) and a suggested chain.
   Each slot names a concrete model from your rig, with its real knob settings, a reason and a
   confidence score.
3. **My rig** (pedalboard toolbar) decides which gear the suggestions use:
   - **Classic gear**: well-known pedals and amps.
   - **My pedals & amps**: tick what you own. Suggestions use your gear and fall back to a similar
     type (e.g. your distortion for an overdrive slot). Tick "Only use gear I own" to skip anything
     else.
   - **Multi-effects unit**: BOSS GX-100, BOSS GX-10, Line 6 POD Go, Line 6 HX Stomp / Helix.
     Blocks use the unit's own names and parameter ranges (e.g. GX-100 `T-SCREAM`, DRIVE 0–120,
     TONE −50…+50).
4. **Pedalboard**: click a pedal's name to switch to another model. The sound is carried over
   (a TS808 at Drive 4.4 becomes an SD-1 at Drive 4, a GX-100 T-SCREAM at DRIVE 53…). Changing
   your rig converts the whole board the same way. Presets are stored as sounds, not models, so
   they build on whatever gear you've chosen.
5. **Compare**: B plays a clean source (demo riffs, your DI recording, or live input) through the
   board; A plays the reference. Level-matched A/B, spectrum overlay, a 0–100 match score,
   **Match EQ** and **Auto-refine knobs**.

## Gear catalog (`js/gear.js`)

About 60 standalone models, for example:

| Type | Models |
|---|---|
| Overdrive / boost | Ibanez TS808 & TS9, Klon Centaur, BOSS SD-1 & BD-2, Fulltone OCD, Paul Cochrane Timmy, Xotic EP Booster |
| Distortion | BOSS DS-1, MT-2 & HM-2, Pro Co RAT 2, MXR Distortion+, MAXON SD9 |
| Fuzz | EHX Big Muff Pi, Dunlop Fuzz Face, EHX Bass Big Muff |
| Bass drive | Tech 21 SansAmp Bass Driver DI, Darkglass B7K Ultra |
| Compressor | MXR Dyna Comp, BOSS CS-3, Keeley Compressor Plus, Xotic SP, MXR M87 |
| Filter / octave | Mu-Tron III, EHX Q-Tron, BOSS OC-2 |
| Modulation | BOSS CE-2, CH-1, CEB-3, TR-2; EHX Small Clone & Small Stone; MXR Phase 90 & M117R; Fulltone Supa-Trem |
| Delay / reverb | BOSS DD-3, MXR Carbon Copy, EHX Deluxe Memory Man, TC Flashback 2; EHX Holy Grail, BOSS RV-6, TC Hall of Fame 2 |
| EQ | BOSS GE-7 & GEB-7, MXR M108S |
| Amps | Fender Twin, Deluxe & Bassman; Vox AC30; Marshall Plexi & JCM800; MESA Dual Rectifier; Soldano SLO-100; Peavey 5150; Roland JC-120; Matchless DC30 |
| Bass amps | Ampeg SVT & B-15, Fender Bassman, Gallien-Krueger 800RB, Aguilar Tone Hammer |

Each model keeps its real control layout, so knobs carry the real names (the RAT's Filter, the Big
Muff's Sustain, the SansAmp's Blend and Presence). It runs on one of 13 shared DSP engines with
its own voicing (clipping type, mid hump, tone range, gain). These are approximations by ear, not
circuit models.

**About the multi-effects block lists:**

- POD Go / HX names and their "based on" devices come from Line 6's published POD Go model list.
- GX-100 drive, fuzz, compressor, modulation, delay, reverb, octave, wah and bass blocks come from
  the GX-100 Parameter Guide.
- GX-100 guitar amp names (TWIN COMBO, BRIT STACK…) could not be verified. They show an
  "unverified" badge.
- The GX-10 is assumed to share the GX-100 library; this has not been checked against its manual.

Check against your unit and edit `GX_BLOCKS` / `L6_BLOCKS` in `js/gear.js` if anything differs.

## How the analysis works (`js/analyzer.js`)

Hand-tuned signal heuristics, not an ML model, each calibrated on demo riffs rendered through
known chains:

| Effect | Evidence |
|---|---|
| Drive | Waveform crest factor inside held notes, plus spectral flatness |
| Compression | Narrow loudness range without signs of clipping |
| Tremolo | Periodic volume change inside held notes only |
| Chorus | Held notes keep changing spectrally instead of decaying smoothly |
| Delay | Cepstral peak of the average log spectrum (exact delay time, mapped to a note value) |
| Reverb | Steepest fall in free-decaying note tails → RT60 estimate |
| Auto-wah | Brightness tracking loudness, discounted when drive explains it |

Analysing a separated stem gives much cleaner readings than the band-filtered full mix. In a
test the drive reading went from 0.31 on the mix to 0.64 on the stem.

## Known limits / next steps

- Reverb needs gaps between notes; phaser vs chorus and fuzz vs overdrive are hard to tell apart.
- Short clips without echo tails can hide delays.
- The match score compares spectra and dynamics. It's a guide, not a perceptual metric.
- Model voicings are approximations. A learned model trained on rendered chains could classify
  the drive type better (this app can already generate labelled training data).
- Ideas: per-section chains (verse/chorus/solo), export a patch file for the chosen unit, Zoom and
  Fractal block lists.

## Files

- `index.html`, `css/style.css`: UI
- `js/main.js`: app wiring (transport, stems, rig dialog, board UI, comparison)
- `js/gear.js`: gear catalog (models, controls, voicings, multi-effects blocks)
- `js/rig.js`: "My rig" storage, model choice per suggestion, sound carry-over between models
- `js/pedals.js`: DSP engines + `Pedal` (controls ↔ engine mapping); `js/worklets/octave.js`: octave-down
- `js/chain.js`: pedal chain + offline rendering
- `js/analyzer.js`: feature extraction + suggestions
- `js/match.js`: tone-match score, Match EQ, Auto-refine
- `js/sources.js`: Karplus-Strong demo riffs, file/live input
- `js/presets.js`, `js/knob.js`, `js/dsp.js`: presets, knob control, DSP helpers
- `server.py`: static server + `/api/separate` (Demucs); `setup-stems.ps1`, `start.ps1`
