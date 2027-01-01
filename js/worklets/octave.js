// Analog-style octave-down: track the fundamental's zero crossings and
// toggle a square wave on every upward crossing (f/2), scaled by the envelope.
// Channel 0 = one octave down, channel 1 = two octaves down.
class OctaveDown extends AudioWorkletProcessor {
  constructor() {
    super();
    this.lp1 = 0; this.lp2 = 0; this.env = 0;
    this.sign = -1; this.state = 1; this.state2 = 1; this.out = 0; this.out2 = 0;
    this.a = 1 - Math.exp((-2 * Math.PI * 180) / sampleRate);
    this.envA = 1 - Math.exp((-2 * Math.PI * 12) / sampleRate);
    this.outA = 1 - Math.exp((-2 * Math.PI * 500) / sampleRate);
  }

  process(inputs, outputs) {
    const inp = inputs[0] && inputs[0][0];
    const out = outputs[0][0];
    const out2 = outputs[0][1];
    if (!inp) { out.fill(0); if (out2) out2.fill(0); return true; }
    for (let i = 0; i < inp.length; i++) {
      const x = inp[i];
      this.lp1 += this.a * (x - this.lp1);
      this.lp2 += this.a * (this.lp1 - this.lp2);
      this.env += this.envA * (Math.abs(x) - this.env);
      const thr = this.env * 0.15 + 1e-4;
      if (this.sign < 0 && this.lp2 > thr) { this.sign = 1; this.state = -this.state; if (this.state > 0) this.state2 = -this.state2; }
      else if (this.sign > 0 && this.lp2 < -thr) { this.sign = -1; }
      const target = this.env > 0.002 ? this.state * this.env * 1.5 : 0;
      this.out += this.outA * (target - this.out);
      out[i] = this.out;
      if (out2) {
        const t2 = this.env > 0.002 ? this.state2 * this.env * 1.5 : 0;
        this.out2 += this.outA * 0.6 * (t2 - this.out2);
        out2[i] = this.out2;
      }
    }
    return true;
  }
}

registerProcessor('octave-down', OctaveDown);
