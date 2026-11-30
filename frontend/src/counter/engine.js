// The 3D counter of one canteen. It knows nothing about React, prices or the server:
// it is told what to show (setMenu, setTray, setSlots) and tells what was touched (on.*).
import * as THREE from 'three';
import { buildCoin } from './coin.js';
import { buildDrum } from './drum.js';
import { buildHall, roomLight, STEP } from './hall.js';
import { Lens } from './lens.js';
import { genie } from './materials.js';
import { Tray } from './tray.js';

const { clamp, lerp } = THREE.MathUtils;
const ease = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const MAX_ON_TRAY = 22;
const HOT = new Set(['idli', 'mound', 'pot', 'rice', 'cup', 'roll']);

export async function createCounter({ view, scroller, name, menu, on, clockNow }) {
  await Promise.race([document.fonts.load('40px Yatra'), new Promise((r) => setTimeout(r, 1500))]);
  // A fresh canvas every time: a canvas whose context was given back can't be used again.
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    powerPreference: 'high-performance',
  });
  view.prepend(canvas);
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
  Object.assign(sun.shadow.camera, {
    left: -4.2,
    right: 4.2,
    top: 3,
    bottom: -2.5,
    near: 1,
    far: 14,
  });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.015;
  sun.shadow.radius = 5;
  scene.add(sun, sun.target, new THREE.HemisphereLight('#eaf4f4', '#7a4030', 0.5));

  const { spots, clock, slot, LAST, WINDOW_X } = buildHall(scene, menu, name);
  const byId = new Map(spots.map((s) => [s.id, s]));
  const tray = new Tray(scene);
  const drum = buildDrum(WINDOW_X);
  scene.add(drum.group);
  const coin = buildCoin();
  coin.scene.environment = scene.environment;
  const lens = new Lens(renderer);
  const puffs = steam(scene, spots);

  let W = 1,
    H = 1,
    A = 1,
    DPR = Math.min(devicePixelRatio, 1.75);
  let mode = 'counter',
    t0 = performance.now(),
    camX = 0,
    aim = 0,
    look = 0,
    zoom = 0,
    trayHit = 0;
  let prev = performance.now(),
    clockAt = 0,
    slow = 0,
    spent = [],
    raf = 0,
    dead = false;
  const go = (m) => {
    mode = m;
    t0 = performance.now();
  };
  const maxScroll = () => Math.max(1, scroller.scrollHeight - scroller.clientHeight);

  function size() {
    W = view.clientWidth || 1;
    H = view.clientHeight || 1;
    A = W / H;
    renderer.setPixelRatio(DPR);
    renderer.setSize(W, H, false);
    lens.size(W, H, DPR);
  }
  const watch = new ResizeObserver(size);
  watch.observe(view);
  size();

  tray.onLand = (b, hit) => {
    trayHit = Math.min(0.05, hit * 0.009);
    on.land?.();
  };

  /* ---------- fingers and mouse ---------- */
  let last = null,
    dragged = 0;
  const down = (e) => {
    last = { x: e.clientX, y: e.clientY };
    dragged = 0;
    if (mode === 'window') drum.hold(true);
  };
  const move = (e) => {
    if (!last) return;
    const dx = e.clientX - last.x,
      dy = e.clientY - last.y;
    dragged += Math.hypot(dx, dy);
    if (mode === 'counter') scroller.scrollTop += -dx * 1.7 - (e.pointerType === 'mouse' ? dy : 0);
    if (mode === 'window') drum.push(dy);
    if (mode === 'token') coin.push(dx, dy);
    last = { x: e.clientX, y: e.clientY };
  };
  const up = () => {
    last = null;
    drum.hold(false);
  };
  const lost = (e) => {
    e.preventDefault();
    on.lost?.();
  };
  view.addEventListener('pointerdown', down);
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
  addEventListener('pointercancel', up);
  canvas.addEventListener('webglcontextlost', lost);

  /* ---------- camera: glide along the counter, or stand at the token window ---------- */
  function frameCamera(dt) {
    const tall = A < 0.8,
      atWindow = mode !== 'counter';
    aim = atWindow ? WINDOW_X : (scroller.scrollTop / maxScroll()) * LAST;
    const was = camX;
    camX += (aim - camX) * (1 - Math.exp(-dt * (atWindow ? 3.2 : 7)));
    const speed = (camX - was) / Math.max(dt, 0.001);
    look += (clamp(speed * 0.05, -0.22, 0.22) - look) * (1 - Math.exp(-dt * 6));
    zoom += ((atWindow ? 1 : 0) - zoom) * (1 - Math.exp(-dt * 3));
    cam.fov = tall ? 47 : 41;
    cam.aspect = A;
    cam.position.set(
      camX - look * 1.6,
      tall ? lerp(2.45, 1.95, zoom) : lerp(2.05, 1.6, zoom),
      tall ? lerp(3.95, 3.7, zoom) : lerp(3.3, 3.1, zoom),
    );
    cam.up.set(-look * 0.13, 1, 0);
    cam.lookAt(
      camX + look * 2.2,
      lerp(tall ? 0.06 : 0.02, tall ? 0.22 : 0.3, zoom),
      lerp(tall ? 0.5 : 0.28, 0.3, zoom),
    );
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    sun.position.set(camX - 2.4, 5.2, 3.4);
    sun.target.position.set(camX, 0, 0.2);
  }

  /** Too slow for this device for two windows in a row: draw fewer pixels. */
  function adapt(ms) {
    spent.push(ms);
    if (spent.length < 90) return;
    const mean = spent.reduce((a, b) => a + b, 0) / 90;
    spent = [];
    slow = mean > 22 ? slow + 1 : 0;
    if (slow < 2 || DPR <= 1) return;
    slow = 0;
    DPR = Math.max(1, DPR * 0.8);
    size();
  }

  const v = new THREE.Vector3();
  function frame(now) {
    if (dead) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.04, (now - prev) / 1000);
    adapt(now - prev);
    prev = now;
    const t = (performance.now() - t0) / 1000;

    frameCamera(dt);
    tray.follow(camX, dt);
    tray.step(dt);
    trayHit *= Math.exp(-dt * 14);
    tray.group.position.y = -0.085 - trayHit;
    for (const s of spots) {
      s.dip = (s.dip ?? 0) * Math.exp(-dt * 7);
      s.group.position.y = 0.004 + Math.sin(s.dip * Math.PI) * 0.03;
      // the lid: lifted and gone when the dish can be taken
      const want = s.state === 'ok' && Math.abs(s.x - camX) < 4.5 ? 1 : 0;
      s.up += (want - s.up) * (1 - Math.exp(-dt * (want ? 3.2 : 7)));
      s.cover.visible = s.up < 0.97;
      s.cover.position.y = s.top + s.up * 0.95;
      s.cover.rotation.z = s.up * 0.5;
    }
    for (const p of puffs) {
      const u = p.userData;
      u.t = (u.t + dt * 0.16) % 1;
      p.visible = u.spot.state === 'ok' && Math.abs(u.x - camX) < 4;
      p.position.set(
        u.x + u.dx * (0.5 + u.t * 0.5) + Math.sin(now / 900 + u.r) * 0.05,
        0.22 + u.t * 0.95,
        -0.1,
      );
      p.scale.setScalar(0.3 + u.t * 0.6);
      p.material.rotation = u.r + u.t * 1.4;
      p.material.opacity = Math.sin(u.t * Math.PI) * 0.5 * u.spot.up;
    }
    if (now - clockAt > 1000) {
      clockAt = now;
      const c = clockNow();
      clock.tick(c.minutes, c.seconds, c.arc);
    }
    if (mode === 'window' || mode === 'genie') {
      if (drum.update(dt)) navigator.vibrate?.(4);
      if (mode === 'window' && drum.resting) on.slot?.(drum.index);
    }
    if (mode === 'genie') {
      genie.uGenie.value = clamp(t / 1.15, 0, 1);
      drum.group.position.y = 0.62 - ease(t / 0.5) * 1.6; // the drum steps aside
      drum.group.visible = t < 0.45;
      if (t > 1.3) {
        go('token');
        coin.arrive();
        on.token?.();
      }
    } else {
      drum.group.position.y = 0.62;
      drum.group.visible = mode !== 'token';
      tray.group.visible = mode !== 'token';
    }
    lens.u.uSoft.value +=
      ((mode === 'token' ? 1 : 0) - lens.u.uSoft.value) * (1 - Math.exp(-dt * 5));
    lens.u.uTime.value += dt;
    lens.draw(scene, cam);
    if (mode === 'token') {
      coin.update(dt, A, DPR, H, 'front');
      renderer.autoClear = false;
      renderer.clearDepth();
      renderer.render(coin.scene, coin.cam);
      renderer.autoClear = true;
    }
    // where each dish is on the screen, so a real button can sit on top of it
    if (mode === 'counter')
      on.place?.(
        spots.map((s) => {
          v.set(s.x, 0.2, 0.1).project(cam);
          return {
            id: s.id,
            x: ((v.x + 1) / 2) * W,
            y: ((1 - v.y) / 2) * H,
            on: Math.abs(v.x) < 1.15,
          };
        }),
        A < 0.8 ? W / 1.5 : W / 3.6,
        H * 0.34,
      );
  }

  const api = {
    /** Prices, stock and who may have what. Same dishes, new facts. */
    setMenu(faces) {
      for (const f of faces) {
        const s = byId.get(f.id);
        if (!s) continue;
        s.state = f.state;
        s.top = s.group.userData.covered ? 0.31 : 0.16;
        s.sign.userData.write({ ...f, price: `₹${f.price}` });
        s.group.userData.fill?.(f.fill);
      }
    },
    /** Make the tray hold exactly this: [{id, qty}]. Missing helpings fly in, extra ones go. */
    setTray(lines) {
      const want = new Map(lines.filter((l) => byId.has(l.id)).map((l) => [l.id, l.qty]));
      for (const b of [...tray.bodies]) if (!want.has(b.id)) tray.remove(b);
      for (const [id, qty] of want) {
        const s = byId.get(id);
        const most = s.kind.to === 'cup' || s.kind.wet ? 1 : 4;
        const n = Math.min(most, qty * s.shape.pieces);
        const have = tray.bodies.filter((b) => b.id === id);
        for (const b of have.slice(n)) tray.remove(b);
        for (let i = have.length; i < n && tray.bodies.length < MAX_ON_TRAY; i++) {
          // if its pan is off screen, the helping comes in from that side
          const from = new THREE.Vector3(
            clamp(s.x + (Math.random() - 0.5) * 0.4, camX - 2.6, camX + 2.6),
            0.3,
            0.05,
          );
          tray.throwIn(id, s.kind, s.shape.colours, from, (i - have.length) * 0.13);
          s.dip = 1;
        }
      }
    },
    setSlots: (list, index) => drum.set(list, index),
    toWindow: () => go('window'),
    toCounter: () => go('counter'),
    /** The order is accepted: the tray goes into the slot and this token comes out. */
    send(stamp) {
      coin.stamp(stamp);
      genie.uSlot.value.copy(slot);
      genie.uFrom.value.copy(tray.group.position);
      go('genie');
    },
    scrollTo(id) {
      const i = spots.findIndex((s) => s.id === id);
      if (i >= 0 && LAST) scroller.scrollTop = (maxScroll() * i * STEP) / LAST;
    },
    /** A drag that ended on a dish is not a tap on it. */
    get wasDrag() {
      return dragged > 9;
    },
    get stats() {
      return { mode, dpr: DPR, bodies: tray.bodies.length };
    },
    dispose() {
      dead = true;
      cancelAnimationFrame(raf);
      watch.disconnect();
      view.removeEventListener('pointerdown', down);
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      canvas.removeEventListener('webglcontextlost', lost);
      genie.uGenie.value = 0;
      lens.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
  api.setMenu(menu);
  renderer.compile(scene, cam);
  raf = requestAnimationFrame(frame);
  return api;
}

function steam(scene, spots) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  for (let i = 0; i < 26; i++) {
    const x = 64 + (Math.random() - 0.5) * 56,
      y = 64 + (Math.random() - 0.5) * 56,
      r = 16 + Math.random() * 22;
    const s = g.createRadialGradient(x, y, 0, x, y, r);
    s.addColorStop(0, 'rgba(255,255,255,.09)');
    s.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = s;
    g.fillRect(0, 0, 128, 128);
  }
  const map = new THREE.CanvasTexture(c),
    puffs = [];
  for (const spot of spots.filter((s) => HOT.has(s.shape.kind)))
    for (let i = 0; i < 7; i++) {
      const p = new THREE.Sprite(
        new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, opacity: 0 }),
      );
      p.userData = {
        spot,
        x: spot.x,
        t: i / 7,
        dx: (Math.random() - 0.5) * 0.6,
        r: Math.random() * 6,
      };
      scene.add(p);
      puffs.push(p);
    }
  return puffs;
}

/** Just the token, for the order page: transparent, small, on its own canvas. */
const ROOM = 1.7; // the canvas is this much bigger than the token, so the dust has space

export async function createCoin({ view, on }) {
  await Promise.race([document.fonts.load('40px Yatra'), new Promise((r) => setTimeout(r, 1500))]);
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  view.prepend(canvas);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const coin = buildCoin();
  coin.scene.environment = roomLight(renderer);
  let raf = 0,
    dead = false,
    prev = performance.now(),
    side = 'front',
    dragged = 0,
    last = null,
    told = false;
  const size = () => {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize((view.clientWidth || 1) * ROOM, (view.clientHeight || 1) * ROOM, false);
  };
  const watch = new ResizeObserver(size);
  watch.observe(view);
  size();
  const down = (e) => {
    last = e;
    dragged = 0;
  };
  const move = (e) => {
    if (!last) return;
    dragged += Math.abs(e.clientX - last.clientX);
    coin.push(e.clientX - last.clientX, 0);
    last = e;
  };
  const up = () => (last = null);
  const lost = (e) => {
    e.preventDefault();
    on.lost?.();
  };
  view.addEventListener('pointerdown', down);
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
  addEventListener('pointercancel', up);
  canvas.addEventListener('webglcontextlost', lost);
  const frame = (now) => {
    if (dead) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.04, (now - prev) / 1000);
    prev = now;
    coin.update(
      dt,
      (view.clientWidth || 1) / (view.clientHeight || 1),
      renderer.getPixelRatio(),
      view.clientHeight * 1.6 * ROOM,
      side,
      ROOM,
    );
    renderer.render(coin.scene, coin.cam);
    if (coin.gone && !told) {
      told = true;
      on.gone?.();
    }
  };
  raf = requestAnimationFrame(frame);
  return {
    stamp: coin.stamp,
    spin: coin.spin,
    crumble: coin.crumble,
    show: (s) => (side = s),
    get wasDrag() {
      return dragged > 9;
    },
    dispose() {
      dead = true;
      cancelAnimationFrame(raf);
      watch.disconnect();
      view.removeEventListener('pointerdown', down);
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      canvas.removeEventListener('webglcontextlost', lost);
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
