/* Tiny synthesized sound kit (WebAudio): no audio files needed. */
window.Sound = (() => {
  let ctx = null;
  let master = null;
  let muted = localStorage.getItem('ludo.muted') === '1';

  function ac() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.55;
      const comp = ctx.createDynamicsCompressor();
      master.connect(comp).connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function tone(freq, dur, { type = 'sine', vol = 0.25, when = 0, slide = null, attack = 0.006 } = {}) {
    if (muted) return;
    const c = ac();
    if (!c) return;
    const t = c.currentTime + when;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  let noiseBuf = null;
  function noise(dur, { when = 0, vol = 0.25, freq = 2000, q = 1.2, type = 'bandpass' } = {}) {
    if (muted) return;
    const c = ac();
    if (!c) return;
    if (!noiseBuf) {
      noiseBuf = c.createBuffer(1, c.sampleRate * 0.5, c.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const t = c.currentTime + when;
    const src = c.createBufferSource();
    src.buffer = noiseBuf;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(master);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  const api = {
    get muted() { return muted; },
    toggle() {
      muted = !muted;
      localStorage.setItem('ludo.muted', muted ? '1' : '0');
      if (!muted) api.click();
      return muted;
    },
    unlock() { ac(); },
    click() { tone(900, 0.05, { type: 'triangle', vol: 0.12 }); },
    dice() {
      for (let i = 0; i < 7; i++) {
        const w = i * 0.07 + Math.random() * 0.03;
        noise(0.05, { when: w, vol: 0.35 - i * 0.03, freq: 2500 + Math.random() * 1800, q: 3 });
        tone(180 + Math.random() * 120, 0.04, { type: 'square', vol: 0.04, when: w });
      }
    },
    diceLand() { noise(0.08, { vol: 0.3, freq: 900, q: 1 }); tone(140, 0.09, { type: 'sine', vol: 0.2 }); },
    step(i = 0) { tone(520 + Math.min(i, 12) * 38, 0.07, { type: 'triangle', vol: 0.16 }); },
    release() { tone(300, 0.25, { type: 'sine', vol: 0.22, slide: 900 }); tone(600, 0.18, { type: 'triangle', vol: 0.08, when: 0.1, slide: 1300 }); },
    capture() {
      noise(0.25, { vol: 0.45, freq: 400, q: 0.7, type: 'lowpass' });
      tone(620, 0.4, { type: 'sawtooth', vol: 0.13, slide: 90 });
      tone(160, 0.3, { type: 'square', vol: 0.08, when: 0.05, slide: 60 });
    },
    home() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.25, { type: 'triangle', vol: 0.18, when: i * 0.08 })); },
    turn() { tone(880, 0.12, { type: 'sine', vol: 0.18 }); tone(1320, 0.2, { type: 'sine', vol: 0.15, when: 0.11 }); },
    bonus() { tone(700, 0.08, { type: 'square', vol: 0.06 }); tone(1050, 0.12, { type: 'square', vol: 0.06, when: 0.07 }); },
    error() { tone(160, 0.25, { type: 'sawtooth', vol: 0.12 }); tone(120, 0.3, { type: 'sawtooth', vol: 0.1, when: 0.12 }); },
    power() { [0, 1, 2, 3, 4].forEach((i) => tone(900 + i * 220, 0.12, { type: 'sine', vol: 0.08, when: i * 0.04 })); },
    swap() { tone(400, 0.3, { type: 'sine', vol: 0.18, slide: 1200 }); tone(1200, 0.3, { type: 'sine', vol: 0.12, when: 0.12, slide: 400 }); },
    shield() { tone(500, 0.4, { type: 'triangle', vol: 0.12 }); tone(750, 0.4, { type: 'triangle', vol: 0.1, when: 0.05 }); tone(1000, 0.4, { type: 'sine', vol: 0.08, when: 0.1 }); },
    win() {
      const notes = [523, 523, 523, 659, 784, 659, 784, 1047];
      const times = [0, 0.13, 0.26, 0.4, 0.6, 0.8, 0.95, 1.15];
      notes.forEach((f, i) => { tone(f, 0.35, { type: 'square', vol: 0.08, when: times[i] }); tone(f / 2, 0.35, { type: 'triangle', vol: 0.1, when: times[i] }); });
      for (let i = 0; i < 10; i++) noise(0.15, { when: 1.3 + i * 0.05, vol: 0.12, freq: 5000 + Math.random() * 3000, q: 4 });
    },
    pop() { tone(1200, 0.06, { type: 'sine', vol: 0.12, slide: 600 }); },
  };
  return api;
})();
