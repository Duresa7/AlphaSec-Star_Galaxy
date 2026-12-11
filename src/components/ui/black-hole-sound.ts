// The black hole's sound, synthesised on the fly so it can follow the effect's
// own clock. Built around the low end: a distorted sub-bass rumble that throbs
// harder as the hole feeds, sub booms like a heartbeat that close in on each
// other and roll into the flash, a dark roar of air, rock crunching as the page
// tears, a huge sub drop at the flash, and a thud as the page lands. Nothing
// rises in pitch.

export type HoleState = {
  strength: number; // 0..1, how big the hole is
  heat: number; // 0..1, how far it has evaporated
  spin: number; // the disk's rotation clock
  air: number; // 0..1, how much air is being drawn in
  tear: number; // 0..1, how fast the page is breaking up
  feed: number; // 0..1, how far through swallowing the page it is
  hush: number; // 0..1, the quiet once everything is gone
};

let playing = 0;

function noise(ctx: BaseAudioContext, seconds: number, brown: boolean) {
  const buffer = ctx.createBuffer(1, Math.round(ctx.sampleRate * seconds), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < data.length; i++) {
    const white = Math.random() * 2 - 1;
    last = (last + 0.02 * white) / 1.02;
    data[i] = brown ? last * 3.5 : white;
  }
  return buffer;
}

/** A few seconds of decaying stereo noise: a big, dark space to ring in. */
function space(ctx: BaseAudioContext, seconds: number, decay: number) {
  const length = Math.round(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** decay;
  }
  return buffer;
}

/** Soft clipping: it fattens the lows and adds the overtones small speakers need. */
function saturation(drive: number) {
  const curve = new Float32Array(2048);
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1;
    curve[i] = Math.tanh(drive * x) / Math.tanh(drive);
  }
  return curve;
}

export function blackHoleSound(ctx: AudioContext) {
  playing++;
  const white = noise(ctx, 3, false);
  const brown = noise(ctx, 3, true);
  const sources: AudioScheduledSourceNode[] = [];

  const gain = (value: number) => {
    const g = ctx.createGain();
    g.gain.value = value;
    return g;
  };
  const filter = (type: BiquadFilterType, frequency: number, q = 1) => {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = frequency;
    f.Q.value = q;
    return f;
  };
  const tone = (type: OscillatorType, frequency: number, to: AudioNode) => {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = frequency;
    o.connect(to);
    o.start();
    sources.push(o);
    return o;
  };
  const loop = (buffer: AudioBuffer, to: AudioNode) => {
    const s = ctx.createBufferSource();
    s.buffer = buffer;
    s.loop = true;
    s.connect(to);
    s.start(0, Math.random() * buffer.duration);
    sources.push(s);
    return s;
  };

  // ---- output: a mix into a dark reverb and a limiter -----------------------------
  const master = gain(0.0001);
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -8;
  limiter.knee.value = 6;
  limiter.ratio.value = 8;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.25;
  master.connect(limiter).connect(ctx.destination);
  master.gain.setTargetAtTime(0.5, ctx.currentTime, 0.2);

  const reverb = ctx.createConvolver();
  reverb.buffer = space(ctx, 4.5, 2.2);
  reverb
    .connect(filter('lowpass', 1800, 0.5))
    .connect(gain(0.45))
    .connect(master);
  const mix = gain(1);
  mix.connect(master);
  mix.connect(gain(0.2)).connect(reverb);

  // Booms and the rumble share a driven bus, so they snarl together. The drive
  // going in rises as the hole feeds and evaporates.
  const drive = gain(1);
  const shaper = ctx.createWaveShaper();
  shaper.curve = saturation(2.6);
  shaper.oversample = '4x';
  drive.connect(shaper).connect(gain(0.7)).connect(mix);

  // ---- rumble: detuned sub sines beating, a sawtooth for teeth, a growl ---------
  const rumble = gain(0);
  const throb = gain(1);
  const rumbleTone = filter('lowpass', 160, 0.9);
  rumbleTone.connect(throb).connect(rumble).connect(drive);
  const subs = [tone('sine', 34, rumbleTone), tone('sine', 35.6, rumbleTone)];
  const teeth = gain(0.35);
  teeth.connect(rumbleTone);
  const saw = tone('sawtooth', 34, teeth);
  const growl = filter('lowpass', 70, 0.9);
  loop(brown, growl);
  growl.connect(gain(2.2)).connect(rumbleTone);
  // The throb: a swell in the rumble that quickens as the hole feeds.
  const pulse = gain(0);
  pulse.connect(throb.gain);
  const pulseRate = tone('sine', 0.8, pulse);

  // ---- air: a dark roar swirling round, with only a little hiss on top -----------
  const wind = gain(0);
  wind.connect(mix);
  const roar = filter('bandpass', 200, 0.8);
  const roarPan = ctx.createStereoPanner();
  loop(brown, roar);
  roar.connect(gain(1.3)).connect(roarPan).connect(wind);
  const hiss = filter('bandpass', 700, 1.2);
  const hissPan = ctx.createStereoPanner();
  loop(white, hiss);
  hiss.connect(gain(0.12)).connect(hissPan).connect(wind);

  // ---- one-shots -------------------------------------------------------------------
  const boom = (when: number, from: number, to: number, level: number, decay: number) => {
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(from, when);
    o.frequency.exponentialRampToValueAtTime(to, when + Math.min(0.45, decay * 0.4));
    const env = gain(0);
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(level, when + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, when + decay);
    o.connect(env).connect(drive);
    o.start(when);
    o.stop(when + decay + 0.1);
  };
  const grain = (
    when: number,
    frequency: number,
    q: number,
    decay: number,
    level: number,
    pan: number,
  ) => {
    const src = ctx.createBufferSource();
    src.buffer = white;
    const env = gain(0);
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(level, when + 0.003);
    env.gain.exponentialRampToValueAtTime(0.0001, when + decay);
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    src
      .connect(filter('bandpass', frequency, q))
      .connect(env)
      .connect(panner)
      .connect(mix);
    src.start(when, Math.random() * 2.5, decay + 0.05);
  };
  const crunch = (when: number, level: number) =>
    grain(
      when,
      70 + Math.random() * 230,
      1.4,
      0.12 + Math.random() * 0.2,
      level * (0.6 + Math.random() * 0.4),
      Math.random() * 1.2 - 0.6,
    );
  const crackle = (when: number, level: number) =>
    grain(
      when,
      500 * 2 ** (Math.random() * 2),
      3 + Math.random() * 4,
      0.015 + Math.random() * 0.04,
      level * (0.4 + Math.random() * 0.6),
      Math.random() * 1.6 - 0.8,
    );

  let silenced = false;
  let clock = 0;
  let nextBoom = 1.2;

  return {
    /** The title blows apart. */
    burst() {
      const at = ctx.currentTime;
      boom(at, 90, 30, 0.9, 1.1);
      for (let i = 0; i < 18; i++) {
        const when = at + 0.4 * Math.random() ** 1.5;
        if (i % 3) crackle(when, 0.12);
        else crunch(when, 0.4);
      }
    },

    /** Called every frame, with how long the frame took in effect time. */
    update(dt: number, s: HoleState) {
      if (silenced) return;
      const at = ctx.currentTime;
      clock += dt;
      const follow = (param: AudioParam, value: number, lag = 0.08) =>
        param.setTargetAtTime(value, at, lag);

      // Deeper as it grows, and heavier rather than higher as it evaporates.
      const pitch = 36 - 11 * s.strength;
      follow(rumble.gain, (0.6 * s.strength ** 1.1 + 0.35 * s.heat) * (1 - 0.9 * s.hush));
      follow(subs[0].frequency, pitch);
      follow(subs[1].frequency, pitch + 1.6 + 2 * s.feed);
      follow(saw.frequency, pitch);
      follow(rumbleTone.frequency, 110 + 120 * s.strength + 140 * s.heat);
      follow(pulse.gain, 0.45 * s.strength * (1 - s.hush) + 0.3 * s.heat);
      follow(pulseRate.frequency, 0.7 + 3.3 * s.feed + 4 * s.heat);
      follow(drive.gain, (1 + 1.2 * s.feed + 2 * s.heat) * (1 - 0.6 * s.hush));

      follow(wind.gain, 0.32 * s.air * (0.35 + 0.65 * s.strength));
      follow(roar.frequency, 110 + 260 * s.strength + 70 * Math.sin(s.spin * 1.7));
      follow(hiss.frequency, 450 + 700 * s.feed + 200 * Math.sin(s.spin * 1.1));
      follow(roarPan.pan, 0.55 * Math.sin(s.spin * 0.8));
      follow(hissPan.pan, 0.55 * Math.sin(s.spin * 0.8 + 2));

      // Sub booms like a heartbeat, closing in as it feeds; silent once it has
      // everything, then a roll that quickens into the flash.
      if (clock >= nextBoom) {
        if (s.heat > 0.02) {
          boom(at + 0.02, 70, 26, 0.6 + 0.5 * s.heat, 0.6);
          nextBoom = clock + 0.55 - 0.4 * s.heat;
        } else if (s.hush < 0.5 && s.strength > 0.12) {
          boom(at + 0.02, 70, 26, 0.55 + 0.45 * s.strength, 1.1 + 0.4 * s.strength);
          nextBoom = clock + 2.6 - 2 * s.feed ** 0.8;
        } else {
          nextBoom = clock + 0.1;
        }
      }

      // The page breaking up: deep crunches of rock, with a few small cracks.
      const rate = 45 * s.tear + 6 * s.air * s.strength;
      const count = Math.floor(rate * dt + Math.random());
      for (let i = 0; i < count; i++) {
        const when = at + 0.02 + Math.random() * dt;
        if (Math.random() < 0.55 * s.tear) crunch(when, 0.55);
        else crackle(when, 0.1);
      }
    },

    /** The hole is gone: a sub drop that shakes the room, then the page rushing back. */
    flash() {
      silenced = true;
      const at = ctx.currentTime;
      rumble.gain.setTargetAtTime(0, at, 0.03);
      wind.gain.setTargetAtTime(0, at, 0.03);
      drive.gain.setTargetAtTime(2.5, at, 0.01);

      boom(at, 95, 20, 1.3, 4.5);
      boom(at + 0.01, 48, 18, 0.7, 5);
      const blast = ctx.createBufferSource();
      blast.buffer = brown;
      const blastTone = filter('lowpass', 2500, 0.7);
      blastTone.frequency.setValueAtTime(2500, at);
      blastTone.frequency.exponentialRampToValueAtTime(60, at + 2.5);
      const blastLevel = gain(0);
      blastLevel.gain.setValueAtTime(0, at);
      blastLevel.gain.linearRampToValueAtTime(1.6, at + 0.004);
      blastLevel.gain.exponentialRampToValueAtTime(0.0001, at + 3);
      blast.connect(blastTone).connect(blastLevel);
      blastLevel.connect(mix);
      blastLevel.connect(reverb);
      blast.start(at, 0, 3);

      // The page rushing back out: a dark swell of air, not a rising tone.
      const rush = ctx.createBufferSource();
      rush.buffer = brown;
      const rushLevel = gain(0);
      rushLevel.gain.setValueAtTime(0, at + 0.3);
      rushLevel.gain.linearRampToValueAtTime(0.9, at + 1.1);
      rushLevel.gain.linearRampToValueAtTime(0, at + 2.1);
      rush
        .connect(filter('bandpass', 260, 0.8))
        .connect(rushLevel)
        .connect(mix);
      rush.start(at + 0.3, 0, 2);

      // Pieces thudding back into place.
      for (let i = 0; i < 24; i++) crunch(at + 0.6 + 2 * Math.random() ** 1.3, 0.35);
    },

    /** The page has landed. */
    settle() {
      drive.gain.setTargetAtTime(1.4, ctx.currentTime, 0.05);
      boom(ctx.currentTime, 55, 30, 0.7, 1.4);
    },

    /** Lets the last tails ring out, then tears the graph down. */
    end() {
      master.gain.setTargetAtTime(0, ctx.currentTime + 2.2, 0.4);
      window.setTimeout(() => {
        for (const s of sources) s.stop();
        master.disconnect();
        playing--;
        if (!playing) void ctx.suspend();
      }, 4500);
    },
  };
}

export type BlackHoleSound = ReturnType<typeof blackHoleSound>;
