// A drum of pickup times. It can hold any number of times: the rows out of sight are repainted.
import * as THREE from 'three';
import { mesh } from './food.js';
import { brass, steel } from './materials.js';

const ROWS = 14;
const R = 0.46,
  W = 1.12;

export function buildDrum(x) {
  const c = document.createElement('canvas');
  c.width = 768;
  c.height = 1792;
  const g = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;

  // built by hand so the rows run around the drum and row 0 faces you at angle 0
  const S = 98,
    pos = [],
    uv = [],
    nor = [],
    idx = [];
  for (let i = 0; i <= S; i++) {
    const v = i / S,
      a = (v - 0.5 / ROWS) * Math.PI * 2;
    const y = -Math.sin(a),
      z = Math.cos(a);
    for (const s of [-1, 1]) {
      pos.push((s * W) / 2, y * R, z * R);
      nor.push(0, y, z);
      uv.push((s + 1) / 2, 1 - v);
    }
    if (i < S) idx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const body = new THREE.Mesh(
    geo,
    new THREE.MeshPhysicalMaterial({
      map: tex,
      roughness: 0.3,
      clearcoat: 0.5,
      envMapIntensity: 0.7,
    }),
  );
  body.castShadow = true;
  const group = new THREE.Group(),
    turn = new THREE.Group();
  turn.add(body);
  for (const s of [-1, 1]) {
    turn.add(
      mesh(
        new THREE.CylinderGeometry(R + 0.05, R + 0.05, 0.05, 72).rotateZ(Math.PI / 2),
        brass,
        (s * W) / 2,
        0,
        0,
      ),
    );
    turn.add(
      mesh(
        new THREE.CylinderGeometry(0.1, 0.13, 0.1, 40).rotateZ(Math.PI / 2),
        brass,
        s * (W / 2 + 0.07),
        0,
        0,
      ),
    );
    group.add(mesh(new THREE.BoxGeometry(0.05, 0.62, 0.16), steel, s * (W / 2 + 0.11), -0.3, 0));
    group.add(
      mesh(
        new THREE.ConeGeometry(0.05, 0.16, 4).rotateZ((s * Math.PI) / 2),
        brass,
        s * (W / 2 - 0.05),
        0,
        R + 0.04,
      ),
    );
  }
  group.add(turn);
  group.position.set(x, 0.62, 0);

  const per = (Math.PI * 2) / ROWS,
    row = c.height / ROWS;
  let slots = [],
    angle = 0,
    vel = 0,
    held = false,
    shown = -1,
    stamp = '';
  const at = () =>
    THREE.MathUtils.clamp(Math.round(-angle / per), 0, Math.max(0, slots.length - 1));

  /** Repaint the rows around index i. Row k of the drum shows the slot i that is k modulo ROWS. */
  function paint(i) {
    for (let d = -6; d < ROWS - 6; d++) {
      const n = i + d,
        slot = slots[n],
        k = ((n % ROWS) + ROWS) % ROWS,
        y = k * row;
      g.fillStyle = !slot ? '#b98a35' : !slot.available ? '#4a2620' : k % 2 ? '#14484d' : '#1a575c';
      g.fillRect(0, y, c.width, row + 1);
      g.fillStyle = '#e2b04a';
      g.fillRect(0, y, c.width, 3);
      if (!slot) continue;
      g.fillStyle = slot.available ? '#fdf6e6' : '#cfa79c';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const note = !slot.available ? 'full' : slot.mine ? 'your break' : '';
      g.font = `${row * 0.56}px Yatra, serif`;
      g.fillText(slot.label, c.width / 2 - (note ? 112 : 0), y + row * 0.55);
      if (!note) continue;
      g.font = `${row * 0.32}px Yatra, serif`;
      if (slot.mine && slot.available) g.fillStyle = '#e9c77c';
      g.fillText(note, c.width / 2 + 176, y + row * 0.57);
    }
    tex.needsUpdate = true;
  }
  /** The nearest time that still has room. */
  function free(i) {
    for (let d = 0; d < slots.length; d++) {
      if (slots[i + d]?.available) return i + d;
      if (slots[i - d]?.available) return i - d;
    }
    return i;
  }

  return {
    group,
    set(list, index) {
      const key = list.map((s) => s.label + s.available + s.mine).join();
      const fresh = key !== stamp;
      stamp = key;
      slots = list;
      if (index >= 0 && index !== at() && !held) {
        angle = -index * per;
        vel = 0;
      }
      if (fresh) shown = -1;
    },
    hold(v) {
      held = v;
    },
    push(dy) {
      const over = angle > 0 || angle < -(slots.length - 1) * per;
      angle += dy * (over ? 0.002 : 0.0062);
      vel = dy * 0.0062 * 60;
    },
    get index() {
      return at();
    },
    get resting() {
      return !held && Math.abs(vel) < 0.15;
    },
    /** True when a new time clicks past the pointer. */
    update(dt) {
      if (!slots.length) return false;
      if (!held) {
        const low = -(slots.length - 1) * per;
        angle += vel * dt;
        vel *= Math.exp(-dt * 2.6);
        if (angle > 0 || angle < low)
          vel += ((angle > 0 ? 0 : low) - angle) * 90 * dt - vel * 10 * dt;
        else if (Math.abs(vel) < 1.6) vel += (-free(at()) * per - angle) * 60 * dt - vel * 9 * dt;
      }
      turn.rotation.x = angle;
      const i = at(),
        moved = i !== shown;
      if (moved) paint(i);
      const tick = moved && shown !== -1;
      shown = i;
      return tick;
    },
  };
}
