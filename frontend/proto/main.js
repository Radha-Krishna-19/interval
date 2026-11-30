// Prototype: bell, steam, counter, tray, drum, token. One canvas, one loop.
import * as THREE from 'three';
import { DISHES } from './food.js';
import { buildHall, LAST, roomLight, STEP, WINDOW_X } from './hall.js';
import { Lens } from './lens.js';
import { genie } from './materials.js';
import { buildRush } from './rush.js';
import { buildDrum, buildToken } from './token.js';
import { Tray } from './tray.js';
import * as sound from './sound.js';

const $ = (id) => document.getElementById(id);
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp;
const ease = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);

await Promise.all([document.fonts.load('40px Yatra'), document.fonts.load('700 40px Kalam')]);

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas: $('stage'), antialias: false, powerPreference: 'high-performance' });
} catch (e) {
  $('fail').hidden = false;
  throw e;
}
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.02;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#2a3534');
scene.environment = roomLight(renderer);
scene.environmentIntensity = 0.8;
const cam = new THREE.PerspectiveCamera(40, 1, 0.1, 40);
const sun = new THREE.DirectionalLight('#ffe2b8', 2.2);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -4.2, right: 4.2, top: 3, bottom: -2.5, near: 1, far: 14 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.015;
sun.shadow.radius = 5;
scene.add(sun, sun.target);
const fill = new THREE.HemisphereLight('#eaf4f4', '#7a4030', 0.5);
scene.add(fill);

const { spots, clock, slot } = buildHall(scene);
const tray = new Tray(scene);
const drum = buildDrum(WINDOW_X);
scene.add(drum.group);
const code = String(100000 + Math.floor(Math.random() * 900000));
const token = buildToken('42', code);
token.scene.environment = scene.environment;
const rush = buildRush();
const lens = new Lens(renderer);

/* ---------- steam that rises from the hot pans ---------- */
const HOT = ['idli', 'pongal', 'sambar', 'lemon', 'coffee', 'dosa'];
const puffTex = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  for (let i = 0; i < 26; i++) {
    const x = 64 + (Math.random() - 0.5) * 56, y = 64 + (Math.random() - 0.5) * 56, r = 16 + Math.random() * 22;
    const s = g.createRadialGradient(x, y, 0, x, y, r);
    s.addColorStop(0, 'rgba(255,255,255,.09)');
    s.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = s;
    g.fillRect(0, 0, 128, 128);
  }
  return new THREE.CanvasTexture(c);
})();
const puffs = [];
for (const s of spots.filter((q) => HOT.includes(q.dish.id)))
  for (let i = 0; i < 7; i++) {
    const p = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, transparent: true, depthWrite: false, opacity: 0 }));
    p.userData = { x: s.x, t: i / 7, dx: (Math.random() - 0.5) * 0.6, r: Math.random() * 6 };
    scene.add(p);
    puffs.push(p);
  }

/* ---------- size ---------- */
let W, H, A, DPR = Math.min(devicePixelRatio, 1.75);
function size() {
  W = innerWidth;
  H = innerHeight;
  A = W / H;
  renderer.setPixelRatio(DPR);
  renderer.setSize(W, H, false);
  lens.size(W, H, DPR);
  $('counter').style.height = `${H + DISHES.length * H * 0.55}px`;
}
size();
addEventListener('resize', size);

/* ---------- where we are ---------- */
let mode = 'rush', t0 = performance.now(), camX = 0, aim = 0, look = 0, picked = [], wiping = false, zoom = 0;
const go = (m) => {
  mode = m;
  document.body.dataset.scene = m;
  t0 = performance.now();
};
const since = () => (performance.now() - t0) / 1000;
const maxScroll = () => document.documentElement.scrollHeight - innerHeight;

/* ---------- dishes as real buttons, so a keyboard and a screen reader work too ---------- */
const keys = spots.map((s, i) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = `Add ${s.dish.name}, ${s.dish.price ? `₹${s.dish.price}` : 'free'}`;
  b.addEventListener('click', (e) => (dragged < 9 || e.detail === 0) && add(s));
  b.addEventListener('focus', () => b.matches(':focus-visible') && scrollTo(0, (maxScroll() * i) / (DISHES.length - 1)));
  $('labels').append(b);
  return b;
});

function total() {
  const sum = picked.reduce((n, d) => n + d.price, 0);
  $('sum').textContent = `₹${sum}`;
  $('sum').classList.remove('bump');
  void $('sum').offsetWidth;
  $('sum').classList.add('bump');
  $('order').disabled = !picked.some((d) => d.price);
}
function add(s, wait = 0, free = false) {
  if (tray.bodies.length > 26) return say('The tray is full.');
  for (let i = 0; i < s.dish.count; i++) {
    const from = new THREE.Vector3(s.x + (Math.random() - 0.5) * 0.4, 0.3, 0.05);
    // if its pan is off screen, the helping comes in from that side
    from.x = clamp(from.x, camX - 2.6, camX + 2.6);
    tray.throwIn(s.dish, from, wait + i * 0.13);
  }
  if (!free) picked.push(s.dish);
  s.group.userData.dip = 1;
  navigator.vibrate?.(8);
  total();
}
tray.onLand = (b, hit) => {
  sound.land(b, hit);
  trayHit = Math.min(0.05, hit * 0.009);
};
let trayHit = 0;

let hintTimer;
function say(text, ms = 2600) {
  $('hint').textContent = text;
  $('hint').classList.add('on');
  clearTimeout(hintTimer);
  if (ms) hintTimer = setTimeout(() => $('hint').classList.remove('on'), ms);
}

/* ---------- buttons ---------- */
$('skip').onclick = () => (mode === 'rush' ? toFog() : toCounter());
$('thali').onclick = () => { // the tray builds itself, piece by piece
  const order = ['lemon', 'poori', 'sambar', 'chutney', 'jamun', 'vada'];
  order.forEach((id, i) => add(spots.find((s) => s.dish.id === id), i * 0.34, true));
  picked.push({ name: 'Full meals', price: 70 });
  total();
};
$('order').onclick = () => {
  scrollMemory = scrollY;
  go('window');
};
$('back').onclick = () => {
  go('counter');
  scrollTo(0, scrollMemory);
};
let scrollMemory = 0;
$('pay').onclick = () => {
  if (mode !== 'window') return;
  go('genie');
  genie.uSlot.value.copy(slot);
  genie.uFrom.value.copy(tray.group.position);
  sound.whoosh();
};
$('collect').onclick = () => {
  $('collect').hidden = true;
  $('donetext').textContent = 'Eaten. Back to class.';
  token.crumble();
  sound.dust();
  setTimeout(() => ($('again').hidden = false), 1900);
};
$('again').onclick = () => {
  tray.clear();
  picked = [];
  total();
  genie.uGenie.value = 0;
  lens.u.uSoft.value = 0;
  $('collect').hidden = false;
  $('again').hidden = true;
  $('donetext').textContent = 'Tap or drag the token to turn it. The code is on the back.';
  go('counter');
  scrollTo(0, 0);
};
$('sound').onclick = () => {
  const on = sound.toggle();
  $('sound').textContent = on ? 'Sound on' : 'Sound off';
  $('sound').setAttribute('aria-pressed', on);
};

/* ---------- fingers and mouse ---------- */
let last = null, dragged = 0;
const stage = $('stage');
addEventListener('pointerdown', (e) => {
  if (e.target !== stage && e.target !== $('drumpad') && !e.target.closest('#labels')) return;
  last = { x: e.clientX, y: e.clientY };
  dragged = 0;
  if (mode === 'window') drum.hold(true);
});
addEventListener('pointermove', (e) => {
  const x = e.clientX, y = e.clientY;
  if (mode === 'fog' && since() > 1.5) {
    const p = last ?? { x, y };
    const r = clamp(Math.min(W, H) * 0.15, 58, 130);
    if (Math.hypot(x - p.x, y - p.y) > 1) lens.stroke(p.x, p.y, x, y, r);
    wiping = true;
    last = { x, y };
    return;
  }
  if (!last) return;
  const dx = x - last.x, dy = y - last.y;
  dragged += Math.hypot(dx, dy);
  if (mode === 'counter') scrollBy(0, -dx * 1.7 - (e.pointerType === 'mouse' ? dy : 0));
  if (mode === 'window') drum.push(dy);
  if (mode === 'token') token.push(dx, dy);
  last = { x, y };
});
for (const n of ['pointerup', 'pointercancel']) addEventListener(n, (e) => {
  if (last && mode === 'token' && n === 'pointerup' && e.target === stage && dragged < 9) token.flip();
  last = null;
  drum.hold(false);
});
stage.addEventListener('touchmove', (e) => mode !== 'counter' && e.preventDefault(), { passive: false });
$('drumpad').addEventListener('keydown', (e) => {
  const n = { ArrowDown: 1, ArrowUp: -1, ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (n) {
    e.preventDefault();
    drum.nudge(n);
  }
});

function toFog() {
  go('fog');
  lens.u.uFog.value = 1;
  lens.u.uRush.value = 0;
  lens.fogUp();
  sound.hiss();
}
function toCounter() {
  go('clearing');
}

/* ---------- the loop ---------- */
const v = new THREE.Vector3();
function frameCamera(dt) {
  const tall = A < 0.8;
  const atWindow = ['window', 'genie', 'token'].includes(mode);
  aim = atWindow ? WINDOW_X : maxScroll() > 0 ? (scrollY / maxScroll()) * LAST : 0;
  const was = camX;
  camX += (aim - camX) * (1 - Math.exp(-dt * (atWindow ? 3.2 : 7)));
  const speed = (camX - was) / Math.max(dt, 0.001);
  look += (clamp(speed * 0.05, -0.22, 0.22) - look) * (1 - Math.exp(-dt * 6));
  zoom += ((atWindow ? 1 : 0) - zoom) * (1 - Math.exp(-dt * 3));
  // arriving: the camera comes down from the steam
  const land = mode === 'clearing' || mode === 'fog' ? 1 - ease(mode === 'fog' ? 0.55 : 0.55 + since() * 0.4) : 0;
  const z = tall ? lerp(3.95, 3.7, zoom) : lerp(3.3, 3.1, zoom);
  const y = tall ? lerp(2.45, 1.95, zoom) : lerp(2.05, 1.6, zoom);
  cam.fov = tall ? 47 : 41;
  cam.aspect = A;
  cam.position.set(camX - look * 1.6, y + land * 0.5, z + land * 1.2);
  // scrolling flies you along the counter: lean into the turn
  cam.up.set(-look * 0.13, 1, 0);
  cam.lookAt(camX + look * 2.2, lerp(tall ? 0.06 : 0.02, tall ? 0.22 : 0.3, zoom), lerp(tall ? 0.5 : 0.28, 0.3, zoom));
  cam.updateProjectionMatrix();
  sun.position.set(camX - 2.4, 5.2, 3.4);
  sun.target.position.set(camX, 0, 0.2);
}

let prev = performance.now(), fps = [], clockAt = 0, slowAt = 0, slow = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.04, (now - prev) / 1000);
  fps.push(now - prev);
  if (fps.length > 90) fps.shift();
  prev = now;
  if (fps.length === 90 && now - slowAt > 1800 && mode !== 'rush') { // too slow for this device: draw fewer pixels
    const mean = fps.reduce((a, b) => a + b, 0) / 90;
    slow = mean > 22 ? slow + 1 : 0;
    slowAt = now;
    if (slow >= 2 && DPR > 1) {
      slow = 0;
      DPR = Math.max(1, DPR * 0.8);
      fps.length = 0;
      const keep = lens.paint.width && lens.ctx.getImageData(0, 0, lens.paint.width, lens.paint.height);
      renderer.setPixelRatio(DPR);
      lens.size(W, H, DPR);
      if (keep) lens.ctx.putImageData(keep, 0, 0);
    }
  }
  const t = since();

  if (mode === 'rush') {
    const k = still ? 1 : clamp((t - 0.35) / 2.5, 0, 1);
    const run = rush.update(k, A);
    lens.u.uRush.value = run * 1.35;
    lens.u.uFlash.value = clamp((k - 0.86) / 0.14, 0, 1);
    lens.step(dt);
    lens.draw(rush.scene, rush.cam);
    if (k >= 1) toFog();
    return;
  }
  lens.u.uFlash.value *= Math.exp(-dt * 3.2);

  frameCamera(dt);
  tray.follow(camX, dt);
  tray.step(dt);
  trayHit *= Math.exp(-dt * 14);
  tray.group.position.y = -0.085 - trayHit;
  for (const s of spots) {
    const d = (s.group.userData.dip = (s.group.userData.dip ?? 0) * Math.exp(-dt * 7));
    s.group.position.y = 0.004 + Math.sin(d * Math.PI) * 0.03;
  }
  for (const p of puffs) {
    const u = p.userData;
    u.t = (u.t + dt * 0.16) % 1;
    p.visible = Math.abs(u.x - camX) < 4;
    p.position.set(u.x + u.dx * (0.5 + u.t * 0.5) + Math.sin(now / 900 + u.r) * 0.05, 0.22 + u.t * 0.95, -0.1);
    p.scale.setScalar(0.3 + u.t * 0.6);
    p.material.rotation = u.r + u.t * 1.4;
    p.material.opacity = Math.sin(u.t * Math.PI) * 0.55;
  }
  if (now - clockAt > 1000) {
    clockAt = now;
    clock.tick();
  }

  if (mode === 'fog') {
    if (t < 1.5 && !still) lens.write('hungry?', ease(clamp((t - 0.25) / 1.15, 0, 1)), W, H);
    else if (!wiping) {
      if (!frame.told) {
        frame.told = true;
        lens.write('hungry?', 1, W, H);
        say(matchMedia('(pointer: coarse)').matches ? 'wipe the steam with your finger' : 'wipe the steam', 0);
      }
      if (Math.random() < dt * 0.9 && lens.drips.length < 5) lens.drip(W * (0.25 + Math.random() * 0.5), H * 0.5);
    }
    if (wiping && Math.random() < 0.1 && lens.clearedPart() > 0.5) toCounter();
  }
  if (mode === 'clearing') {
    lens.u.uFog.value = Math.max(0, 1 - t / 0.7);
    if (t > 0.75) {
      go('counter');
      $('hint').classList.remove('on');
      setTimeout(() => say('tap a dish, scroll along the counter', 4200), 300);
    }
  }
  if (mode === 'window' || mode === 'genie') {
    if (drum.update(dt)) {
      sound.tick();
      navigator.vibrate?.(4);
      $('drumpad').setAttribute('aria-valuetext', drum.times[drum.index]);
      $('pay').textContent = `Send the tray for ${drum.times[drum.index]}`;
    }
  }
  if (mode === 'genie') {
    genie.uGenie.value = clamp(t / 1.15, 0, 1);
    drum.group.position.y = 0.62 - ease((t - 0) / 0.5) * 1.6; // the drum steps aside
    drum.group.visible = t < 0.45;
    if (t > 1.3) {
      tray.group.visible = false;
      go('token');
      token.start();
      sound.coin();
      navigator.vibrate?.([10, 40, 18]);
    }
  } else {
    drum.group.position.y = 0.62;
    drum.group.visible = mode !== 'token';
    tray.group.visible = mode !== 'token';
  }
  const soft = mode === 'token' ? 1 : 0;
  lens.u.uSoft.value += (soft - lens.u.uSoft.value) * (1 - Math.exp(-dt * 5));

  lens.step(dt);
  lens.draw(scene, cam);
  if (mode === 'token') {
    token.update(dt, A, DPR, H);
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(token.scene, token.cam);
    renderer.autoClear = true;
  }

  if (mode === 'counter')
    keys.forEach((b, i) => {
      v.set(spots[i].x, 0.2, 0.1).project(cam);
      const w = (W / (A < 0.8 ? 1.5 : 3.6)) | 0, h = (H * 0.34) | 0;
      const on = Math.abs(v.x) < 1.15;
      b.style.width = `${w}px`;
      b.style.height = `${h}px`;
      b.style.transform = `translate(${((v.x + 1) / 2) * W - w / 2}px, ${((1 - v.y) / 2) * H - h / 2}px)`;
      b.style.pointerEvents = on ? 'auto' : 'none';
    });
}
$('pay').textContent = `Send the tray for ${drum.times[0]}`;
renderer.compile(scene, cam);
renderer.compile(token.scene, token.cam);
history.scrollRestoration = 'manual';
scrollTo(0, 0);
sound.bell();
requestAnimationFrame(frame);

// for the screenshots and the speed check
window.proto = {
  go, add, spots, tray, lens, STEP, toCounter, toFog, renderer,
  get mode() { return mode; },
  get dpr() { return DPR; },
  get fps() { return Math.round(1000 / (fps.reduce((a, b) => a + b, 0) / fps.length)); },
};
