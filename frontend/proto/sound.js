// Every sound is made here, from sine waves and noise. No audio files. Off until you ask.
let ctx = null, on = false;

export function toggle() {
  on = !on;
  if (on) {
    ctx ??= new AudioContext();
    ctx.resume();
    ping(880, 0.5, 0.12);
  }
  return on;
}

function ping(freq, time, gain, partials = [1, 2.76, 5.4]) { // struck metal: partials that are not in tune
  if (!on) return;
  const now = ctx.currentTime;
  partials.forEach((p, i) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = freq * p;
    g.gain.setValueAtTime(gain / (i + 1.4), now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + time / (i + 1));
    o.connect(g).connect(ctx.destination);
    o.start(now);
    o.stop(now + time);
  });
}
function noise(time, gain, from, to, type = 'bandpass') {
  if (!on) return;
  const n = Math.floor(ctx.sampleRate * time), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), now = ctx.currentTime;
  s.buffer = b;
  f.type = type;
  f.frequency.setValueAtTime(from, now);
  f.frequency.exponentialRampToValueAtTime(to, now + time);
  g.gain.setValueAtTime(gain, now);
  g.gain.exponentialRampToValueAtTime(0.0001, now + time);
  s.connect(f).connect(g).connect(ctx.destination);
  s.start();
}
export const bell = () => ping(1046, 1.4, 0.1, [1, 1.51, 2.02, 3.01]);
export const land = (b, hit) => {
  if (b.wet) noise(0.18, 0.12, 900, 250);
  else {
    ping(520 + Math.random() * 240, 0.22, Math.min(0.16, hit * 0.03));
    noise(0.07, 0.1, 500, 160, 'lowpass');
  }
};
export const tick = () => ping(2400, 0.05, 0.05, [1]);
export const whoosh = () => noise(0.9, 0.16, 300, 2600);
export const hiss = () => noise(1.2, 0.07, 5200, 2400);
export const coin = () => {
  ping(1320, 0.9, 0.14, [1, 2.42, 4.1]);
  setTimeout(() => ping(1480, 0.6, 0.08, [1, 2.42]), 130);
};
export const dust = () => noise(1.6, 0.12, 3800, 700);
