// The steel tray and its physics. The food really falls, rolls, piles up and slides when you move.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TessellateModifier } from 'three/addons/modifiers/TessellateModifier.js';
import { mesh, roundRect } from './food.js';
import { polished } from './materials.js';

export const PARTS = {
  main: { x: -0.245, z: 0.125, w: 0.83, d: 0.52 },
  side: { x: 0.44, z: 0.125, w: 0.44, d: 0.52 },
  bowl1: { x: -0.505, z: -0.28, w: 0.31, d: 0.23 },
  bowl2: { x: -0.165, z: -0.28, w: 0.31, d: 0.23 },
  bowl3: { x: 0.175, z: -0.28, w: 0.31, d: 0.23 },
  cup: { x: 0.51, z: -0.28, w: 0.31, d: 0.23 },
};
const FLOOR = -0.055;
const GRAVITY = 9.5;

function trayMesh() {
  const top = roundRect(1.46, 0.98, 0.13);
  const parts = [];
  const smooth = { curveSegments: 12 };
  const bevel = {
    bevelEnabled: true,
    bevelSize: 0.012,
    bevelThickness: 0.012,
    bevelSegments: 4,
    ...smooth,
  };
  const flat = (shape, options) => new THREE.ExtrudeGeometry(shape, options).rotateX(-Math.PI / 2);
  for (const p of Object.values(PARTS)) {
    const pts = roundRect(p.w, p.d, 0.065)
      .getPoints(12)
      .map((v) => new THREE.Vector2(v.x + p.x, v.y - p.z));
    top.holes.push(new THREE.Path(pts.reverse()));
    const wall = roundRect(p.w + 0.016, p.d + 0.016, 0.072);
    wall.holes.push(roundRect(p.w - 0.012, p.d - 0.012, 0.058));
    parts.push(
      flat(wall, { depth: 0.06, bevelEnabled: false, ...smooth }).translate(p.x, FLOOR, p.z),
    );
    parts.push(
      flat(roundRect(p.w, p.d, 0.065), { depth: 0.006, bevelEnabled: false, ...smooth }).translate(
        p.x,
        FLOOR - 0.006,
        p.z,
      ),
    );
  }
  const rim = roundRect(1.5, 1.02, 0.15);
  rim.holes.push(roundRect(1.44, 0.96, 0.12));
  parts.push(
    flat(top, { depth: 0.006, ...bevel }),
    flat(rim, { depth: 0.02, ...bevel, bevelSize: 0.006 }),
  );
  // the genie bends vertices, so big flat faces need enough of them
  return mesh(new TessellateModifier(0.09, 7).modify(mergeGeometries(parts)), polished);
}

export class Tray {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.add(trayMesh());
    this.group.position.set(0, -0.085, 1.06);
    this.bodies = [];
    this.vel = 0;
    this.tilt = 0;
    this.push = 0;
    this.onLand = () => {};
    scene.add(this.group);
  }

  /** Which hollow a dish goes to. Bowls are shared out in order; a full tray reuses them. */
  hollow(id, to) {
    if (to !== 'bowl') return PARTS[to];
    const mine = this.bodies.find((b) => b.id === id);
    if (mine) return mine.part;
    const bowls = [PARTS.bowl1, PARTS.bowl2, PARTS.bowl3];
    const load = (p) => this.bodies.filter((b) => b.part === p).length;
    return bowls.reduce((best, p) => (load(p) < load(best) ? p : best));
  }

  /** Throw one helping of a dish from a place in the world. kind comes from food.js. */
  throwIn(id, kind, colours, from, delay = 0) {
    const obj = kind.one(colours);
    obj.traverse((m) => (m.frustumCulled = false));
    const part = this.hollow(id, kind.to);
    const { r, h, hx = r } = kind.body;
    const p = this.group.worldToLocal(from.clone());
    const spread = (half, size) => (Math.random() - 0.5) * Math.max(0, size - half * 2) * 0.7;
    const there = this.bodies.filter((b) => b.part === part).length;
    const round = part.w < 0.4 && !kind.wet && part !== PARTS.cup;
    const side = (there % 2 ? 1 : -1) * Math.max(0, part.w / 2 - r) * 0.95;
    const x = part.x + (round ? side : spread(hx, part.w));
    const goal = new THREE.Vector3(x, FLOOR + there * 0.05, part.z + spread(r, part.d));
    const time = 0.62;
    const b = {
      id,
      obj,
      r,
      h,
      hx,
      part,
      p,
      delay,
      landed: false,
      wet: !!kind.wet,
      // speed that lands exactly on the goal after `time` seconds of falling
      v: new THREE.Vector3(
        (goal.x - p.x) / time,
        (goal.y - p.y) / time + (GRAVITY * time) / 2,
        (goal.z - p.z) / time,
      ),
      spin: new THREE.Vector3(
        (Math.random() - 0.5) * 9,
        (Math.random() - 0.5) * 7,
        (Math.random() - 0.5) * 9,
      ),
      q: new THREE.Quaternion(),
      squash: 0,
      pop: 0,
      yaw: hx > r ? 0 : Math.random() * 6,
    };
    if (b.wet || kind.to === 'cup') b.spin.set(0, 3, 0);
    if (hx > r) b.spin.set(6, 0, 0);
    obj.visible = false;
    this.group.add(obj);
    this.bodies.push(b);
  }

  /** Follow the camera along the rail on a spring; its push is what makes food slide. */
  follow(x, dt) {
    const g = this.group;
    const pull = (x - g.position.x) * 90 - this.vel * 17;
    this.vel += pull * dt;
    g.position.x += this.vel * dt;
    this.push = THREE.MathUtils.clamp(-pull * 0.35, -9, 9);
    this.tilt +=
      (THREE.MathUtils.clamp(-pull * 0.0026, -0.05, 0.05) - this.tilt) * Math.min(1, dt * 8);
    g.rotation.z = this.tilt;
  }

  step(dt) {
    for (let k = 0; k < 2; k++) this.sub(dt / 2);
    const up = new THREE.Quaternion(),
      dq = new THREE.Quaternion(),
      e = new THREE.Euler();
    for (const b of this.bodies) {
      if (b.delay > 0) continue;
      b.obj.visible = true;
      b.pop = Math.min(1, b.pop + dt * 7);
      b.squash += (0 - b.squash) * Math.min(1, dt * 9);
      if (!b.landed)
        b.q.premultiply(dq.setFromEuler(e.set(b.spin.x * dt, b.spin.y * dt, b.spin.z * dt)));
      else {
        b.yaw += b.hx > b.r ? 0 : b.spin.y * dt;
        b.spin.y *= 1 - Math.min(1, dt * 4);
        b.q.slerp(up.setFromEuler(e.set(0, b.yaw, 0)), Math.min(1, dt * 11));
      }
      b.obj.position.copy(b.p);
      b.obj.quaternion.copy(b.q);
      const s = 0.55 + 0.45 * b.pop;
      b.obj.scale.set(s * (1 + b.squash * 0.35), s * (1 - b.squash), s * (1 + b.squash * 0.35));
    }
  }

  sub(dt) {
    const B = this.bodies;
    for (const b of B) {
      if (b.delay > 0) {
        b.delay -= dt;
        continue;
      }
      b.v.y -= GRAVITY * dt;
      if (b.landed) {
        b.v.x += this.push * dt * (b.wet ? 0.15 : 1);
        const drag = 1 - Math.min(1, dt * (b.wet ? 9 : 3.4));
        b.v.x *= drag;
        b.v.z *= drag;
      }
      b.p.addScaledVector(b.v, dt);
      if (b.p.y < FLOOR) {
        const hit = -b.v.y;
        b.p.y = FLOOR;
        if (!b.landed) this.land(b, hit);
        b.v.y = hit > 0.7 && !b.wet ? hit * 0.26 : 0;
      }
      if (b.p.y < FLOOR + 0.16) {
        // inside its part: the steel walls push back
        const X = Math.max(0.002, b.part.w / 2 - b.hx),
          Z = Math.max(0.002, b.part.d / 2 - b.r);
        const dx = b.p.x - b.part.x,
          dz = b.p.z - b.part.z;
        if (Math.abs(dx) > X) {
          b.p.x = b.part.x + Math.sign(dx) * X;
          b.v.x *= -0.3;
        }
        if (Math.abs(dz) > Z) {
          b.p.z = b.part.z + Math.sign(dz) * Z;
          b.v.z *= -0.3;
        }
      }
    }
    for (let i = 0; i < B.length; i++) for (let j = i + 1; j < B.length; j++) this.bump(B[i], B[j]);
  }

  land(b, hit) {
    b.landed = true;
    b.v.x *= 0.25;
    b.v.z *= 0.25;
    b.squash = Math.min(0.32, hit * 0.07);
    this.onLand(b, hit);
  }

  bump(a, b) {
    if (a.part !== b.part || a.delay > 0 || b.delay > 0 || (a.wet && b.wet)) return;
    const dx = b.p.x - a.p.x,
      dz = b.p.z - a.p.z,
      dy = b.p.y - a.p.y;
    const long = a.hx > a.r || b.hx > b.r;
    const meets = a.hx + b.hx - Math.abs(dx) > 0.02;
    const dist = long ? (meets ? Math.abs(dz) : 9) : Math.hypot(dx, dz);
    const reach = (a.r + b.r) * 0.9;
    const tall = (dy > 0 ? a.h : b.h) * 0.88;
    if (dist >= reach || Math.abs(dy) >= tall) return;
    const top = dy > 0 ? b : a,
      low = dy > 0 ? a : b;
    const overSide = reach - dist,
      overTop = tall - Math.abs(dy);
    if (overTop < overSide * 0.7 || dist < reach * 0.4) {
      // lies on top
      top.p.y += overTop * 0.5;
      const slip = overSide * 0.03,
        a0 = dist > 0.004 ? Math.atan2(top.p.z - low.p.z, top.p.x - low.p.x) : 0.3;
      if (!long) {
        // nothing balances: the top one rolls off if there is room
        top.p.x += Math.cos(a0) * slip;
        top.p.z += Math.sin(a0) * slip;
        low.p.x -= Math.cos(a0) * slip * 0.5;
      }
      if (top.v.y < 0) {
        if (!top.landed) {
          low.squash = Math.max(low.squash, 0.12);
          this.land(top, -top.v.y);
        }
        top.v.y *= -0.12;
      }
    } else {
      // beside: push apart
      const nx = long ? 0 : dx / (dist || 1),
        nz = long ? Math.sign(dz || 1) : dz / (dist || 1);
      const m = overSide * 0.25;
      a.p.x -= nx * m;
      a.p.z -= nz * m;
      b.p.x += nx * m;
      b.p.z += nz * m;
      const rel = (b.v.x - a.v.x) * nx + (b.v.z - a.v.z) * nz;
      if (rel < 0) {
        const k = rel * 0.6;
        a.v.x += nx * k;
        a.v.z += nz * k;
        b.v.x -= nx * k;
        b.v.z -= nz * k;
      }
    }
  }

  remove(b) {
    this.group.remove(b.obj);
    this.bodies.splice(this.bodies.indexOf(b), 1);
  }
  clear() {
    for (const b of [...this.bodies]) this.remove(b);
  }
}
