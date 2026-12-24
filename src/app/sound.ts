/** Every sound is made here from tones and noise, so there are no files to load. */
const KEY = "traffic.quiet";

export interface Scene {
  /** 0 to 1: how much traffic can be heard. */
  hum: number;
  siren: number;
  bell: number;
  rain: number;
  /** Speed of the car being driven, or null. */
  engine: number | null;
}

export class Sound {
  quiet: boolean;
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private noise!: AudioBuffer;
  private loops: { hum: GainNode; siren: GainNode; rain: GainNode; engine: GainNode; note: OscillatorNode; wail: OscillatorNode } | null = null;
  private nextDing = 0;

  constructor() {
    try {
      this.quiet = localStorage.getItem(KEY) === "1";
    } catch {
      this.quiet = false;
    }
  }

  /** Browsers only allow sound after a click or a key press. */
  wake(): void {
    if (this.quiet || typeof AudioContext === "undefined") return;
    if (this.ctx) return void (this.ctx.state === "suspended" && this.ctx.resume());
    const ctx = (this.ctx = new AudioContext());
    this.out = new GainNode(ctx, { gain: 0.5 });
    this.out.connect(ctx.destination);
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const hiss = (type: BiquadFilterType, frequency: number) => {
      const gain = new GainNode(ctx, { gain: 0 });
      const src = new AudioBufferSourceNode(ctx, { buffer: this.noise, loop: true });
      src.connect(new BiquadFilterNode(ctx, { type, frequency })).connect(gain).connect(this.out);
      src.start();
      return gain;
    };
    const tone = (type: OscillatorType, cut: number): [OscillatorNode, GainNode] => {
      const gain = new GainNode(ctx, { gain: 0 });
      const o = new OscillatorNode(ctx, { type, frequency: 60 });
      o.connect(new BiquadFilterNode(ctx, { type: "lowpass", frequency: cut })).connect(gain).connect(this.out);
      o.start();
      return [o, gain];
    };
    const [wail, siren] = tone("triangle", 1500);
    const [note, engine] = tone("sawtooth", 260);
    this.loops = { hum: hiss("lowpass", 170), rain: hiss("highpass", 2600), siren, engine, note, wail };
  }

  setQuiet(quiet: boolean): void {
    this.quiet = quiet;
    try {
      localStorage.setItem(KEY, quiet ? "1" : "0");
    } catch {
      // It will be back on next time.
    }
    if (quiet) void this.ctx?.suspend();
    else this.wake();
  }

  /** Called several times a second with what is going on. */
  update(s: Scene): void {
    const { ctx, loops } = this;
    if (!ctx || !loops || this.quiet) return;
    const now = ctx.currentTime;
    const ease = (p: AudioParam, v: number, over = 0.25) => p.setTargetAtTime(v, now, over);
    ease(loops.hum.gain, s.hum * 0.32);
    ease(loops.rain.gain, s.rain * 0.035);
    ease(loops.siren.gain, s.siren * 0.045);
    if (s.siren > 0) loops.wail.frequency.setTargetAtTime(Math.floor(now * 1.7) % 2 ? 660 : 880, now, 0.015);
    ease(loops.engine.gain, s.engine === null ? 0 : 0.07);
    if (s.engine !== null) ease(loops.note.frequency, 42 + ((s.engine % 11) * 5 + s.engine * 1.6), 0.08);
    if (s.bell > 0 && now > this.nextDing) {
      this.nextDing = now + 0.42;
      this.ping(1180, 0.05 * s.bell, 0.3);
    }
  }

  /** Stops everything while nobody is looking. */
  sleep(asleep: boolean): void {
    if (asleep) void this.ctx?.suspend();
    else if (!this.quiet && this.ctx) void this.ctx.resume();
  }

  hush(): void {
    this.update({ hum: 0, siren: 0, bell: 0, rain: 0, engine: null });
  }

  private ping(hz: number, loud: number, long: number, type: OscillatorType = "sine", at = 0): void {
    const ctx = this.ctx;
    if (!ctx || this.quiet) return;
    const t = ctx.currentTime + at;
    const g = new GainNode(ctx, { gain: 0 });
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(loud, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + long);
    const o = new OscillatorNode(ctx, { type, frequency: hz });
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + long);
  }

  /** A note that changes pitch. */
  private slide(from: number, to: number, loud: number, long: number, type: OscillatorType, cut: number, at = 0): void {
    const ctx = this.ctx;
    if (!ctx || this.quiet) return;
    const t = ctx.currentTime + at;
    const g = new GainNode(ctx, { gain: 0 });
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(loud, t + long * 0.15);
    g.gain.linearRampToValueAtTime(0, t + long);
    const o = new OscillatorNode(ctx, { type, frequency: from });
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + long);
    o.connect(new BiquadFilterNode(ctx, { type: "lowpass", frequency: cut })).connect(g).connect(this.out);
    o.start(t);
    o.stop(t + long);
  }

  private burst(cut: number, loud: number, long: number): void {
    const ctx = this.ctx;
    if (!ctx || this.quiet) return;
    const g = new GainNode(ctx, { gain: loud });
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + long);
    const src = new AudioBufferSourceNode(ctx, { buffer: this.noise });
    src.connect(new BiquadFilterNode(ctx, { type: "lowpass", frequency: cut })).connect(g).connect(this.out);
    src.start();
    src.stop(ctx.currentTime + long);
  }

  place(): void {
    this.ping(330, 0.12, 0.09, "triangle");
    this.ping(495, 0.09, 0.12, "triangle", 0.05);
  }
  remove(): void {
    this.burst(500, 0.3, 0.22);
  }
  crash(): void {
    this.burst(1800, 0.7, 0.5);
    this.ping(70, 0.3, 0.3, "square");
  }
  horn(): void {
    for (const hz of [311, 370]) {
      this.ping(hz, 0.05, 0.6, "sawtooth");
      this.ping(hz, 0.05, 0.9, "sawtooth", 0.65);
    }
  }
  /** A new week. */
  week(): void {
    [392, 523, 659].forEach((hz, i) => this.ping(hz, 0.09, 0.35, "triangle", i * 0.1));
  }
  coin(): void {
    this.ping(1320, 0.018, 0.12);
  }
  cash(): void {
    this.ping(988, 0.08, 0.12, "square");
    this.ping(1319, 0.08, 0.4, "square", 0.09);
  }
  trouble(kind: "cows" | "ufo" | "tornado" | "meteor" | "rex" | "impact"): void {
    if (kind === "cows") for (const at of [0, 0.7]) this.slide(at ? 175 : 150, at ? 120 : 105, 0.13, 0.75, "sawtooth", 420, at);
    else if (kind === "ufo") for (let i = 0; i < 6; i++) this.slide(i % 2 ? 900 : 520, i % 2 ? 520 : 900, 0.05, 0.3, "sine", 4000, i * 0.28);
    else if (kind === "tornado") this.burst(600, 0.5, 5);
    else if (kind === "meteor") this.slide(1500, 180, 0.07, 1.5, "sine", 4000);
    else if (kind === "impact") {
      this.burst(260, 1, 1.6);
      this.slide(90, 30, 0.4, 0.9, "sine", 400);
    } else {
      this.slide(210, 60, 0.22, 1.4, "sawtooth", 600);
      this.burst(500, 0.4, 1.3);
    }
  }
  wrong(): void {
    this.ping(196, 0.12, 0.25, "square");
  }
  star(n: number): void {
    [523, 659, 784, 1047].slice(0, n + 1).forEach((hz, i) => this.ping(hz, 0.14, 0.5, "triangle", i * 0.16));
  }
}
